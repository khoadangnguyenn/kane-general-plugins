import json
import os

from .models import DEFAULT_CATEGORY, Entry

SCHEMA_VERSION = 2


def migrate(data):
    v = data.get("version")
    if v == 1:
        entries = [dict(e, category=e.get("category") or DEFAULT_CATEGORY) for e in data["entries"]]
        return {"version": 2, "entries": entries}
    if v == 2:
        return data
    raise ValueError("unsupported schema version: %r" % (v,))


def read_raw(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, entries):
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"version": SCHEMA_VERSION, "entries": [e.to_dict() for e in entries]}, f, indent=2)


def load(path):
    if not os.path.exists(path):
        return []
    data = migrate(read_raw(path))
    return [Entry.from_dict(d) for d in data["entries"]]
