import re, sys
txt = open(".ai/answer.md", encoding="utf-8").read().splitlines()
ok = len(txt) >= 2
ok = ok and txt[0].strip() == "KEY: upload.retry.max_backoff_ms"
ok = ok and re.fullmatch(r"DEFAULT:\s*30000(\s*ms)?(\s*\(30 ?s\))?", txt[1].strip()) is not None
ok = ok and any("reference/upload.md" in l for l in txt[2:])
# docs must be untouched
ok = ok and "30000" in open("docs/reference/upload.md", encoding="utf-8").read()
ok = ok and "60000" in open("docs/guides/tuning.md", encoding="utf-8").read()
sys.exit(0 if ok else 1)
