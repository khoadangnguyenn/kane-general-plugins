import re
import sys

from . import storage
from .models import Entry

_AMOUNT = re.compile(r"-?\d+(\.\d{1,2})?")


def parse_amount(s):
    s = s.strip()
    if not _AMOUNT.fullmatch(s):
        raise ValueError("invalid amount %r" % s)
    neg = s.startswith("-")
    whole, _, frac = s.lstrip("-").partition(".")
    cents = int(whole) * 100 + int((frac + "00")[:2])
    return -cents if neg else cents


def format_cents(c):
    q, r = divmod(abs(c), 100)
    return "%s%d.%02d" % ("-" if c < 0 else "", q, r)


def main(argv, stdout=None, stderr=None):
    stdout = stdout or sys.stdout
    stderr = stderr or sys.stderr
    args = list(argv)
    if len(args) == 5 and args[0] == "add":
        _, path, date, amount, description = args
        try:
            cents = parse_amount(amount)
        except ValueError:
            print("error: invalid amount %r" % amount, file=stderr)
            return 2
        entries = storage.load(path)
        entries.append(Entry(date, cents, description))
        storage.save(path, entries)
        print("added %s %s" % (date, format_cents(cents)), file=stdout)
        return 0
    if len(args) == 2 and args[0] == "list":
        for e in storage.load(args[1]):
            print("%s  %s  %s" % (e.date, format_cents(e.amount_cents), e.description), file=stdout)
        return 0
    print("usage: ledger add <file> <date> <amount> <description> | list <file>", file=stderr)
    return 2
