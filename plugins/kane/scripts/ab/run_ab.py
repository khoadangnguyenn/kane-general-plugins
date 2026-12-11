#!/usr/bin/env python3
"""A/B harness for the kane Fable profile (spec: Part 2). Stdlib only.

One invocation = one cell (arm, task, rep, effort, finish). It copies the task seed into a fresh
workspace, runs `claude -p` once, copies hidden/ in, runs score.sh, measures cost and behaviour
from the transcripts, and appends one JSON line to <out>/results.jsonl.
`--dry-run` prints the command and environment and does nothing else.
"""
import argparse
import glob
import json
import math
import os
import shlex
import shutil
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLUGIN_ROOT = HERE.parents[1]  # plugins/kane
MODEL = "claude-fable-5-2"
SETTINGS = '{"enabledPlugins":{"kane@kane-local":false}}'  # disable the installed kane; --plugin-dir supplies the copy under test
ARMS = ("baseline", "fable")
TOOLS = "Bash,Read,Write,Edit,MultiEdit,Glob,Grep,Agent,SendMessage"

# $/MTok: input, output, cache-read. Cache write: 5m = 1.25x input, 1h = 2x input.
PRICES = {
    "fable": (8.0, 40.0, 0.20),
    "opus": (4.0, 20.0, 0.20),
    "sonnet": (2.0, 10.0, 0.10),
    "haiku": (0.10, 0.50, 0.01),  # cache-read assumed
}


def family(model):
    m = (model or "").lower()
    if not m or m.startswith("<"):
        return None  # <synthetic> and empty are not requests
    for key, fams in (("fable", ("fable", "mythos")), ("opus", ("opus",)),
                      ("sonnet", ("sonnet",)), ("haiku", ("haiku",))):
        if any(f in m for f in fams):
            return key
    return "unknown"


def _iter_jsonl(path):
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                try:
                    yield json.loads(line)
                except ValueError:
                    continue
    except OSError:
        return


_USAGE_FIELDS = ("input_tokens", "output_tokens", "cache_read_input_tokens", "ephemeral_5m", "ephemeral_1h")


def _usage(u):
    cc = u.get("cache_creation") or {}
    e5 = int(cc.get("ephemeral_5m_input_tokens") or 0)
    e1 = int(cc.get("ephemeral_1h_input_tokens") or 0)
    total = int(u.get("cache_creation_input_tokens") or 0)
    if e5 + e1 == 0 and total:
        e5 = total  # no breakdown: price as 5m (cheaper bound, stated in PREREG)
    return {"input_tokens": int(u.get("input_tokens") or 0), "output_tokens": int(u.get("output_tokens") or 0),
            "cache_read_input_tokens": int(u.get("cache_read_input_tokens") or 0),
            "ephemeral_5m": e5, "ephemeral_1h": e1}


def read_messages(paths, kind):
    """{message.id: record}; duplicates (streamed or copied history) merge by max per field."""
    out = {}
    for p in paths:
        for d in _iter_jsonl(p):
            if d.get("type") != "assistant":
                continue
            m = d.get("message") or {}
            fam = family(m.get("model"))
            mid = m.get("id") or d.get("requestId") or d.get("uuid")
            if fam is None or not mid or not isinstance(m.get("usage"), dict):
                continue
            u = _usage(m["usage"])
            rec = out.get(mid)
            if rec is None:
                out[mid] = {"family": fam, "kind": kind, "file": str(p), **u}
            else:
                for k in _USAGE_FIELDS:
                    rec[k] = max(rec[k], u[k])
    return out


def background_launches(paths):
    ids = set()
    for p in paths:
        for d in _iter_jsonl(p):
            c = (d.get("message") or {}).get("content")
            if d.get("type") != "assistant" or not isinstance(c, list):
                continue
            for b in c:
                if isinstance(b, dict) and b.get("type") == "tool_use" and (b.get("input") or {}).get("run_in_background") is True:
                    ids.add(b.get("id") or "%s:%d" % (p, len(ids)))
    return len(ids)


def message_cost(rec):
    pin, pout, pcr = PRICES.get(rec["family"], (0.0, 0.0, 0.0))
    return (rec["input_tokens"] * pin + rec["output_tokens"] * pout + rec["cache_read_input_tokens"] * pcr
            + rec["ephemeral_5m"] * pin * 1.25 + rec["ephemeral_1h"] * pin * 2.0) / 1e6


def compute_metrics(main_paths, sub_paths):
    """Cost and behaviour from the main transcript plus all sub-agent transcripts."""
    msgs = read_messages(main_paths, "main")
    for k, v in read_messages(sub_paths, "sub").items():
        msgs.setdefault(k, v)  # an id already seen in main (copied history) stays main
    cost = {}
    tokens = {"input": 0, "output": 0, "cache_read": 0, "cache_write": 0}
    by_family = {}
    peak = 0
    for rec in msgs.values():
        c = message_cost(rec)
        cost[rec["family"]] = cost.get(rec["family"], 0.0) + c
        by_family[rec["family"]] = by_family.get(rec["family"], 0) + 1
        tokens["input"] += rec["input_tokens"]
        tokens["output"] += rec["output_tokens"]
        tokens["cache_read"] += rec["cache_read_input_tokens"]
        tokens["cache_write"] += rec["ephemeral_5m"] + rec["ephemeral_1h"]
        if rec["kind"] == "main":
            peak = max(peak, rec["input_tokens"] + rec["cache_read_input_tokens"] + rec["ephemeral_5m"] + rec["ephemeral_1h"])
    spawns = {}
    for p in sub_paths:
        first = next(iter(read_messages([p], "sub").values()), None)
        fam = first["family"] if first else "unknown"
        spawns[fam] = spawns.get(fam, 0) + 1
    return {
        "cost_usd": round(sum(cost.values()), 6),
        "cost_by_family": {k: round(v, 6) for k, v in sorted(cost.items())},
        "tokens": tokens,
        "requests_by_family": by_family,
        "fable_requests": by_family.get("fable", 0),
        "peak_main_context": peak,
        "spawns": spawns,
        "background_launches": background_launches(list(main_paths) + list(sub_paths)),
    }


def find_transcripts(session_id, projects_dir):
    mains = sorted(glob.glob(os.path.join(projects_dir, "*", session_id + ".jsonl")))
    subs = sorted(glob.glob(os.path.join(projects_dir, "*", session_id, "subagents", "*.jsonl")))
    return mains, subs


def hook_denies(ws):
    f = Path(ws) / ".ai" / "hook_stats.log"
    events = {}
    try:
        for line in f.read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if len(parts) > 1 and (parts[1].startswith("deny_") or parts[1] == "gate_block"):
                events[parts[1]] = events.get(parts[1], 0) + 1
    except OSError:
        pass
    return sum(events.values()), events


def fable_reads(ws):
    """(count, bytes) of `fable_read` events: TSV time, 'fable_read', tool, bytes-or-'-'."""
    count, total = 0, 0
    try:
        for line in (Path(ws) / ".ai" / "hook_stats.log").read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if len(parts) > 1 and parts[1] == "fable_read":
                count += 1
                if len(parts) > 3 and parts[3].strip().isdigit():
                    total += int(parts[3])
    except OSError:
        pass
    return count, total


def brief_seen(main_paths, marker="Read code yourself"):
    """True if the main transcript contains the Fable brief marker (SessionStart injection reached the model)."""
    for p in main_paths:
        try:
            if marker in Path(p).read_text(encoding="utf-8", errors="replace"):
                return True
        except OSError:
            continue
    return False


def double_hooks(ws):
    """True if hook_stats.log has two identical lines (same second, event, args): a hook ran twice."""
    try:
        lines = [l for l in (Path(ws) / ".ai" / "hook_stats.log").read_text(encoding="utf-8").splitlines() if l.strip()]
    except OSError:
        return False
    return len(lines) != len(set(lines))


def build_env(arm, base=None):
    env = dict(os.environ if base is None else base)
    env["CLAUDE_CODE_DISABLE_BACKGROUND_TASKS"] = "1"  # foreground-only sub-agents, both arms
    env["KANE_MODEL_HINT"] = MODEL  # model is unknown at SessionStart under -p; low-priority hint for the hooks
    env.pop("KANE_MAIN_MODEL", None)
    if arm == "baseline":
        env["KANE_FABLE_PROFILE"] = "off"
    else:
        env.pop("KANE_FABLE_PROFILE", None)
    return env


def env_flags(arm):
    return {"CLAUDE_CODE_DISABLE_BACKGROUND_TASKS": "1", "KANE_MODEL_HINT": MODEL, "KANE_FABLE_PROFILE": "off" if arm == "baseline" else "(unset)"}


def build_command(a, session_id, finish_text=None, claude_bin="claude"):
    cmd = [claude_bin, "-p", "--model", MODEL, "--effort", a.effort, "--output-format", "json",
           "--permission-mode", a.permission_mode, "--allowedTools", TOOLS,
           "--max-budget-usd", str(a.budget_usd), "--session-id", session_id, "--settings", SETTINGS]
    if a.plugin_dir:
        cmd += ["--plugin-dir", a.plugin_dir]
    if finish_text:
        cmd += ["--append-system-prompt", finish_text]
    return cmd  # the prompt (TASK.md) goes to stdin


def run_id(a):
    return "%s-%s-r%s-%s%s" % (a.arm, a.task, a.rep, a.effort, "-fin" if a.finish else "")


def run_score(task_dir, ws):
    hidden = Path(task_dir) / "hidden"
    dst = Path(ws) / "_hidden"
    if hidden.is_dir():
        shutil.copytree(hidden, dst, dirs_exist_ok=True)
    r = subprocess.run(["bash", str(Path(task_dir) / "score.sh")], cwd=ws, capture_output=True, text=True, timeout=120)
    return r.returncode, (r.stdout + r.stderr)[-500:]


def already_done(results, rid):
    try:
        with open(results, encoding="utf-8") as f:
            return any(json.loads(l).get("run_id") == rid for l in f if l.strip())
    except OSError:
        return False


def parse_args(argv):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--arm", required=True, choices=ARMS)
    p.add_argument("--task", required=True, help="T1..T6")
    p.add_argument("--rep", type=int, required=True)
    p.add_argument("--effort", default="high", choices=("low", "medium", "high", "xhigh", "max"))
    p.add_argument("--finish", action="store_true", help="append finish_text.md via --append-system-prompt")
    p.add_argument("--out", required=True, help="output dir: results.jsonl and ws/<run_id>/")
    p.add_argument("--budget-usd", type=float, default=8.0)
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--permission-mode", default="dontAsk")
    p.add_argument("--plugin-dir", default=str(PLUGIN_ROOT), help="plugin under test ('' to omit)")
    p.add_argument("--claude-bin", default="claude")
    p.add_argument("--projects-dir", default=os.path.expanduser("~/.claude/projects"))
    p.add_argument("--timeout", type=int, default=1800)
    p.add_argument("--tasks-dir", default=str(HERE / "tasks"))
    return p.parse_args(argv)


def main(argv=None):
    a = parse_args(argv)
    task_dir = Path(a.tasks_dir) / a.task
    if not (task_dir / "TASK.md").is_file():
        sys.exit("unknown task %r (no %s/TASK.md)" % (a.task, task_dir))
    rid = run_id(a)
    out = Path(a.out)
    ws = out / "ws" / rid
    session_id = str(uuid.uuid4())
    finish_text = (HERE / "finish_text.md").read_text(encoding="utf-8").strip() if a.finish else None
    cmd = build_command(a, session_id, finish_text, a.claude_bin)
    if a.dry_run:
        print("# DRY RUN: nothing executed, no workspace created")
        print("# run_id: " + rid)
        print("# env: " + " ".join("%s=%s" % kv for kv in env_flags(a.arm).items()))
        print("cd %s && %s < %s" % (shlex.quote(str(ws)), " ".join(shlex.quote(c) for c in cmd), shlex.quote(str(task_dir / "TASK.md"))))
        return 0
    if already_done(out / "results.jsonl", rid):
        print("skip (already in results.jsonl): " + rid)
        return 0
    if ws.exists():
        sys.exit("workspace exists: %s" % ws)
    out.mkdir(parents=True, exist_ok=True)
    shutil.copytree(task_dir / "seed", ws)
    prompt = (task_dir / "TASK.md").read_text(encoding="utf-8")
    t0 = time.monotonic()
    timed_out = False
    try:
        r = subprocess.run(cmd, cwd=ws, env=build_env(a.arm), input=prompt, capture_output=True, text=True, timeout=a.timeout)
        raw, rc = r.stdout, r.returncode
    except subprocess.TimeoutExpired as e:
        raw, rc, timed_out = (e.stdout or ""), -1, True
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8", "replace")
    wall = round(time.monotonic() - t0, 1)
    try:
        rep = json.loads(raw)
    except ValueError:
        rep = {}
    sid = rep.get("session_id") or session_id
    mains, subs = find_transcripts(sid, a.projects_dir)
    metrics = compute_metrics(mains, subs)
    score_rc, score_tail = run_score(task_dir, ws)
    denies, deny_events = hook_denies(ws)
    read_count, read_bytes = fable_reads(ws)
    row = {
        "run_id": rid, "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "arm": a.arm, "task": a.task, "rep": a.rep, "effort": a.effort, "finish": a.finish, "model": MODEL,
        "env": env_flags(a.arm), "command": " ".join(shlex.quote(c) for c in cmd),
        "session_id": sid, "claude_rc": rc, "timed_out": timed_out, "is_error": bool(rep.get("is_error")),
        "reported_cost_usd": rep.get("total_cost_usd"), "num_turns": rep.get("num_turns"),
        "success": score_rc == 0, "score_rc": score_rc, "score_tail": score_tail,
        "hook_denies": denies, "hook_deny_events": deny_events,
        "double_hooks": double_hooks(ws), "fable_brief_seen": brief_seen(mains), "settings": SETTINGS, "fable_read_count": read_count, "fable_read_bytes": read_bytes, "wall_s": wall,
        "transcripts": {"main": len(mains), "sub": len(subs)}, **metrics,
    }
    with open(out / "results.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print("%s success=%s cost=$%.4f fable_requests=%d" % (rid, row["success"], row["cost_usd"], row["fable_requests"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
