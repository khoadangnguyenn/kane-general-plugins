import os
import sys

from . import storage
from .cli_util import format_cents, parse_amount, valid_date
from .importer import import_csv
from .models import DEFAULT_CATEGORY, Entry
from .report import report

USAGE = "usage: ledger add <file> <date> <amount> <description> [--category NAME] | list <file> | import <file> <csv> | report <file> | migrate <file>"


def _migrate(path, stdout, stderr):
    if not os.path.exists(path):
        print("error: no such file", file=stderr)
        return 2
    raw = storage.read_raw(path)
    if raw.get("version") == 2:
        print("already v2", file=stdout)
        return 0
    storage.save(path, storage.load(path))
    print("migrated %s v1 -> v2" % path, file=stdout)
    return 0


def main(argv, stdout=None, stderr=None):
    stdout = stdout or sys.stdout
    stderr = stderr or sys.stderr
    args = list(argv)
    category = DEFAULT_CATEGORY
    if "--category" in args:
        i = args.index("--category")
        if i + 1 >= len(args):
            print(USAGE, file=stderr)
            return 2
        category = args[i + 1]
        del args[i:i + 2]
    cmd, rest = (args[0], args[1:]) if args else (None, [])
    if cmd == "add" and len(rest) == 4:
        path, date, amount, description = rest
        if not valid_date(date):
            print("error: invalid date %r" % date, file=stderr)
            return 2
        try:
            cents = parse_amount(amount)
        except ValueError:
            print("error: invalid amount %r" % amount, file=stderr)
            return 2
        entries = storage.load(path)
        entries.append(Entry(date, cents, description, category))
        storage.save(path, entries)
        print("added %s %s %s" % (date, format_cents(cents), category), file=stdout)
        return 0
    if cmd == "list" and len(rest) == 1:
        for e in storage.load(rest[0]):
            print("%s  %s  %s  %s" % (e.date, format_cents(e.amount_cents), e.category, e.description), file=stdout)
        return 0
    if cmd == "import" and len(rest) == 2:
        return import_csv(rest[0], rest[1], stdout, stderr)
    if cmd == "report" and len(rest) == 1:
        return report(rest[0], stdout)
    if cmd == "migrate" and len(rest) == 1:
        return _migrate(rest[0], stdout, stderr)
    print(USAGE, file=stderr)
    return 2
