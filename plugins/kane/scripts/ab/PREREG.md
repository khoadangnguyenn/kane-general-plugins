# Pre-registration: Fable profile for the kane plugin (2026-12-10)

Written before any run. Nothing in this file changes after the first run of the pilot; a change after that is a new dated section, not an edit.

## Research question
Under `claude-fable-5-2`, does the Fable profile of the kane hooks (delegate all execution to the cheapest capable agent, short reports) cut the cost per successful task by at least 15 % compared with the current kane hooks, without losing correctness?

## Arms
- `baseline`: current kane hooks under Fable, profile disabled with `KANE_FABLE_PROFILE=off`.
- `fable`: same plugin, same model, profile on (variable unset).
- Both arms: `--model claude-fable-5-2`, the same `--effort` within a comparison, the same seed, the same prompt, `--permission-mode dontAsk` with the same tool list, `--max-budget-usd` the same, `--settings '{"enabledPlugins":{"kane@kane-local":false}}'` (the installed kane is off, only the `--plugin-dir` copy runs; each run records `double_hooks`, true if `.ai/hook_stats.log` has two identical lines), and `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` (foreground-only sub-agents; recorded in every results line together with the count of background launches seen in the transcripts, expected 0).
- Pilot 2026-12-10 r1 (fable arm) ran without the Fable brief (bug); excluded from analysis, re-run as r2. Both arms now set `KANE_MODEL_HINT=claude-fable-5-2` (model is unknown at SessionStart under `-p`; no effect on baseline, which keeps `KANE_FABLE_PROFILE=off`), and each run records `fable_brief_seen` (main transcript contains "Read code yourself").
- Stage 1 effort: `high` (assumption of the builder, to be confirmed before the first real run).
- Stage 2 (only for the `fable` arm, after stage 1): `--effort high` versus `medium`, each with and without the text in `finish_text.md` appended through `--append-system-prompt` (`--finish`). Stage 2 is descriptive: no adoption rule is pre-registered for it.

## Tasks (`tasks/T1..T6`)
T1 multi-file feature (Python package `ledger`: CSV import with per-line errors, `report`, schema migration v1 to v2), T2 multi-file feature (node `jobq`: priority and delayed jobs, retry with exponential backoff, crash-safe persistence, `stats`; fake clock in tests), T3 bugfix (Python), T4 bugfix (node), T5 research from a local `docs/` folder, T6 decision from two implementations and benchmark CSVs. Each task has a prompt (`TASK.md`), a seed workspace that already looks like a kane project (`.ai/STATE.md` with `Chế độ: XÂY DỰNG`, one `.ai/phan_ky/seed.md`), hidden scoring tests (copied in after the run) and `score.sh` (exit 0 = success). Tests check that `score.sh` fails on the seed and passes on `reference/`.

## Metrics
Primary: success (score.sh exit 0) and cost per successful run. Cost is computed from the main transcript plus every sub-agent transcript, deduplicated by `message.id` (maximum per field when a message appears more than once), with prices in `run_ab.py` (`PRICES`; $/MTok input/output/cache-read: fable 8/40/0.20, opus 4/20/0.20, sonnet 2/10/0.10, haiku 0.10/0.50/0.01 assumed; cache write 1.25x input for 5 minutes, 2x for 1 hour; a cache-write total without breakdown is priced as 5 minutes). Secondary: number of Fable requests, peak main-session context (input + cache read + cache write of one request), hook denies (`deny_*`, `gate_block` lines of `.ai/hook_stats.log`), sub-agents spawned per model, background launches, Fable direct reads (`fable_read` events in `.ai/hook_stats.log`: count and bytes; descriptive only, no threshold), wall time, `reported_cost_usd` from the CLI JSON as a cross-check.

## Design and N
Pilot: N = 3 repetitions per (arm, task) cell, 6 tasks, 2 arms = 36 runs. The pilot is labelled exploratory; its numbers may justify the larger run but are not a claim. If the rule below ends INCONCLUSIVE, raise N to 10 per cell (same rule, same threshold on losses).

## Decision rule
ADOPT `fable` iff both hold:
(a) no task loses more than 1 of its successes against baseline (baseline successes minus fable successes <= 1, per task), and
(b) the median cost per successful run of `fable` is at least 15 % lower than that of `baseline`, and the 95 % percentile bootstrap confidence interval (10 000 resamples, fixed seed) of the paired cost difference (fable minus baseline, mean over the pairs (task, rep) where both runs succeeded) lies entirely below 0.
Any task that loses more than 1 success (a violated) gives REJECT. Everything else is INCONCLUSIVE.

## Amendments
- 2026-12-10, before stage-1 data: T1/T2 replaced by longer multi-file tasks (pilot showed fixed base context ≈ 80 % of cost on small tasks); fable arm brief tightened (see hooks Rev 6); pilot runs are exploratory and excluded. `--budget-usd` default raised from 5 to 8.
- 2026-12-10, stage-1 restart: 3 runs (T1 both arms, T2 fable) failed on hidden-test requirements missing from TASK.md (task defect, same for both arms); task texts fixed after a spec-vs-hidden-test audit of all six tasks; those runs and the interrupted T2 baseline run are discarded; stage 1 restarts from rep 1.
