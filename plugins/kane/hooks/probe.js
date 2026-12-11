// kane plugin — SessionStart: đồng bộ .ai/ref, dò công cụ thiếu (chỉ lúc startup), nhắc sau khi nén context.
// Dùng tay: node probe.js --sync   (chép tham chiếu vào .ai/ref của thư mục hiện tại, kể cả khi chưa khởi tạo)
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// model.js is loaded lazily and guarded: a broken file must not break the SessionStart brief.
const model = (() => { try { return require('./model.js'); } catch { return null; } })();
const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..');
const force = process.argv.includes('--sync');

let input = {};
if (!force) {
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* không có stdin */ }
}

if (!force && input.model && model) model.cacheModel(input.session_id, input.model); // guard/gate đọc lại model phiên chính từ cache này

// Tập plugin kane đang bật lúc mở phiên → ~/.cache/kane/phien/<session_id>.json, để thanh trạng thái (scripts/thanh_trang_thai.py) báo ↻ khi cấu hình đổi.
// Gộp enabledPlugins người dùng < dự án < local như Claude Code. Chỉ startup/resume (tiến trình mới) ghi đè; clear/compact chỉ ghi khi chưa có. Im lặng, không chặn phiên.
function ghiPhien() {
  try {
    const sid = String(input.session_id || '');
    if (!/^[\w-]+$/.test(sid) || process.argv.includes('--precompact')) return;
    const doc = (f) => { try { const d = JSON.parse(fs.readFileSync(f, 'utf8')).enabledPlugins; return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; } };
    const home = process.env.KANE_CLAUDE_HOME || path.join(require('os').homedir(), '.claude');
    const dir = path.resolve(input.cwd || process.cwd());
    const gop = Object.assign({}, doc(path.join(home, 'settings.json')), doc(path.join(dir, '.claude', 'settings.json')), doc(path.join(dir, '.claude', 'settings.local.json')));
    const ten = Object.keys(gop).filter((k) => gop[k] === true).map((k) => k.split('@')[0]).filter((n) => n === 'kane' || n.startsWith('kane-')).sort();
    const out = path.join(process.env.KANE_CACHE_DIR || path.join(require('os').homedir(), '.cache', 'kane'), 'phien', `${sid}.json`);
    if (!['startup', 'resume'].includes(input.source) && fs.existsSync(out)) return;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ plugins: ten }));
  } catch { /* cache lỗi không được chặn phiên */ }
}
if (!force) ghiPhien();

// Gốc dự án = thư mục gần nhất (đi ngược lên) có .ai/STATE.md
function findProject(start) {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.ai', 'STATE.md'))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

function syncRef(projectDir) {
  const ref = path.join(projectDir, '.ai', 'ref');
  fs.mkdirSync(ref, { recursive: true });
  let n = 0;
  for (const skill of fs.readdirSync(path.join(pluginRoot, 'skills'))) {
    const dir = path.join(pluginRoot, 'skills', skill, 'tham-chieu');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) { fs.copyFileSync(path.join(dir, f), path.join(ref, f)); n++; }
  }
  return n;
}

if (force) { console.log(`[kane] đã chép ${syncRef(process.cwd())} file tham chiếu vào .ai/ref`); process.exit(0); }

const project = findProject(input.cwd || process.cwd());
if (!project) process.exit(0); // không phải dự án kane → im lặng, 0 token

const stateTxt = (() => { try { return fs.readFileSync(path.join(project, '.ai', 'STATE.md'), 'utf8'); } catch { return ''; } })();
const modeOf = () => (stateTxt.match(/Chế độ:\s*([^\n]*?)(?:\s{2,}|$)/m) || [])[1] || '';

// PreCompact: stdout = chỉ dẫn cho bản tóm tắt nén (docs hooks#precompact-output).
if (process.argv.includes('--precompact')) {
  console.log(`Dự án kane (chế độ: ${modeOf() || '?'}). Bản tóm tắt PHẢI giữ: mục tiêu /goal đang chạy + điều kiện; việc đang làm và id/tên agent đang chạy nền (để SendMessage tiếp); BLOCK critic chưa đóng; test đang FAIL (id + lỗi); giả thuyết failing/biến thể và kill; quyết định user vừa chốt; đường dẫn file runs/ vừa tạo. BỎ: output lệnh thô, nội dung file đã đọc, báo cáo agent đã xử lý xong (sự thật nằm trong .ai/STATE.md — ghi rằng phải đọc lại nó).`);
  process.exit(0);
}

try { syncRef(project); } catch { /* không chặn phiên */ }

// Bảng định tuyến lấy từ plugin (hooks/dinh_tuyen.json) — không chép cứng vào CLAUDE.md dự án nên không bao giờ cũ.
// Fable profile: thay phần chân bảng định tuyến (không đụng các dòng agent).
function roster(fable) {
  if (fable) model.markBrief(input.session_id); // guard.js must not inject the same brief again
  try {
    const t = JSON.parse(fs.readFileSync(path.join(__dirname, 'dinh_tuyen.json'), 'utf8')).agents;
    return '[kane định tuyến — agent có sẵn, giao đúng loại; tự làm chỉ khi ≤3 tool call ngắn]\n' +
      t.map((a) => `${a.agent} (${a.model}): ${a.giao} — KHÔNG: ${a.khong}`).join('\n') +
      (fable ? '\n' + model.fableBrief(input.cwd) : '\nTiết kiệm lượt (mỗi lượt Opus ≈ $0.04): kết quả cần ngay cho bước kế → spawn foreground (run_in_background: false); việc độc lập → nhiều Agent trong CÙNG 1 lượt. Sẽ cần SendMessage → nạp nó (ToolSearch select:SendMessage) ngay trong lượt spawn đầu.' +
      '\nAgent nền tự báo khi xong: không sleep/echo chờ, không spawn agent để chờ. Đã giao việc cho agent thì không tự làm lại việc đó (vd tự curl khi scout đang tra). Agent dựng sẵn Explore/general-purpose/Plan chạy trên Opus → không dùng. Skill: kane:write-human-docs (tài liệu), kane:switch (đổi chế độ), kane:maintain.');
  } catch { return ''; }
}

// Kiểm đủ file của chế độ (thay lượt `ls` của tiep-tuc bước 4 — đo: 9/9 lần chạy tốn 1 lượt Opus cho việc này).
function fileCheck(state) {
  const ex = (p) => fs.existsSync(path.join(project, p));
  const need = [];
  if (/NGHIÊN CỨU|Luồng phụ: NC/i.test(state)) need.push('.ai/findings.md', '.ai/so_cai.md');
  if (/XÂY DỰNG|TRIỂN KHAI/i.test(state)) {
    let cm = ''; try { cm = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'); } catch { /* chưa có */ }
    if (!/^## Cấu trúc/m.test(cm)) need.push('CLAUDE.md#Cấu trúc');
    if (/quy mô\s*[:：]?\s*[ML]\b|·\s*quy mô [ML]\b/i.test(state)) need.push('.ai/MAP.md');
  }
  if (/TRIỂN KHAI/i.test(state)) need.push('SPEC.md');
  const miss = need.filter((p) => p.includes('#') ? true : !ex(p));
  return `[kane kiểm file] ${miss.length ? 'thiếu: ' + miss.join(', ') + ' → kane:switch ĐẢM BẢO' : 'đủ file của chế độ'}`;
}

const detected = (() => { try { return model ? model.detect(input) : { fam: 'unknown', src: 'none' }; } catch { return { fam: 'unknown', src: 'none' }; } })();
const fable = detected.fam === 'fable' && process.env.KANE_FABLE_PROFILE !== 'off';
try { require('./stat.js').log(project, 'probe_model', detected.fam, detected.src); } catch { /* debug only */ }
const notes = [];
if ((input.source || 'startup') === 'startup') {
  const has = (c) => {
    try { execSync((process.platform === 'win32' ? 'where ' : 'command -v ') + c, { stdio: 'ignore' }); return true; }
    catch { return false; }
  };
  const missing = ['codegraph', 'gh'].filter((c) => !has(c));
  if (missing.length) notes.push(`[kane] máy thiếu: ${missing.join(', ')} → ${missing.includes('codegraph') ? 'codegraph đang được hook setup cài nền (có từ phiên sau; tắt: KANE_NO_AUTOINSTALL=1) — phiên này dùng grep/git ls-files; ' : ''}${missing.includes('gh') ? 'không tạo PR/repo bằng gh.' : ''}`);
}
// Brief đầu phiên (ý tưởng sp_brief của plugin crew): đưa sẵn STATE + git + findings → skill không phải `cat` lại.
// Không nạp lúc `resume`: transcript cũ đã có brief (nguồn lấy từ input.source của Claude Code).
if (['startup', 'clear', ''].includes(input.source || '')) {
  const cap = (t, n) => (t.length > n ? t.slice(0, n) + '\n…(cắt)' : t);
  const rdf = (p) => { try { return fs.readFileSync(path.join(project, p), 'utf8').replace(/\r\n/g, '\n'); } catch { return ''; } };
  const git = (a) => { try { return execSync('git ' + a, { cwd: project, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  const state = rdf('.ai/STATE.md');
  const st = state.length > 4000 ? state.slice(0, 1500) + '\n…(lược giữa)…\n' + state.slice(-2400) : state;
  const lg = git('log --oneline -5'), gs = git('status --short');
  let b = '[kane brief — đã nạp sẵn, KHÔNG cat lại]\n## .ai/STATE.md\n' + st +
    (lg ? '\n## git log -5\n' + lg : '') + (gs ? '\n## git status --short\n' + cap(gs, 1200) : '');
  if (/NGHIÊN CỨU|Luồng phụ: NC/.test(state)) b += '\n## .ai/findings.md\n' + cap(rdf('.ai/findings.md'), 2500);
  notes.push(cap(b, 8000));
  notes.push(fileCheck(state));
  notes.push(roster(fable));
}
if (input.source === 'compact') {
  const mode = modeOf();
  notes.push(`[kane] context vừa nén (chế độ: ${mode || '?'}): đọc lại .ai/STATE.md rồi GỌI LẠI skill của chế độ trước khi làm tiếp. LUẬT CỨNG còn hiệu lực: không tự chạy test/đo/thí nghiệm (→ kane:grunt) · không tự search (→ kane:scout) · phân kỳ trước việc đầu mốc/đóng khung giả thuyết · critic kết mốc · chạm kill → failing + phân tích thất bại trước khi refuted.`);
  notes.push(roster(fable));
}
// Resume khi cache đã hết hạn: request đầu ghi lại TOÀN BỘ context (docs hooks#sessionstart-input, v2.1.251+).
let systemMessage;
if (input.prompt_cache_likely_expired && (input.context_tokens || 0) > 60000) {
  const usd = input.estimated_cache_write_usd ? ` ≈ $${Number(input.estimated_cache_write_usd).toFixed(2)}` : '';
  systemMessage = `[kane] Resume này gửi lại ~${Math.round(input.context_tokens / 1000)}k token${usd} vì cache đã hết hạn. Rẻ hơn: /clear rồi /kane:resume (brief STATE tự nạp, vài k token).`;
}
const hso = { hookEventName: 'SessionStart' };
if (notes.length) hso.additionalContext = notes.join('\n');
if (!input.session_title && ['startup', 'resume'].includes(input.source)) {
  hso.sessionTitle = `kane ${modeOf().split(/[(·+|]/)[0]} · ${path.basename(project)}`.replace(/\s+/g, ' ').trim();
}
if (notes.length || systemMessage || hso.sessionTitle) console.log(JSON.stringify({ hookSpecificOutput: hso, ...(systemMessage && { systemMessage }) }));
