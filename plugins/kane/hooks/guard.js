// kane plugin — PreToolUse: biến LUẬT CỨNG thành ràng buộc thật (đo thật: luật dạng chữ bị Opus bỏ qua).
// Phiên CHÍNH (điều phối viên) của dự án kane không tự chạy test / tự search web → giao kane:grunt / kane:scout.
// Agent con (hook input có agent_id) luôn được qua. Ý tưởng phân biệt bằng agent_id: plugin "crew" (MIT).
// Van thoát: cùng 1 lệnh test / cùng 1 truy vấn web bị chặn 2 lần → lần 3 cho qua (không làm kẹt phiên). Mọi lỗi → cho qua.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const stat = require('./stat.js');

const FIXED_FORMAT = new Set(['kane:builder', 'kane:critic', 'kane:grunt', 'kane:writer']);
const OPUS_BUILTIN = new Set(['Explore', 'general-purpose', 'Plan']);
const WEB_TOOLS = new Set(['WebSearch', 'WebFetch', 'mcp__plugin_kane_exa__web_search_exa', 'mcp__plugin_kane_exa__web_fetch_exa']);
// Tiền tố được bóc trước khi xét lệnh: biến môi trường, timeout, trình bọc chạy lệnh.
const PREFIX_RE = /^(?:\w+=\S*\s+|env\s+|timeout\s+\S+\s+|(?:uv|poetry|pipenv|pdm|hatch)\s+run\s+|npx\s+|bunx\s+|pnpm\s+(?:exec|dlx)\s+|yarn\s+(?:exec|dlx)\s+|python3?(?:\.exe)?\s+-m\s+|py\s+-m\s+)+/;
const RUNNER_RE = /^(?:\.\/)?(?:pytest|py\.test|vitest|jest|mocha|ava|tox|nox|phpunit|rspec|ctest|unittest)(?:\.exe)?(?:\s|$)/;
const TOOL_TEST_RE = /^(?:\.\/)?(?:make|npm|pnpm|yarn|bun|deno|cargo|go|dotnet|mvn|gradle|gradlew|swift|mix|flutter|dart)(?:\.\w+)?\s+(?:run\s+)?(?:t|test(?::\S+)?|tests|nextest|verify|check)(?:\s|$)/;
const PLAYWRIGHT_RE = /^playwright\s+test(?:\s|$)/;
const PESTER_RE = /^invoke-pester\b/i;
const NODE_TEST_RE = /^(?:node|bun|deno)(?:\.exe)?\s+--test(?:\s|$)/;

// Lazy + guarded: a broken model.js must never take the legacy rules down (fail open → profile off).
function fableProfile(input) { try { return require('./model.js').fableProfile(input); } catch { return false; } }
function readInput() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}
function isKaneProject(start) {
  for (let dir = path.resolve(start || process.cwd()); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.ai', 'STATE.md'))) return true;
    if (path.dirname(dir) === dir) return false;
  }
}
// Lệnh có phải là CHẠY TEST không: bỏ chuỗi trong nháy, tách theo ; & | (, xét token đầu của từng đoạn.
function isTestCommand(cmd) {
  // Thân heredoc là DỮ LIỆU (vd ghi STATE có chữ "pytest 9.2"), không phải lệnh — đo thật v4.16.5 chặn nhầm.
  let s = String(cmd || '').replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, ' ');
  const inner = s.match(/\b(?:bash|sh|cmd|pwsh|powershell)(?:\.exe)?\s+(?:-c|\/c|-Command)\s+(["'])([\s\S]*?)\1/i);
  if (inner) s += ' ; ' + inner[2];                       // bash -c "pytest" → xét cả nội dung
  s = s.replace(/"[^"]*"|'[^']*'/g, ' ');                  // echo "run pytest later" không tính
  for (let seg of s.split(/&&|\|\||[;|&\n()]/)) {
    seg = seg.trim().replace(PREFIX_RE, '').trim();
    if (!seg) continue;
    if (RUNNER_RE.test(seg) || TOOL_TEST_RE.test(seg) || PLAYWRIGHT_RE.test(seg) || PESTER_RE.test(seg) || NODE_TEST_RE.test(seg)) return true;
  }
  return false;
}
function bump(session, key) {
  const dir = os.tmpdir();
  const f = path.join(dir, `kane-guard-${String(session || 'x').replace(/[^\w-]/g, '')}.json`);
  let st = {};
  try { st = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* mới */ }
  st[key] = (st[key] || 0) + 1;
  try { fs.writeFileSync(f, JSON.stringify(st)); } catch { /* bỏ qua */ }
  try { // dọn file đếm cũ > 7 ngày
    const now = Date.now();
    for (const n of fs.readdirSync(dir)) if (n.startsWith('kane-guard-')) {
      const p = path.join(dir, n);
      if (now - fs.statSync(p).mtimeMs > 7 * 864e5) fs.unlinkSync(p);
    }
  } catch { /* bỏ qua */ }
  return st[key];
}
const h = (x) => crypto.createHash('sha1').update(String(x)).digest('hex').slice(0, 12);
// File code (không phải .ai/, tài liệu, cấu hình) mà lệnh/tool này sẽ GHI — '' nếu không.
const CODE_EXT = 'py|pyi|js|mjs|cjs|ts|tsx|jsx|go|rs|java|kt|kts|c|cc|cpp|h|hpp|cs|rb|php|swift|scala|sh|ps1|sql|vue|svelte|dart|lua|r|jl';
const CODE_RE = new RegExp(`\\.(${CODE_EXT})$`, 'i');
const NOT_CODE_DIR = /(^|[\\/])(\.ai|\.claude|node_modules|\.git)[\\/]/;
function codeWriteTarget(tool, ti) {
  const isCode = (f) => f && CODE_RE.test(f) && !NOT_CODE_DIR.test(f.replace(/\\/g, '/') + '/');
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const f = String(ti.file_path || ti.notebook_path || '');
    return isCode(f) ? f : '';
  }
  if (tool !== 'Bash' && tool !== 'PowerShell') return '';
  const cmd = String(ti.command || '');
  const ext = `[\\w./\\\\-]+\\.(?:${CODE_EXT})\\b`;
  const pats = [
    new RegExp(`\\b(?:sed|perl)\\s+(?:-[a-zA-Z]*i[a-zA-Z]*|-pi)\\b[^|;&\\n]*?(${ext})`, 'i'),   // sed -i … file.py
    new RegExp(`(?:^|[^<>2&])>>?\\s*["']?(${ext})`, 'i'),                                       // > file.py
    new RegExp(`\\btee\\s+(?:-a\\s+)?["']?(${ext})`, 'i'),
    new RegExp(`(?:Set|Add|Out)-(?:Content|File)\\b[^|;\\n]*?(${ext})`, 'i'),
  ];
  for (const re of pats) { const m = cmd.match(re); if (m && isCode(m[1])) return m[1]; }
  // python/node heredoc tự mở file code để ghi: open('x.py', 'w') / writeFileSync('x.js'
  // open('x.py','w') / Path('x.py').write_text( / writeFileSync('x.js' — hoặc biến trỏ file code rồi .write(…) (heredoc sửa file đã đo thật)
  const direct = cmd.match(new RegExp(`open\\([^)]*?["'](${ext})["']\\s*,\\s*["'][wax]|(?:write_text|writeFileSync)\\([^)]*?["'](${ext})["']`, 'i'));
  if (direct && isCode(direct[1] || direct[2])) return direct[1] || direct[2];
  const viaVar = /open\([^)]*?,\s*["'][wax]|\.write_text\(|writeFileSync\(/.test(cmd) && cmd.match(new RegExp(`["'](${ext})["']`, 'i'));
  return viaVar && isCode(viaVar[1]) ? viaVar[1] : '';
}
// Tài liệu cho người đọc mà phiên chính sắp TẠO MỚI hoặc GHI ĐÈ dài (>1200 ký tự) — '' nếu không. Sửa nhỏ (Edit) được qua.
const DOC_SKIP = /(^|[\\/])(\.ai|\.claude|node_modules|\.git|skills|agents|memory)[\\/]|(^|[\\/])(CLAUDE|SKILL|MEMORY|STATE|AGENTS|CHANGELOG)\.md$/i;
function humanDocWrite(tool, ti) {
  const f = String(ti.file_path || '');
  if (!/\.(md|mdx|markdown|rst|txt)$/i.test(f) || DOC_SKIP.test(f.replace(/\\/g, '/'))) return '';
  if (tool === 'Write') return String(ti.content || '').length > 1200 ? f : '';
  if (tool === 'Edit' || tool === 'MultiEdit') {
    const n = tool === 'Edit' ? String(ti.new_string || '').length : (ti.edits || []).reduce((s, e) => s + String(e.new_string || '').length, 0);
    return n > 2500 ? f : ''; // viết lại gần cả tài liệu bằng Edit cũng tính
  }
  return '';
}
function hasPhanKy(start) {
  for (let dir = path.resolve(start || process.cwd()); ; dir = path.dirname(dir)) {
    const ai = path.join(dir, '.ai');
    if (fs.existsSync(path.join(ai, 'STATE.md'))) {
      const st = fs.readFileSync(path.join(ai, 'STATE.md'), 'utf8');
      if (/mức\s*[:：]\s*trực tiếp/i.test(st)) return true; // phải là dòng khai mức, không phải chữ bất kỳ
      try { return fs.readdirSync(path.join(ai, 'phan_ky')).some((f) => f.endsWith('.md')); } catch { return false; }
    }
    if (path.dirname(dir) === dir) return true;
  }
}
// Fable brief for this call (set by main() once per session); every output below carries it as additionalContext.
let BRIEF = '', emitted = false;
function deny(reason) {
  emitted = true;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason, ...(BRIEF && { additionalContext: BRIEF }) } }));
}

// Agent dựng sẵn (general-purpose/Explore/Plan/thiếu loại) chạy Opus → gợi đúng agent kane theo nội dung việc.
const SUGGEST = {
  grunt: ['kane:grunt (chạy lệnh, trả OK/FAIL)', 'kane:grunt (runs commands, returns OK/FAIL)'],
  builder: ['kane:builder (code + test)', 'kane:builder (code + tests)'],
  critic: ['kane:critic (soát, spawn mới)', 'kane:critic (review, always a fresh spawn)'],
  writer: ['kane:writer (văn bản)', 'kane:writer (documents)'],
  scout: ['kane:scout (tra/đọc/tìm nhiều file)', 'kane:scout (research, read/search many files)'],
};
function suggestAgent(ti, en) {
  const t = `${ti.description || ''} ${ti.prompt || ''}`.toLowerCase();
  let k = 'scout';
  if (/\b(test|pytest|chạy lệnh|run|build|lint|install)\b|chạy test/.test(t) && !/\b(viết|implement|sửa code)\b/.test(t)) k = 'grunt';
  else if (/\b(implement|refactor|bugfix|code|hàm|function|module)\b|viết mã|sửa lỗi/.test(t)) k = 'builder';
  else if (/\b(review|critic|soát|phản biện|audit)\b/.test(t)) k = 'critic';
  else if (/\b(viết|soạn|tài liệu|readme|docs?|bài báo)\b/.test(t)) k = 'writer';
  return SUGGEST[k][en ? 1 : 0];
}
function denyBuiltinAgent(input, ti, fable) {
  const type = String(ti.subagent_type || 'general-purpose');
  if (!OPUS_BUILTIN.has(type) || (fable ? /^(haiku|sonnet|opus)$/i : /^(haiku|sonnet)$/i).test(String(ti.model || ''))) return false;
  if (bump(input.session_id, 'agent:' + h(ti.description || ti.prompt)) > 2) return true; // van xả lần 3: cho qua
  stat.log(input.cwd, 'deny_agent', type);
  if (fable) {
    deny(`[kane] built-in agent "${type}" would inherit the main model, Fable (2× Opus, 80× Haiku per token). Use ${suggestAgent(ti, true)}. Full set: kane:scout (find/read/research), kane:grunt (commands), kane:builder (code), kane:critic (review), kane:writer (docs), kane:wiki-ingest · kane:wiki-lint · kane:wiki-verifier (wiki) — or pass model: "haiku"/"sonnet"/"opus". Exception: denied twice for the same task → the 3rd identical call passes.`);
    return true;
  }
  deny(`[kane] agent dựng sẵn "${type}" chạy trên Opus (đắt ~40× haiku). Dùng ${suggestAgent(ti)}. Đủ bộ: kane:scout (tìm/đọc/tra cứu), kane:grunt (lệnh), kane:builder (code), kane:critic (soát), kane:writer (tài liệu), kane:wiki-ingest · kane:wiki-lint · kane:wiki-verifier (wiki) — hoặc truyền model: "haiku"/"sonnet". (Bị chặn 2 lần cùng việc thì lần 3 được qua.)`);
  return true;
}

// ---- Fable orchestrator profile (all of this runs only when fableProfile(input)) ----
const AI_DIR = /(^|\/)\.ai(\/|$)/;
const inAi = (p) => { const n = path.normalize(String(p)).replace(/\\/g, '/'); return AI_DIR.test(n) || path.basename(n) === 'CLAUDE.md'; };
const FABLE_ALLOWED = 'You may do yourself: Read/Grep/Glob and read-only Bash inspection on any path (cat|head|tail|sed -n|grep|rg|wc|ls|find without -exec/-delete, git status|log|show|diff|branch|rev-parse|blame; code search goes through CodeGraph), the kane memory CLI, hyp ctl|bus, dong_bo.py kiem, Write/Edit of .ai/ state. Blocked: code writes (→ kane:builder), tests (→ kane:grunt), web (→ kane:scout), background Bash, Monitor, other non-read Bash (→ kane:grunt).';
const FABLE_VALVE = 'Exception: if no agent can do this, repeating the identical call a third time passes.';

// Output redirect targets must be under .ai/ (or /dev/null); input (`<`) targets are reads on any path; heredoc bodies are data (quoted delimiter) — otherwise not read-only.
const redirOk = (t) => t === '/dev/null' || inAi(t);
function readWord(s, i) { // redirect target word at s[i] → [word, nextIndex] | null
  while (s[i] === ' ' || s[i] === '\t') i++;
  let w = '', q = '';
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) { q = ''; continue; } if (q === '"' && (c === '$' || c === '`')) return null; w += c; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (/[\s;&|<>()`$]/.test(c)) break;
    w += c;
  }
  return q || !w ? null : [w, i];
}
// Split a shell command into segments on ; & | newline outside quotes. null = contains something not provably read-only
// (redirect outside .ai/, substitution, variable, background &, subshell, unterminated heredoc). `2>&1` and `>/dev/null` are stripped first.
// The returned array has .stdin = true when a heredoc or `<` feeds some segment.
function splitSegments(cmd) {
  const s = String(cmd).replace(/\s*(?:\d?>|&>)\s*\/dev\/null/g, ' ').replace(/\s*\d>&\d\b/g, ' ');
  const segs = [], pending = []; let cur = '', q = '', stdin = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (q === '"' && c === '\\') { cur += c + (s[++i] || ''); continue; }
      if (q === '"' && (c === '`' || (c === '$' && /[A-Za-z_{(]/.test(s[i + 1] || '')))) return null;
      cur += c; if (c === q) q = '';
      continue;
    }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '\\') { cur += c + (s[++i] || ''); continue; }
    if ('`$()'.includes(c)) return null;
    if (c === '<' && s[i + 1] === '<') {
      if (s[i + 2] === '<') return null;
      let j = i + 2; const dash = s[j] === '-'; if (dash) j++;
      while (s[j] === ' ' || s[j] === '\t') j++;
      let d = '', quoted = false;
      if (s[j] === "'" || s[j] === '"') { const e = s.indexOf(s[j], j + 1); if (e < 0) return null; d = s.slice(j + 1, e); quoted = true; j = e + 1; }
      else { const m = s.slice(j).match(/^[\w.-]+/); if (!m) return null; d = m[0]; j += d.length; }
      pending.push({ d, dash, quoted }); stdin = true; i = j - 1;
      continue;
    }
    if (c === '<' || c === '>') {
      const j = i + 1 + (c === '>' && s[i + 1] === '>' ? 1 : 0);
      const w = s[j] === '&' ? null : readWord(s, j);
      if (!w || (c === '>' && !redirOk(w[0]))) return null;
      if (c === '<') stdin = true;
      cur = cur.replace(/(^|\s)\d$/, '$1'); i = w[1] - 1;
      continue;
    }
    if (c === '&') { if (s[i + 1] === '&') { i++; segs.push(cur); cur = ''; continue; } return null; }
    if (c === '|') { if (s[i + 1] === '|') i++; segs.push(cur); cur = ''; continue; }
    if (c === ';' || c === '\n') {
      segs.push(cur); cur = '';
      if (c === '\n') for (const h of pending.splice(0)) {
        let k = i + 1, found = false;
        for (;;) {
          let e = s.indexOf('\n', k); if (e < 0) e = s.length;
          const line = h.dash ? s.slice(k, e).replace(/^\t+/, '') : s.slice(k, e);
          if (line === h.d) { found = true; i = e; break; }
          if (!h.quoted && /[`$]/.test(line)) return null;
          if (e >= s.length) break;
          k = e + 1;
        }
        if (!found) return null;
      }
      continue;
    }
    cur += c;
  }
  if (q || pending.length) return null;
  segs.push(cur);
  const out = segs.map((x) => x.trim()).filter(Boolean);
  out.stdin = stdin;
  return out;
}
function tokenize(seg) {
  const out = []; let cur = '', q = '', has = false;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q) { if (c === q) q = ''; else if (q === '"' && c === '\\' && i + 1 < seg.length) cur += seg[++i]; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; has = true; continue; }
    if (c === '\\') { cur += seg[++i] || ''; has = true; continue; }
    if (/\s/.test(c)) { if (cur || has) { out.push(cur); cur = ''; has = false; } continue; }
    cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}
const SED_SCRIPT = /^(?:(?:\d+|\$|\/[^/]*\/)(?:,(?:\d+|\$|\/[^/]*\/))?)?p(?:;(?:(?:\d+|\$|\/[^/]*\/)(?:,(?:\d+|\$|\/[^/]*\/))?)?p)*$/;
const ENV_ASSIGN = /^[A-Za-z_]\w*=/;
const ENV_UNSAFE = /^(PATH|LD_\w*|DYLD_\w*|GIT_\w*|PYTHON\w*|NODE_\w*|BASH_ENV|ENV|IFS|PAGER|EDITOR|VISUAL|SHELL|HOME)$/;
const FIND_WRITES = /^-(exec|execdir|ok|okdir|delete|fprint0?|fprintf|fls)$/;
const RG_EXEC = /^--(pre|pre-glob|hostname-bin)(=|$)/;
function segmentOk(t, idx, stdin) {
  const a = t.slice();
  while (ENV_ASSIGN.test(a[0] || '')) { if (ENV_UNSAFE.test(a[0].split('=')[0])) return false; a.shift(); } // leading VAR=x
  while (/^python3?$/.test(a[0] || '') && /^-[IuBs]+$/.test(a[1] || '')) a.splice(1, 1); // python3 -I script.py
  if (/^python3?$/.test(a[0] || '')) a.shift();
  const head = a[0] || '';
  if (!head) return false;
  const bn = path.basename(head);
  if (/(^|\/)memory\/cli\.js$/.test(head)) return a[1] === 'mem';
  if (head === 'node') return /(^|\/)memory\/cli\.js$/.test(a[1] || '') && a[2] === 'mem';
  if (head === 'hyp' || bn === 'hyp.py') return a[1] === 'ctl' || a[1] === 'bus';
  if (bn === 'dong_bo.py') return a[1] === 'kiem';
  if (head === 'git') {
    let r = a.slice(1);
    for (;;) { if (r[0] === '--no-pager') r = r.slice(1); else if (r[0] === '-C' && r.length > 1) r = r.slice(2); else break; }
    const sub = r[0], args = r.slice(1);
    if (args.some((x) => /^--output|^-o$/.test(x))) return false;
    if (['status', 'log', 'rev-parse', 'show', 'diff', 'blame'].includes(sub)) return true;
    if (sub === 'branch') return args.every((x) => ['-a', '-r', '-v', '-vv', '--show-current', '--list', '--all', '--remotes', '-l'].includes(x));
    return false;
  }
  if (['ls', 'wc', 'pwd', 'date', 'which', 'echo', 'printf'].includes(head)) return true; // writes are limited to .ai/ by splitSegments
  if (head === 'find') return !a.slice(1).some((x) => FIND_WRITES.test(x));
  if (head === 'rg') return !a.slice(1).some((x) => RG_EXEC.test(x));
  if (head === 'tee') { const f = a.slice(1).filter((x) => x !== '-a'); return f.length > 0 && f.every(inAi); }
  if (!['cat', 'head', 'tail', 'sed', 'grep'].includes(head)) return false;
  // file-reading heads: any path
  const rest = a.slice(1), files = []; let script = null, patternGiven = false, recursive = false, sedN = false;
  for (let i = 0; i < rest.length; i++) {
    const x = rest[i];
    if (x === '--') continue;
    if (x.startsWith('-') && x.length > 1) {
      if (head === 'sed') { if (x === '-n') { sedN = true; continue; } if (x === '-E' || x === '-s') continue; return false; }
      if (head === 'grep') {
        if (x === '-f' || x === '--file') { patternGiven = true; i++; continue; }
        if (/^-[a-zA-Z]*[rR]|^--recursive|^--dereference-recursive/.test(x)) recursive = true;
        if (x === '-e' || x === '--regexp') { patternGiven = true; i++; continue; }
        if (['-A', '-B', '-C', '-m', '-d', '-D'].includes(x) || /^--(include|exclude|exclude-dir|max-count|context|after-context|before-context|label|binary-files|directories|devices)$/.test(x)) i++;
        continue;
      }
      if ((head === 'head' || head === 'tail') && (x === '-n' || x === '-c')) i++; // count value
      continue;
    }
    if (head === 'sed' && script === null) { script = x; continue; }
    if (head === 'grep' && !patternGiven) { patternGiven = true; continue; }
    files.push(x);
  }
  if (head === 'sed' && (!sedN || script === null || !SED_SCRIPT.test(script))) return false;
  return files.length > 0 || idx > 0 || stdin || recursive; // no file: stdin from a pipe / heredoc, or grep -r on cwd
}
// → { ok, blocked: [segments that failed] | null (unsupported shell construct), allowed: [segments that passed] }
function fableBashVerdict(cmd) {
  const segs = splitSegments(cmd);
  if (!segs || !segs.length) return { ok: false, blocked: null, allowed: [] };
  let list = segs.map(tokenize), texts = segs;
  if (list[0][0] === 'cd') { if (list[0].length !== 2) return { ok: false, blocked: [segs[0]], allowed: [] }; list = list.slice(1); texts = segs.slice(1); } // leading `cd <dir> &&`
  const blocked = [], allowed = [];
  list.forEach((t, i) => (segmentOk(t, i, segs.stdin) ? allowed : blocked).push(texts[i]));
  return { ok: list.length > 0 && !blocked.length, blocked, allowed };
}
const fableBashOk = (cmd) => fableBashVerdict(cmd).ok;
// Main-session Bash / Monitor under the Fable profile: deny what an agent can do cheaper. Valve: 3rd identical call passes.
// Read, Grep, Glob and read-only Bash are never blocked (delegation-first, not delegation-only); main() logs them as fable_read.
function fableExecDeny(input, tool, ti) {
  let why = '', key = '';
  if (tool === 'Bash') {
    const cmd = String(ti.command || '');
    const v = fableBashVerdict(cmd);
    if (v.ok) { stat.log(input.cwd, 'fable_read', 'Bash', '-'); return; }
    key = cmd;
    const cut = (x) => String(x).replace(/\s+/g, ' ').slice(0, 100);
    if (v.blocked && v.blocked.length) {
      why = `Spawn kane:grunt now to run: ${v.blocked.map(cut).join('; ')}. Blocked segment${v.blocked.length > 1 ? 's' : ''}: ${v.blocked.map((x) => `"${cut(x)}"`).join('; ')}.` +
        (v.allowed.length ? ` Resend only the read-only part: ${v.allowed.map(cut).join(' && ')}.` : '');
    } else {
      why = `Spawn kane:grunt now to run: ${cut(cmd)}. Blocked: the command uses a redirect outside .ai/, $ expansion, backticks, a subshell, background & or an unterminated heredoc; resend only plain read-only segments.`;
    }
  } else if (tool === 'Monitor') {
    key = JSON.stringify(ti);
    why = 'Monitor is polling and is denied. Use foreground agents (the result returns in the tool result) or end the turn.';
  } else return;
  if (bump(input.session_id, 'fexec:' + h(tool + '|' + key)) > 2) return;
  stat.log(input.cwd, 'deny_fable_exec', tool, key.slice(0, 60));
  deny(`[kane] ${why} ${tool === 'Bash' ? FABLE_ALLOWED + ' ' : 'Fable ≈ 80× Haiku per token. '}${FABLE_VALVE}`);
}
// Bytes a Read will load (file size), '-' when unknown or not a single file.
function readBytes(input, ti) {
  try { return fs.statSync(path.resolve(input.cwd || process.cwd(), String(ti.file_path || ''))).size; } catch { return '-'; }
}

// ---- CodeGraph-exclusive (Fable profile, repos with .codegraph/): code search/navigation only via CodeGraph, no valve.
// Mirrors the owner's codegraph-first hook (search heads, xargs, pipe filtering) but never opens after a first CodeGraph call, covers `git grep`,
// and runs for sub-agents too (Fable detected through the session_id model cache).
const SEARCH_HEADS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'find']);
const NOTE_DIR = /(^|\/)(\.ai|wiki|\.claude|docs)(\/|$)/;
const DATA_EXT = /\.(md|txt|log|json|jsonl|yaml|yml|csv|tsv|toml)$/i;
const notesTarget = (p) => { const n = path.normalize(String(p)).replace(/\\/g, '/'); return NOTE_DIR.test(n) || DATA_EXT.test(n); };
const SEARCH_VALUE_FLAGS = new Set(['-A', '-B', '-C', '-m', '-d', '-D', '-g', '-t', '-T', '-j', '-M', '--glob', '--iglob', '--type', '--type-not', '--max-count', '--max-depth', '--include', '--exclude', '--exclude-dir', '--context', '--after-context', '--before-context', '--label', '--binary-files', '--directories', '--devices', '--sort', '--sortr', '--ignore-file']);
function hasCodegraph(start) {
  for (let dir = path.resolve(start || process.cwd()); ; dir = path.dirname(dir)) {
    try { if (fs.statSync(path.join(dir, '.codegraph')).isDirectory()) return true; } catch { /* keep walking */ }
    if (path.dirname(dir) === dir) return false;
  }
}
// Quote-aware split of a command into chains (&& || ; newline) of pipeline stages (|); heredoc bodies are data.
function pipelines(cmd) {
  const s = String(cmd).replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, ' ');
  const chains = []; let stages = [], cur = '', q = '';
  const endStage = () => { stages.push(cur); cur = ''; }, endChain = () => { endStage(); chains.push(stages); stages = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q) q = ''; else if (q === '"' && c === '\\') cur += s[++i] || ''; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '\\') { cur += c + (s[++i] || ''); continue; }
    if (c === '&' && s[i + 1] === '&') { i++; endChain(); continue; }
    if (c === '|' && s[i + 1] === '|') { i++; endChain(); continue; }
    if (c === ';' || c === '\n') { endChain(); continue; }
    if (c === '|') { endStage(); continue; }
    cur += c;
  }
  endChain();
  return chains;
}
// Positional args of a grep-like command → { pattern given, paths }.
function searchPaths(args, findMode) {
  if (findMode) { const p = []; for (const x of args) { if (x.startsWith('-') || x === '(' || x === '!' || x === '\\(') break; p.push(x); } return p; }
  const paths = []; let patternGiven = false, dashdash = false;
  for (let i = 0; i < args.length; i++) {
    const x = args[i];
    if (!dashdash && x === '--') { dashdash = true; if (patternGiven) paths.length = 0; continue; }
    if (!dashdash && x.startsWith('-') && x.length > 1) {
      if (x === '-e' || x === '--regexp' || x === '-f' || x === '--file') { patternGiven = true; i++; continue; }
      if (SEARCH_VALUE_FLAGS.has(x)) i++;
      continue;
    }
    if (!patternGiven) { patternGiven = true; continue; }
    paths.push(x);
  }
  return paths;
}
function stageTokens(stage) {
  let t = tokenize(stage.trim());
  for (;;) {
    if (t.length && (ENV_ASSIGN.test(t[0]) || ['sudo', 'command', 'time', 'nice', 'env'].includes(t[0]))) t = t.slice(1);
    else if (t[0] === 'timeout' && t.length > 1) t = t.slice(2);
    else return t;
  }
}
// Does this Bash command search code outside notes/data and outside another command's output?
function bashCodeSearch(cmd) {
  for (const stages of pipelines(cmd)) {
    stages.forEach((st, idx) => {
      const t = stageTokens(st); if (!t.length) return;
      const head = path.basename(t[0]);
      if (head === 'xargs' && t.slice(1, 4).some((x) => SEARCH_HEADS.has(path.basename(x)))) throw new Error('code-search');
      if (idx > 0) return; // filtering another command's output
      let paths = null;
      if (SEARCH_HEADS.has(head)) paths = searchPaths(t.slice(1), head === 'find');
      else if (head === 'git') {
        let r = t.slice(1);
        for (;;) { if (r[0] === '--no-pager') r = r.slice(1); else if ((r[0] === '-C' || r[0] === '-c') && r.length > 1) r = r.slice(2); else break; }
        if (r[0] === 'grep') paths = searchPaths(r.slice(1), false);
      }
      if (paths && !(paths.length > 0 && paths.every(notesTarget))) throw new Error('code-search');
    });
  }
}
function isCodeSearch(tool, ti) {
  if (tool === 'Grep') return !(ti.path && notesTarget(ti.path));
  if (tool === 'Glob') return !notesTarget(ti.path || ti.pattern || '');
  if (tool === 'Bash') { try { bashCodeSearch(ti.command); return false; } catch { return true; } }
  return false;
}
function codegraphExclusive(input, tool, ti, fab) {
  if (!['Grep', 'Glob', 'Bash'].includes(tool) || !isCodeSearch(tool, ti) || !hasCodegraph(input.cwd) || !fab()) return false;
  stat.log(input.cwd, 'deny_codegraph', tool, String(ti.command || ti.pattern || '').slice(0, 60));
  deny('[kane] CodeGraph is the only code search/navigation tool in this repo (.codegraph/ exists): use `codegraph explore "<symbols or question>"`, `codegraph node <symbol-or-file>` (source + callers), or the mcp__codegraph*__codegraph_* tools (explore, node, callers, search). Then read the located file directly (Read, cat, sed -n). Allowed without CodeGraph: searches inside .ai/, wiki/, .claude/, docs/ or on md|txt|log|json|jsonl|yaml|yml|csv|tsv|toml files, and filtering another command\'s output (ls | grep x). No retry exception: a repeated identical call is denied again.');
  return true;
}

// First main-session tool call of a Fable session whose SessionStart brief was not injected (probe writes the marker when it injects).
function pendingBrief(input, fab) {
  try {
    const m = require('./model.js');
    if (!String(input.session_id || '').replace(/[^\w-]/g, '') || m.briefMarked(input.session_id) || !isKaneProject(input.cwd) || !fab()) return '';
    m.markBrief(input.session_id);
    return m.fableBriefWithRoster(input.cwd);
  } catch { return ''; }
}
function main() {
  const input = readInput();
  const tool = input.tool_name;
  const ti = input.tool_input || {};
  let fabMemo;
  const fab = () => (fabMemo === undefined ? (fabMemo = fableProfile(input)) : fabMemo);
  const isSub = !!input.agent_id || String(input.transcript_path || '').replace(/\\/g, '/').includes('/subagents/');
  if (!isSub) BRIEF = pendingBrief(input, fab);
  route(input, tool, ti, fab, isSub);
  if (BRIEF && !emitted) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: BRIEF } })); // silent call: context only, no decision
}
function route(input, tool, ti, fab, isSub) {
  if (codegraphExclusive(input, tool, ti, fab)) return; // trước cổng agent con: áp cho cả sub-agent của Fable
  if (isSub) return; // agent con
  // Chạy cả ngoài dự án kane: đo thật 2026-11-26 (claude -p, cwd không có .ai/STATE.md) 3 agent general-purpose lọt vì cổng isKaneProject.
  if ((tool === 'Agent' || tool === 'Task') && denyBuiltinAgent(input, ti, fab())) return;
  if (!isKaneProject(input.cwd)) return; // không phải dự án kane (việc TRỰC TIẾP / ngoài kane)
  if (['Read', 'Grep', 'Glob', 'Monitor'].includes(tool)) { // Opus: không đụng
    if (!fab()) return;
    if (tool === 'Monitor') fableExecDeny(input, tool, ti);
    else stat.log(input.cwd, 'fable_read', tool, tool === 'Read' ? readBytes(input, ti) : '-');
    return;
  }
  // Đo thật (v4.16.7): bị chặn giao builder, Opus tự heredoc file .ai/phan_ky/ để qua hook → phân kỳ chỉ do kane:scout viết.
  const pkPath = /[\\/]\.ai[\\/]phan_ky[\\/]|^\.ai[\\/]phan_ky[\\/]/;
  const pkWrite = (['Write', 'Edit', 'MultiEdit'].includes(tool) && pkPath.test(String(ti.file_path || ''))) ||
    ((tool === 'Bash' || tool === 'PowerShell') && /(?:>>?|tee\s+(?:-a\s+)?|Set-Content[^|;\n]*|Out-File[^|;\n]*)\s*["']?[^\s"'|;]*\.ai[\\/]phan_ky[\\/]/i.test(String(ti.command || '')));
  if (pkWrite) {
    stat.log(input.cwd, 'deny_phanky_self');
    return deny('[kane] file .ai/phan_ky/ phải do kane:scout CHẾ ĐỘ phan_ky viết (haiku, lăng kính độc lập), không do điều phối viên tự viết. Spawn scout với RA = file đó; số liệu đã có (profile, log) đưa vào VÀO của brief.');
  }
  // Đo thật (v4.16.5): Opus tự viết docs/hieu_nang.md (lint 4 cờ văn máy) thay vì giao writer.
  const doc = humanDocWrite(tool, ti);
  if (doc) {
    if (bump(input.session_id, 'doc:' + h(doc)) > 2) return;
    stat.log(input.cwd, 'deny_doc', path.basename(doc));
    if (fab()) return deny(`[kane] human-readable document (${path.basename(doc)}) → delegate to kane:writer via skill kane:write-human-docs (TYPE · READER · PURPOSE · SOURCES · OUTPUT); the writer follows van_phong.md and lints itself (Fable ≈ 80× Haiku per token). Small edits to an existing document you may do yourself. Exception: the same file denied twice → the 3rd identical call passes.`);
    return deny(`[kane] tài liệu cho người đọc (${path.basename(doc)}) → giao kane:writer qua skill kane:write-human-docs (LOẠI · NGƯỜI ĐỌC · MỤC ĐÍCH · NGUỒN · RA); writer viết theo van_phong.md và tự chạy lint. Sửa nhỏ tài liệu có sẵn thì được tự làm. (Cùng file bị chặn 2 lần thì lần 3 được qua.)`);
  }
  // Resume agent: giữ khuôn trả về (spawn đã có [kane khuôn]; tin SendMessage thì chưa → builder bỏ nhãn, gate trả về 1 lượt).
  if (tool === 'SendMessage' && ti.message && !String(ti.message).includes('[kane khuôn]') && !/^main$/.test(String(ti.to || ''))) {
    emitted = true;
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
      updatedInput: { ...ti, message: String(ti.message) + '\n[kane khuôn] Trả lời bằng đúng khối TRẢ VỀ có nhãn trong định nghĩa agent của bạn (như lần đầu).' }, ...(BRIEF && { additionalContext: BRIEF }) } }));
    return;
  }
  const codeFile = codeWriteTarget(tool, ti);
  if (codeFile) {
    if (bump(input.session_id, 'code:' + h(codeFile)) > 2) return; // van thoát theo file (sửa 1 dòng gấp)
    stat.log(input.cwd, 'deny_code', path.basename(codeFile));
    if (fab()) return deny(`[kane] Spawn kane:builder now: VIỆC=<the change you were about to make to ${path.basename(codeFile)}>, the acceptance test, the files. After a critic BLOCK or failing test: SendMessage the old builder with the points. You may write .ai/, CLAUDE.md, .md docs, config. Exception: the same file denied twice → the 3rd identical call passes.`);
    return deny(`[kane] điều phối viên không tự sửa code (${path.basename(codeFile)}). Sửa sau critic BLOCK / test FAIL → SendMessage builder cũ kèm các điểm cần sửa (giữ context, có test đỏ trước); việc mới → spawn kane:builder. Được tự ghi: .ai/, CLAUDE.md, tài liệu .md, cấu hình. (Cùng file bị chặn 2 lần thì lần 3 được qua.)`);
  }
  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = String(ti.command || '');
    if (tool === 'Bash' && ti.run_in_background === true && fab()) { // Fable: không chạy nền, không valve
      stat.log(input.cwd, 'deny_fable_exec', 'Bash', 'background');
      return deny('[kane] no background Bash under the Fable profile: a background job forces polling or waiting turns, each a Fable request (≈ 80× Haiku per token). Run it foreground, or delegate to kane:grunt (haiku, foreground) which returns OK/FAIL.');
    }
    // Đo thật (v4.16): Opus `echo waiting` / sleep để chờ agent nền — agent nền tự báo khi xong, lượt này là phí.
    if (/^\s*(sleep\s+\d+|Start-Sleep\b[^;|&]*|timeout\s+\/t\s+\d+|echo\s+["']?[^;|&\n]*(wait|chờ|đợi)[^;|&\n]*["']?)\s*$/i.test(cmd)) {
      stat.log(input.cwd, 'deny_wait');
      if (fab()) return deny('[kane] no waiting turns: sub-agents run foreground and return in the tool result (a Fable request ≈ 80× Haiku per token). Do other independent work or end the turn. Exception: a long job you must start yourself → delegate it to kane:grunt (foreground).');
      return deny('[kane] không cần chờ chủ động: agent nền tự gửi thông báo khi xong. Làm việc khác không phụ thuộc kết quả, hoặc kết thúc lượt.');
    }
    // Đo thật (v4.16): đã giao scout tra PyPI mà Opus vẫn tự curl → web qua lệnh shell cũng là tra web.
    const url = cmd.replace(/"[^"]*localhost[^"]*"|'[^']*localhost[^']*'/g, '').match(/\b(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b[^|;&\n]*?(https?:\/\/(?!localhost|127\.0\.0\.1)[^\s"'|;)]+)/i);
    if (url) {
      if (bump(input.session_id, 'web:' + h(url[1])) > 2) return;
      stat.log(input.cwd, 'deny_web', 'shell');
      if (fab()) return deny('[kane] the orchestrator does not search the web itself, curl/wget included (Fable ≈ 80× Haiku per token). Spawn kane:scout (haiku). localhost is allowed. Exception: the same URL denied twice → the 3rd identical call passes (use when you only need to open one URL the user gave).');
      return deny('[kane] điều phối viên không tự tra web (kể cả curl/wget). Kết quả đã giao scout thì chờ scout; chưa giao → spawn kane:scout. localhost (kiểm dev server) được qua. (Cùng URL bị chặn 2 lần thì lần 3 được qua.)');
    }
    if (!isTestCommand(cmd)) { if (tool === 'Bash' && fab()) fableExecDeny(input, 'Bash', ti); return; }
    if (bump(input.session_id, 'test:' + h(cmd)) > 2) return; // van thoát theo đúng lệnh
    stat.log(input.cwd, 'deny_test', cmd.slice(0, 60));
    if (fab()) return deny(`[kane] Spawn kane:grunt now to run: ${cmd.replace(/\s+/g, ' ').slice(0, 120)}. It returns OK/FAIL + the failing tests. Exception: the same command denied twice → the 3rd identical call passes.`);
    return deny('[kane] LUẬT CỨNG 1: điều phối viên không tự chạy test/kiểm chứng. Giao `kane:grunt` (haiku, rẻ ~1/40 Opus) chạy lệnh này và trả OK/FAIL + test hỏng. (Cùng lệnh bị chặn 2 lần thì lần 3 được qua.)');
  }
  if (tool === 'Agent' || tool === 'Task') {
    // Agent dựng sẵn chạy trên model phiên chính (Opus) — docs sub-agents: Explore/Plan/general-purpose kế thừa model.
    if (!OPUS_BUILTIN.has(String(ti.subagent_type || 'general-purpose')) || (fab() ? /^(haiku|sonnet|opus)$/i : /^(haiku|sonnet)$/i).test(String(ti.model || ''))) {
      const d = require('./effort.js').decide(ti.subagent_type, ti.prompt, ti.effort);
      if (d) stat.log(input.cwd, 'effort', ti.subagent_type, d.effort, d.why);
      if (/\b(wait|placeholder|chờ|đợi)\b/i.test(String(ti.description || '')) && String(ti.prompt || '').length < 400) {
        stat.log(input.cwd, 'deny_wait', ti.subagent_type);
        if (fab()) return deny('[kane] do not spawn an agent just to wait: sub-agents run foreground and return in the tool result (a Fable request ≈ 80× Haiku per token). End the turn or do other work.');
        return deny('[kane] không spawn agent chỉ để chờ: agent nền tự báo khi xong. Kết thúc lượt hoặc làm việc khác.');
      }
      // Đo thật (v4.16): lời nhắc mềm bị bỏ qua; van "lần 2 cho qua" bị lách; dòng "PHÂN KỲ: bỏ qua" bị dùng cả cho tính năng mới.
      // → LUẬT CỨNG 2 tuyệt đối: chỉ qua khi đã có file phân kỳ, brief là sửa lỗi (bugfix.md có quy trình riêng), hoặc STATE ghi mức trực tiếp.
      const isBugfix = /\b(?:fix|bugfix|hotfix)\/|sửa lỗi|tái hiện lỗi|test tái hiện|bugfix|\bbug ?fix\b|CHẾ ĐỘ[\s*_`]*:[\s*_`]*loi\b/i.test(String(ti.prompt || '') + ' ' + String(ti.description || ''));
      if (ti.subagent_type === 'kane:builder' && !isBugfix && !hasPhanKy(input.cwd)) {
        stat.log(input.cwd, 'deny_phanky');
        return deny('[kane] LUẬT CỨNG 2: chưa có .ai/phan_ky/ nào — việc đầu mốc cần phân kỳ TRƯỚC khi giao builder (kể cả việc nhỏ; mức VỪA chỉ tốn 1 scout haiku). Spawn 1 kane:scout CHẾ ĐỘ phan_ky gộp 3 lăng kính (lỗi thực tế · đầu vào biên · pre-mortem) + #0, RA = .ai/phan_ky/<mốc>.md, rồi đưa R#/B# vào tiêu chí + brief builder. Có thể chạy song song với việc của grunt/scout khác.');
      }
      // Đo thật (v4.16, 5/5 lần chạy): brief có `TRẢ VỀ:` riêng làm builder bỏ khối nhãn → gate trả về 1 lượt sonnet. Giữ khuôn bằng câu nối thêm (0 token Opus).
      let prompt = ti.prompt;
      if (FIXED_FORMAT.has(ti.subagent_type) && /TRẢ VỀ[\s*_`]*:/i.test(String(prompt || '')) && !String(prompt).includes('[kane khuôn]')) {
        prompt = String(prompt) + '\n[kane khuôn] Khối TRẢ VỀ có nhãn trong định nghĩa agent của bạn vẫn BẮT BUỘC (dòng đầu/nhãn đúng khuôn); các mục "TRẢ VỀ" của brief trên là phần THÊM, đặt sau khối đó.';
      }
      const upd = {};
      if (d) upd.effort = d.effort;
      if (prompt !== ti.prompt) upd.prompt = prompt;
      // Đo thật (v4.17, 15 lượt Opus): 5/7 spawn chạy nền → 4 lượt chỉ-chữ "đang chờ" + lượt thức dậy khi agent báo xong.
      // Foreground: kết quả về ngay trong tool_result; nhiều Agent cùng 1 lượt vẫn chạy song song. Tắt: KANE_BACKGROUND=1.
      if (fab()) { if (ti.run_in_background !== false) upd.run_in_background = false; } // Fable: mọi Agent chạy foreground, kể cả KANE_BACKGROUND=1
      else if (/^kane(?:-[a-z]+)?:/.test(String(ti.subagent_type || '')) && ti.run_in_background !== false && process.env.KANE_BACKGROUND !== '1') upd.run_in_background = false;
      if (Object.keys(upd).length) { emitted = true; process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { ...ti, ...upd }, ...((d || BRIEF) && { additionalContext: [d && `[kane effort] ${ti.subagent_type} → ${d.effort} (${d.why})`, BRIEF].filter(Boolean).join('\n') }) } })); }
      return;
    }
  }
  if (WEB_TOOLS.has(tool)) {
    const target = ti.query || ti.url || ti.prompt || JSON.stringify(ti);
    if (bump(input.session_id, 'web:' + h(target)) > 2) return; // van thoát theo đúng truy vấn/URL
    stat.log(input.cwd, 'deny_web', tool);
    if (fab()) return deny('[kane] HARD RULE: the orchestrator does not search/fetch the web itself (Fable ≈ 80× Haiku per token). Spawn kane:scout (haiku) with a brief GOAL/INPUT/OUTPUT/STOP WHEN; scout uses Exa/Context7 and writes sources to .ai/runs/. Exception: the same query/URL denied twice → the 3rd identical call passes (use when you only need to open one URL the user gave).');
    return deny('[kane] LUẬT CỨNG: điều phối viên không tự search/fetch web. Spawn `kane:scout` (haiku) với brief MỤC TIÊU/VÀO/RA/DỪNG KHI; scout dùng Exa/Context7 và ghi nguồn vào .ai/runs/. (Cùng truy vấn/URL bị chặn 2 lần thì lần 3 được qua — dùng khi chỉ cần mở đúng 1 URL user đưa.)');
  }
}

if (require.main === module) {
  try { main(); } catch { /* fail-open */ }
  process.exit(0);
}
module.exports = { isTestCommand, codeWriteTarget, humanDocWrite, fableBashOk };
