from datetime import timedelta


def days_between_inclusive(start, end):
    delta = (end - start).days
    return [start + timedelta(days=i) for i in range(delta + 1)]
