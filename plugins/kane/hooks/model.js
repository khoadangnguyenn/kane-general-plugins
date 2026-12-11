// kane plugin — which model runs the MAIN session, and whether the Fable orchestrator profile is active.
// PreToolUse input has no model field, so: env override → SessionStart `model` → tail of the main transcript → per-session cache file.
// Never throws: any failure → 'unknown' (= the Opus/legacy path, byte-identical to before).
const fs = require('fs');
const os = require('os');
const path = require('path');

// $/MTok. Source: spec 2026-12-10 (haiku cache-read 0.01 is an assumption).
const PRICE = {
  fable: { in: 8, out: 40, cacheRead: 0.2 },
  opus: { in: 4, out: 20, cacheRead: 0.2 },
  sonnet: { in: 2, out: 10, cacheRead: 0.1 },
  haiku: { in: 0.1, out: 0.5, cacheRead: 0.01 },
};
const haikuRatio = (fam) => (PRICE[fam] ? Math.round(PRICE[fam].in / PRICE.haiku.in) : 0);

function family(id) {
  const s = String(id || '').toLowerCase();
  if (!s || s.includes('synthetic')) return 'unknown';
  if (/fable|mythos/.test(s)) return 'fable';
  if (/opus/.test(s)) return 'opus';
  if (/sonnet/.test(s)) return 'sonnet';
  if (/haiku/.test(s)) return 'haiku';
  return 'unknown';
}

const FRESH_MS = 3600e3;   // a cache older than this is re-checked against the transcript (main session only)
const PRUNE_MS = 7 * 864e5;
const san = (sid) => String(sid || '').replace(/[^\w-]/g, '');
const cacheFile = (sid) => path.join(os.tmpdir(), `kane-model-${san(sid) || 'x'}.txt`);
const briefMarker = (sid) => path.join(os.tmpdir(), `kane-fable-brief-${san(sid) || 'x'}`);
function prune() { // stale cache/marker files like guard.js bump()
  try {
    const dir = os.tmpdir(), now = Date.now();
    for (const n of fs.readdirSync(dir)) if (n.startsWith('kane-model-') || n.startsWith('kane-fable-brief-')) {
      const p = path.join(dir, n);
      if (now - fs.statSync(p).mtimeMs > PRUNE_MS) fs.unlinkSync(p);
    }
  } catch { /* best-effort */ }
}
// force: write the id even if its family is unknown (PostModelSwitch: the new model is authoritative).
function cacheModel(sid, id, force) {
  try {
    if (!sid || !id || (!force && family(id) === 'unknown')) return;
    fs.writeFileSync(cacheFile(sid), String(id));
    prune();
  } catch { /* cache is best-effort */ }
}
// → { id, fresh } or null
function readCache(sid) {
  try {
    if (!sid) return null;
    const f = cacheFile(sid);
    const id = fs.readFileSync(f, 'utf8').trim();
    return id ? { id, fresh: Date.now() - fs.statSync(f).mtimeMs < FRESH_MS } : null;
  } catch { return null; }
}
// Last `"model":"claude-…"` on an assistant line within the final 64 KB of the transcript.
function fromTranscript(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, len = Math.min(size, 65536);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!/"(?:type|role)"\s*:\s*"assistant"/.test(lines[i])) continue;
      const m = lines[i].match(/"model"\s*:\s*"(claude-[^"]+)"/);
      if (m && family(m[1]) !== 'unknown') return m[1];
    }
  } catch { /* unreadable → no answer */ } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ } }
  return '';
}

// Order: env → SessionStart model (main only) → fresh cache → transcript tail (main only) → stale cache → KANE_MODEL_HINT → unknown.
// The cache is kept current by SessionStart and PostModelSwitch hooks, so the transcript is read only when it is missing/stale.
// KANE_MODEL_HINT (family or full id) is for runs where nothing else knows the model (`claude -p`: no SessionStart model, empty transcript).
// → { fam, src } with src = env | input | cache | transcript | hint | none
function detect(input) {
  try {
    input = input || {};
    const env = family(process.env.KANE_MAIN_MODEL);
    if (env !== 'unknown') return { fam: env, src: 'env' };
    const isMain = !input.agent_id;
    if (isMain && input.model && family(input.model) !== 'unknown') { cacheModel(input.session_id, input.model); return { fam: family(input.model), src: 'input' }; }
    const c = readCache(input.session_id);
    if (c && (c.fresh || !isMain)) return { fam: family(c.id), src: 'cache' };
    const tp = String(input.transcript_path || '');
    if (isMain && tp && !tp.replace(/\\/g, '/').includes('/subagents/')) {
      const id = fromTranscript(tp);
      if (id) { cacheModel(input.session_id, id); return { fam: family(id), src: 'transcript' }; }
    }
    if (c) return { fam: family(c.id), src: 'cache' };
    const hint = family(process.env.KANE_MODEL_HINT);
    return hint !== 'unknown' ? { fam: hint, src: 'hint' } : { fam: 'unknown', src: 'none' };
  } catch { return { fam: 'unknown', src: 'none' }; }
}
const mainModel = (input) => detect(input).fam;
const fableProfile = (input) => mainModel(input) === 'fable' && process.env.KANE_FABLE_PROFILE !== 'off';

// ---- Fable brief: shared by probe.js (SessionStart) and guard.js (first main-session tool call, when SessionStart could not tell the model)
function markBrief(sid) { try { if (san(sid)) { fs.writeFileSync(briefMarker(sid), '1'); prune(); } } catch { /* best-effort */ } }
function briefMarked(sid) { try { return !!san(sid) && fs.existsSync(briefMarker(sid)); } catch { return false; } }
function hasCodegraph(start) {
  for (let d = path.resolve(start || process.cwd()); ; d = path.dirname(d)) {
    try { if (fs.statSync(path.join(d, '.codegraph')).isDirectory()) return true; } catch { /* keep walking */ }
    if (path.dirname(d) === d) return false;
  }
}
const FABLE_BRIEF = [
  '[kane Fable profile — orchestrator: you reason, plan, delegate and judge]',
  '1. You are the advisor and orchestrator: you reason, decide, delegate, and accept or reject results. You decompose, choose hypotheses, write acceptance or kill rules, judge results, and answer the user. No chores: you never edit code, run tests, builds or scripts, never search code with grep/rg, and you delegate bulk reading, status checks, and the writing of notes, reports and long documents (dictate decisions and outline in the brief). You may read short files and .ai/ state, and write short decisions to .ai/ state.',
  '2. Tiers, cheapest capable first: Haiku (kane:grunt, kane:scout) runs commands, status checks, waits on long jobs and collects their numbers, mechanical extraction. Sonnet (kane:builder, kane:critic, kane:writer) writes code, runs experiments, reads papers in depth, writes documents. Opus (Agent with model opus) does independent critique, derivation checks and judgement-heavy synthesis across many files. Fable does only what needs its judgement.',
  '3. Sub-agents run in the background: send independent agents as several Agent calls in one message, then continue your own reasoning work or end the turn; a notice arrives when each finishes. Never poll, never sleep, no Monitor, no spawn-to-wait. Answer a notice that unblocks nothing in one line.',
  '4. Long jobs: the builder launches with nohup and returns at once with PID and log path; a Haiku grunt waits and collects. No Sonnet or Fable turns are spent waiting.',
  '5. Keep your context small: agents return at most 200 words with numbers and file:line; do not read a report over 10 KB whole, ask for the table you need. Read code yourself only when a decision depends on primary evidence.',
  '6. Every brief states a turn budget and a token budget, and is split so no agent needs more than its turn cap. Spawn a reading or research agent only for a problem with a measured bottleneck.',
  '7. Cost: Fable is about 80x Haiku and 2x Opus per token; each Fable request re-reads the whole context, so batch decisions and delegate by default.',
  'If no agent can do a denied action, repeating the identical call a third time passes.',
].join('\n');
const FABLE_CODEGRAPH = '8. Find and navigate code with CodeGraph only (explore / node / callers); read the located file directly when needed. Put the same rule in every brief to sub-agents.';
const fableBrief = (cwd) => FABLE_BRIEF + (hasCodegraph(cwd) ? '\n' + FABLE_CODEGRAPH : '');
// guard.js path: SessionStart never showed the roster, so prepend the agent lines (same format as probe.js roster()).
function fableBriefWithRoster(cwd) {
  let lines = '';
  try { lines = JSON.parse(fs.readFileSync(path.join(__dirname, 'dinh_tuyen.json'), 'utf8')).agents.map((a) => `${a.agent} (${a.model}): ${a.giao} — KHÔNG: ${a.khong}`).join('\n'); } catch { /* brief without roster */ }
  return (lines ? '[kane định tuyến — agent có sẵn, giao đúng loại]\n' + lines + '\n' : '') + fableBrief(cwd);
}

module.exports = { detect, markBrief, briefMarked, fableBrief, fableBriefWithRoster, hasCodegraph, family, mainModel, fableProfile, cacheModel, cacheFile, PRICE, haikuRatio };
