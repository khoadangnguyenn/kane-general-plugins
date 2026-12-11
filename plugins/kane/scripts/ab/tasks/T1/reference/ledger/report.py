from . import storage
from .cli_util import format_cents


def report(path, stdout):
    entries = storage.load(path)
    if not entries:
        print("no entries", file=stdout)
        return 0
    months = {}
    for e in entries:
        cats = months.setdefault(e.date[:7], {})
        cats[e.category] = cats.get(e.category, 0) + e.amount_cents
    for m in sorted(months):
        print(m, file=stdout)
        for name, tot in sorted(months[m].items(), key=lambda kv: (-kv[1], kv[0])):
            print("  " + name.ljust(14) + format_cents(tot).rjust(10), file=stdout)
        print("  " + "total".ljust(14) + format_cents(sum(months[m].values())).rjust(10), file=stdout)
    return 0
