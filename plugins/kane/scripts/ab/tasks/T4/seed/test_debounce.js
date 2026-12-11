const assert = require('assert');
const { debounce } = require('./debounce');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let n = 0;
  const f = debounce(() => { n++; }, 20, { leading: true });
  f();
  await sleep(60);
  assert.strictEqual(n, 1, 'lone leading call must fire once, got ' + n);
  console.log('ok');
})();
