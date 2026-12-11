#!/usr/bin/env node
const { Queue } = require('./queue');
const { Worker } = require('./worker');

async function demo(stdout) {
  const q = new Queue();
  for (const n of [1, 2, 3]) q.push({ n });
  const w = new Worker({ queue: q, handler: async (p) => stdout.write(`job ${p.n}\n`) });
  await w.drain();
}

function main(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  if (argv[0] === 'demo') {
    demo(stdout);
    return 0;
  }
  stderr.write('usage: node cli.js demo\n');
  return 2;
}

module.exports = { main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
