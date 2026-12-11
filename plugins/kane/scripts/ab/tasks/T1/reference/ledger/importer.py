import csv

from . import storage
from .cli_util import parse_amount, valid_date
from .models import DEFAULT_CATEGORY, Entry

REQUIRED = ("date", "amount", "description")


def import_csv(path, csv_path, stdout, stderr):
    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.reader(f)
        header = next(reader, None) or []
        names = [h.strip().lower() for h in header]
        for col in REQUIRED:
            if col not in names:
                print("error: missing column %s" % col, file=stderr)
                return 2
        idx = {n: i for i, n in enumerate(names)}
        good, errors = [], 0
        for row in reader:
            if not row:
                continue
            n = reader.line_num
            row = [c.strip() for c in row]
            err = None
            if len(row) != len(names):
                err = "expected %d fields, got %d" % (len(names), len(row))
            else:
                date, amount, desc = row[idx["date"]], row[idx["amount"]], row[idx["description"]]
                if not valid_date(date):
                    err = "invalid date %r" % date
                else:
                    try:
                        cents = parse_amount(amount)
                    except ValueError:
                        err = "invalid amount %r" % amount
                if err is None and not desc:
                    err = "empty description"
            if err:
                errors += 1
                print("line %d: %s" % (n, err), file=stderr)
                continue
            cat = row[idx["category"]] if "category" in idx else ""
            good.append(Entry(date, cents, desc, cat or DEFAULT_CATEGORY))
    if good:
        storage.save(path, storage.load(path) + good)
    print("imported %d rows, %d errors" % (len(good), errors), file=stdout)
    return 1 if errors else 0
