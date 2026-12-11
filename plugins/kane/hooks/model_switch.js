// kane plugin — PostModelSwitch: keep the model cache (model.js) in step with /model changes. Silent, never blocks.
let input = {};
try { input = JSON.parse(require('fs').readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
try { require('./model.js').cacheModel(input.session_id, input.to_model, true); } catch { /* fail-open */ }
process.exit(0);
