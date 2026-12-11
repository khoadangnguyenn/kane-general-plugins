const assert = require('assert');
const { debounce } = require('../debounce');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let calls = [];
  let f = debounce((...a) => calls.push(a), 30);
  f(1); f(2); f(3);
  assert.strictEqual(calls.length, 0);
  await sleep(80);
  assert.deepStrictEqual(calls, [[3]], 'trailing only, last args');

  calls = [];
  f = debounce((...a) => calls.push(a), 30, { leading: true });
  f('a');
  assert.deepStrictEqual(calls, [['a']], 'leading immediate');
  await sleep(80);
  assert.deepStrictEqual(calls, [['a']], 'lone call fires once');
  f('b'); f('c'); f('d');
  assert.deepStrictEqual(calls, [['a'], ['b']]);
  await sleep(80);
  assert.deepStrictEqual(calls, [['a'], ['b'], ['d']], 'trailing with last args');
  f('e');
  assert.strictEqual(calls.length, 4, 'new burst leads again');
  await sleep(80);
  assert.strictEqual(calls.length, 4);

  const o = { v: 7, g: debounce(function () { calls.push([this.v]); }, 20) };
  o.g();
  await sleep(60);
  assert.deepStrictEqual(calls[calls.length - 1], [7], 'this preserved');
  console.log('ok');
})().catch((e) => { console.error(e.message); process.exit(1); });
