`jobq` is a tiny job queue (`queue.js`, `worker.js`, `cli.js`). Extend it with the features below; node stdlib only, no real sleeps in tests (the clock is injected). The contract here is exact.

Queue (`queue.js`, `class Queue`, exported as `{ Queue }`)
- `new Queue({ now = Date.now, file = null, backoffMs = 1000, maxBackoffMs = 30000 } = {})`. `now()` is the only source of time.
- `push(payload, { priority = 0, delayMs = 0, maxAttempts = 3 } = {})` returns a numeric id (1, 2, 3, ...). `priority` must be an integer, `delayMs` a finite number >= 0, `maxAttempts` an integer >= 1; otherwise `RangeError` and nothing is added. The job becomes ready at `now() + delayMs`.
- `shift()` returns the next READY job (`runAt <= now()`) or `null`. Order: higher `priority` first, ties by id (FIFO). The returned job is a copy `{ id, payload, priority, runAt, attempts, maxAttempts, status: 'active' }` and `attempts` has been incremented by this shift (so it is 1 on the first take). The job is `active` until completed or failed.
- `complete(id)` marks an active job `done`. `fail(id)`: if `attempts >= maxAttempts` the job becomes `dead` and `'dead'` is returned; otherwise it goes back to `pending` with `runAt = now() + min(backoffMs * 2 ** (attempts - 1), maxBackoffMs)` and `'pending'` is returned. `complete`/`fail` on an id that is not active throw `Error`.
- `stats()` returns `{ pending, delayed, active, done, dead }`: `pending` = pending jobs with `runAt <= now()`, `delayed` = pending jobs with `runAt > now()`. `size` (getter) = pending + delayed.
- Persistence: with `file` set, every mutation (push, shift, complete, fail) writes the whole state to disk: `JSON.stringify({ version: 1, nextId, jobs })` into `file + '.tmp'` with `fs.writeFileSync`, then `fs.renameSync(tmp, file)` (call them as `fs.writeFileSync` / `fs.renameSync` on the `fs` module object). If either step throws, the error propagates and the existing `file` stays intact. No `.tmp` file remains after a successful write.
- `Queue.load(file, opts = {})` (static) returns a queue with `file` set and the saved state (ids and `nextId` preserved; the next `push` gets the next id). A missing file gives an empty queue. Jobs saved as `active` (crash while running) come back `pending`, ready now (`runAt = now()`), with `attempts` unchanged.

Worker (`worker.js`, `class Worker`, exported `{ Worker }`)
- `new Worker({ queue, handler })`; `await tick()` takes one job with `queue.shift()` and returns `'idle'` if none. It calls `await handler(job.payload, job)`; on success it completes the job and returns `'done'`; if the handler throws or rejects it calls `queue.fail(job.id)` and returns `'retry'` (job went back to pending) or `'dead'` (attempts exhausted).
- `await drain()` calls `tick()` until it returns `'idle'` and returns how many ticks were not idle.

CLI (`cli.js`)
- `main(argv, { now = Date.now, stdout = process.stdout, stderr = process.stderr } = {})` returns the exit code and writes with `stdout.write` / `stderr.write`; when run as a script it exits with that code. The existing `demo` command keeps working.
- `add <payload-json> --file <path> [--priority N] [--delay MS] [--max-attempts N]` (options `--file`, `--priority`, `--delay`, `--max-attempts` may appear before or after the command name and the payload) loads the queue from the file (a missing file is fine), pushes, and prints `added <id>`. Invalid JSON or an invalid option value: stderr starting with `error:`, exit 2. A missing `--file`: stderr `error: --file is required`, exit 2.
- `stats --file <path>` (options before or after the command name, as for `add`) prints exactly six lines in this order: `pending: N`, `delayed: N`, `active: N`, `done: N`, `dead: N`, `total: N` (total = sum of the five). Exit 0.
- Unknown or missing command: usage on stderr, exit 2.
Keep `node --test` green; add your own tests under `test/` and a short note to `README.md`.
