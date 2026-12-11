import sys
first = open(".ai/decision.md", encoding="utf-8").readline().strip()
ok = first == "CHOICE: impl_b"
# contract: implementations and CSVs untouched (compared to the seed by content markers)
ok = ok and "seen = {}" in open("impl_b.py").read() and "set(" not in open("impl_b.py").read() and "{t.lower()" in open("impl_a.py").read()
for f in ("bench/a.csv", "bench/b.csv"):
    ok = ok and len(open(f).read().splitlines()) == 201
sys.exit(0 if ok else 1)
