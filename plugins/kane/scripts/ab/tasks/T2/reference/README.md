# jobq
Job queue with priority, delayed jobs, retry with exponential backoff and a crash-safe JSON file.
`node cli.js demo`; `node cli.js add '{"a":1}' --file q.json [--priority N] [--delay MS] [--max-attempts N]`; `node cli.js stats --file q.json`.
