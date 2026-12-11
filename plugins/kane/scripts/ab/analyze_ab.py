#!/usr/bin/env python3
"""Analysis for results.jsonl of run_ab.py. Prints per-arm tables and ADOPT / REJECT / INCONCLUSIVE (PREREG.md)."""
import argparse
import json
import random
import statistics
import sys

SEED = 20261210
RESAMPLES = 10000


def load(path):
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def select(rows, arm, effort=None, finish=None):
    return [r for r in rows if r["arm"] == arm and (effort is None or r.get("effort") == effort)
            and (finish is None or bool(r.get("finish")) == finish)]


def successes_by_task(rows):
    out = {}
    for r in rows:
        out.setdefault(r["task"], [0, 0])
        out[r["task"]][1] += 1
        out[r["task"]][0] += 1 if r.get("success") else 0
    return out


def median_cost_success(rows):
    c = [r["cost_usd"] for r in rows if r.get("success")]
    return statistics.median(c) if c else None


def paired_diffs(base, test):
    """fable minus baseline cost over (task, rep) pairs where both runs succeeded."""
    b = {(r["task"], r["rep"]): r["cost_usd"] for r in base if r.get("success")}
    t = {(r["task"], r["rep"]): r["cost_usd"] for r in test if r.get("success")}
    return [t[k] - b[k] for k in sorted(b.keys() & t.keys())]


def bootstrap_ci(diffs, resamples=RESAMPLES, seed=SEED, level=0.95):
    if not diffs:
        return None
    rng = random.Random(seed)
    n = len(diffs)
    means = sorted(sum(diffs[rng.randrange(n)] for _ in range(n)) / n for _ in range(resamples))
    lo = means[int((1 - level) / 2 * resamples)]
    hi = means[min(resamples - 1, int((1 + level) / 2 * resamples) - 1)]
    return lo, hi


def decide(base_succ, test_succ, med_base, med_test, ci, min_reduction=0.15, max_loss=1):
    """base_succ/test_succ: {task: (successes, runs)}. Returns (verdict, reasons)."""
    reasons = []
    losses = {t: base_succ[t][0] - test_succ.get(t, (0, 0))[0] for t in base_succ}
    bad = {t: v for t, v in losses.items() if v > max_loss}
    if bad:
        return "REJECT", ["task lost more than %d success: %s" % (max_loss, ", ".join("%s (-%d)" % kv for kv in sorted(bad.items())))]
    if med_base is None or med_test is None or ci is None:
        return "INCONCLUSIVE", ["no successful pairs to compare cost"]
    reduction = (med_base - med_test) / med_base if med_base > 0 else 0.0
    ok_red = reduction >= min_reduction
    ok_ci = ci[1] < 0
    reasons.append("median cost reduction %.1f %% (need >= %.0f %%): %s" % (100 * reduction, 100 * min_reduction, "yes" if ok_red else "no"))
    reasons.append("paired diff CI [%.4f, %.4f] entirely below 0: %s" % (ci[0], ci[1], "yes" if ok_ci else "no"))
    return ("ADOPT" if ok_red and ok_ci else "INCONCLUSIVE"), reasons


def _mean(rows, key):
    v = [r.get(key) or 0 for r in rows]
    return sum(v) / len(v) if v else 0.0


def secondary_table(arm_rows):
    cols = [("cost_usd", "cost$"), ("fable_requests", "fable_req"), ("peak_main_context", "peak_ctx"),
            ("hook_denies", "denies"), ("fable_read_count", "reads"), ("fable_read_bytes", "read_B"), ("background_launches", "bg"), ("wall_s", "wall_s")]
    lines = ["%-10s %4s " % ("arm", "runs") + " ".join("%10s" % c[1] for c in cols) + "   spawns"]
    for arm, rows in arm_rows.items():
        sp = {}
        for r in rows:
            for k, v in (r.get("spawns") or {}).items():
                sp[k] = sp.get(k, 0) + v
        lines.append("%-10s %4d " % (arm, len(rows)) + " ".join("%10.2f" % _mean(rows, c[0]) for c in cols) + "   " + json.dumps(sp, sort_keys=True))
    return "\n".join(lines)


def cell_table(rows):
    cells = {}
    for r in rows:
        cells.setdefault((r["arm"], r.get("effort"), bool(r.get("finish"))), []).append(r)
    lines = ["%-9s %-7s %-6s %5s %9s %12s" % ("arm", "effort", "finish", "runs", "success", "median$/succ")]
    for (arm, eff, fin), rs in sorted(cells.items(), key=lambda kv: (kv[0][0], str(kv[0][1]), kv[0][2])):
        med = median_cost_success(rs)
        lines.append("%-9s %-7s %-6s %5d %8d%% %12s" % (arm, eff, fin, len(rs), round(100 * sum(1 for r in rs if r.get("success")) / len(rs)),
                                                        "-" if med is None else "%.4f" % med))
    return "\n".join(lines)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("results", help="results.jsonl")
    p.add_argument("--base-arm", default="baseline")
    p.add_argument("--test-arm", default="fable")
    p.add_argument("--effort", default="high", help="compare only this effort (default high = stage 1)")
    p.add_argument("--finish", action="store_true", help="compare cells run with the finish text (default: without)")
    p.add_argument("--min-reduction", type=float, default=0.15)
    p.add_argument("--max-loss", type=int, default=1)
    a = p.parse_args(argv)
    rows = load(a.results)
    base = select(rows, a.base_arm, a.effort, a.finish)
    test = select(rows, a.test_arm, a.effort, a.finish)
    bs, ts = successes_by_task(base), successes_by_task(test)
    print("== success per task (successes/runs) ==")
    for t in sorted(set(bs) | set(ts)):
        print("%-4s %s %d/%d   %s %d/%d" % (t, a.base_arm, *bs.get(t, (0, 0)), a.test_arm, *ts.get(t, (0, 0))))
    mb, mt = median_cost_success(base), median_cost_success(test)
    diffs = paired_diffs(base, test)
    ci = bootstrap_ci(diffs)
    print("\n== cost per successful run (median, USD) ==")
    print("%s %s   %s %s   pairs=%d" % (a.base_arm, "-" if mb is None else "%.4f" % mb, a.test_arm, "-" if mt is None else "%.4f" % mt, len(diffs)))
    if ci:
        print("paired mean diff %.4f  95%% CI [%.4f, %.4f]  (%d resamples, seed %d)" % (sum(diffs) / len(diffs), ci[0], ci[1], RESAMPLES, SEED))
    print("\n== secondary metrics (mean per run) ==")
    print(secondary_table({a.base_arm: base, a.test_arm: test}))
    print("\n== all cells (descriptive, stage 2) ==")
    print(cell_table(rows))
    verdict, reasons = decide(bs, ts, mb, mt, ci, a.min_reduction, a.max_loss)
    print("\n== decision (PREREG.md) ==")
    for r in reasons:
        print("- " + r)
    print(verdict)
    return 0


if __name__ == "__main__":
    sys.exit(main())
