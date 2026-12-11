// kane plugin — SubagentStop: báo cáo sai khuôn → trả agent về sửa NGAY (thay cho lượt Opus SendMessage "thiếu nhãn").
// Chỉ chặn 1 lần (stop_hook_active → cho qua), chỉ trong dự án kane, mọi lỗi → cho qua.
const fs = require('fs');
const path = require('path');

const BUILDER_LABELS = ['NHÁNH', 'TEST', 'TÁI DÙNG', 'LIÊN KẾT', 'PHẠM VI', 'CHECK', 'MAP', 'GOTCHA', 'CHẶN'];

// Lazy + guarded: a broken model.js must never take the legacy gate down (fail open → profile off).
function fableProfile(input) { try { return require('./model.js').fableProfile(input); } catch { return false; } }

function isKaneProject(start) {
  for (let dir = path.resolve(start || process.cwd()); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.ai', 'STATE.md'))) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

// Fable profile: báo cáo ngắn + có bằng chứng (spec 2026-12-10). Chỉ chạy khi check(..., fable=true).
const CAPS = { 'kane:grunt': 15, 'kane:scout': 40, 'kane:builder': 40, 'kane:critic': 40, 'kane:writer': 20 };
const FILE_LINE = /[\w./-]+\.\w+:\d+/;
const CRITIC_EVIDENCE = /[\w./-]+\.\w+:\d+|\b(?:dòng|line)\s*\d+|\.ai\/[\w./-]+/i; // file:line, 'dòng N'/'line N', or a .ai/ path
function fableCheck(agent, t) {
  const cap = CAPS[agent];
  if (!cap) return '';
  const n = t.split('\n').length, short = agent.replace(/^kane:/, '');
  if (n > cap) return `report is ${n} lines (cap ${cap} for ${short}): put the details in .ai/runs/<date>-${short}-<topic>.md and return ≤${cap} lines ending with that path. Do no more work.`;
  if (agent === 'kane:critic') {
    const m = t.split('\n')[0].match(/BLOCK\s*(\d+)/i);
    const mode = (t.match(/CH[ẾE]\s*ĐỘ[\s*_`]*:[\s*_`]*(\w+)/i) || [])[1]; // undetectable mode → accept
    if (m && Number(m[1]) > 0 && mode && mode.toLowerCase() === 'code' && !CRITIC_EVIDENCE.test(t)) return 'a code-mode critic BLOCK needs evidence: cite at least one file:line (or "dòng N" / a .ai/ path). Return the same verdict with the evidence, no new review.';
  }
  if (agent === 'kane:scout' && n > 15 && !(FILE_LINE.test(t) || /\.ai\/runs\//.test(t) || /https?:\/\//.test(t))) return 'a scout report over 15 lines must cite a source (file:line or URL) or a .ai/runs/ path. Add the source or move the details to .ai/runs/<date>-scout-<topic>.md and return ≤15 lines with that path.';
  return '';
}

// Trả lý do cần sửa, hoặc '' nếu đạt.
function check(agent, msg, fable) {
  const r = baseCheck(agent, msg);
  if (r || !fable) return r;
  const t = String(msg || '').trim();
  if (!t || /CHẶN:\s*(HẾT LƯỢT|CẦN NGƯỜI|CẦN TRÌNH DUYỆT)/i.test(t)) return '';
  return fableCheck(agent, t);
}
function baseCheck(agent, msg) {
  const t = String(msg || '').trim();
  if (!t || /CHẶN:\s*(HẾT LƯỢT|CẦN NGƯỜI|CẦN TRÌNH DUYỆT)/i.test(t)) return ''; // rỗng (SubagentHandback) / sắp hết maxTurns → không ép thêm lượt
  if (agent === 'kane:builder') {
    if (/CHẶN:\s*(THIẾU|CẦN|HẾT)/i.test(t)) return ''; // dừng sớm có lý do — điều phối viên xử lý
    const miss = BUILDER_LABELS.filter((l) => !new RegExp('(^|[\\n·|])\\s*[*`>-]*\\s*' + l + '(?:/[^:]*)?\\s*[*`]*:', 'i').test(t));
    return miss.length ? `báo cáo thiếu nhãn: ${miss.join(', ')}. Trả lại khối TRẢ VỀ đủ nhãn (≤10 dòng), không làm thêm việc.` : '';
  }
  if (agent === 'kane:critic') {
    return /^\s*[*`]*KẾT\s*[*`]*:\s*\S/i.test(t) ? '' : 'dòng ĐẦU TIÊN phải là `KẾT: PASS | BLOCK <n> | WARN <m>`. Trả lại đúng khuôn của CHẾ ĐỘ, không soát thêm.';
  }
  if (agent === 'kane:grunt') {
    const ok = /^\s*[*`]*(OK|FAIL)\b/m.test(t);
    return ok && t.length <= 1200 ? '' : 'TRẢ VỀ đúng 1 dòng `OK <tóm tắt> [file RA]` hoặc `FAIL <n>/<tổng> | <test hỏng + lỗi> | RA:<file>`; chi tiết để trong file RA. Không chạy thêm lệnh.';
  }
  return '';
}

function main() {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return; }
  if (input.stop_hook_active || !isKaneProject(input.cwd)) return;
  const reason = check(input.agent_type, input.last_assistant_message, fableProfile(input));
  if (reason) require('./stat.js').log(input.cwd, 'gate_block', input.agent_type, reason.slice(0, 60));
  if (reason) process.stdout.write(JSON.stringify({ decision: 'block', reason: '[kane gate] ' + reason }));
}

if (require.main === module) {
  try { main(); } catch { /* fail-open */ }
  process.exit(0);
}
module.exports = { check };
