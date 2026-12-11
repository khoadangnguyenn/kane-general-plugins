import json
import os

from .models import Entry

SCHEMA_VERSION = 1


def save(path, entries):
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"version": SCHEMA_VERSION, "entries": [e.to_dict() for e in entries]}, f, indent=2)


def load(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if data.get("version") != SCHEMA_VERSION:
        raise ValueError("unsupported schema version: %r" % (data.get("version"),))
    return [Entry.from_dict(d) for d in data["entries"]]
