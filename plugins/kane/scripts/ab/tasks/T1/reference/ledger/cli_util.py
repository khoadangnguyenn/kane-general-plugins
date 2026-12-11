import datetime
import re

_AMOUNT = re.compile(r"-?\d+(\.\d{1,2})?")
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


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


def valid_date(s):
    if not _DATE.fullmatch(s):
        return False
    try:
        datetime.date(int(s[:4]), int(s[5:7]), int(s[8:]))
    except ValueError:
        return False
    return True
