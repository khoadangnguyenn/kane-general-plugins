#!/usr/bin/env node
const { Queue } = require('./queue');
const { Worker } = require('./worker');

const USAGE = 'usage: node cli.js demo | add <payload-json> --file <path> [--priority N] [--delay MS] [--max-attempts N] | stats --file <path>\n';

async function demo(stdout) {
  const q = new Queue();
  for (const n of [1, 2, 3]) q.push({ n });
  const w = new Worker({ queue: q, handler: async (p) => stdout.write(`job ${p.n}\n`) });
  await w.drain();
}

function parse(argv) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      flags[argv[i].slice(2)] = argv[++i];
    } else {
      pos.push(argv[i]);
    }
  }
  return { flags, pos };
}

function main(argv, { now = Date.now, stdout = process.stdout, stderr = process.stderr } = {}) {
  const { flags, pos } = parse(argv);
  const cmd = pos[0];
  if (cmd === 'demo') {
    demo(stdout);
    return 0;
  }
  if (cmd !== 'add' && cmd !== 'stats') {
    stderr.write(USAGE);
    return 2;
  }
  if (!flags.file) {
    stderr.write('error: --file is required\n');
    return 2;
  }
  const q = Queue.load(flags.file, { now });
  if (cmd === 'stats') {
    const s = q.stats();
    const total = s.pending + s.delayed + s.active + s.done + s.dead;
    stdout.write(`pending: ${s.pending}\ndelayed: ${s.delayed}\nactive: ${s.active}\ndone: ${s.done}\ndead: ${s.dead}\ntotal: ${total}\n`);
    return 0;
  }
  let payload;
  try {
    if (pos.length !== 2) throw new Error('add needs exactly one payload');
    payload = JSON.parse(pos[1]);
    const opts = {};
    if (flags.priority !== undefined) opts.priority = Number(flags.priority);
    if (flags.delay !== undefined) opts.delayMs = Number(flags.delay);
    if (flags['max-attempts'] !== undefined) opts.maxAttempts = Number(flags['max-attempts']);
    stdout.write(`added ${q.push(payload, opts)}\n`);
  } catch (e) {
    stderr.write(`error: ${e.message}\n`);
    return 2;
  }
  return 0;
}

module.exports = { main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
