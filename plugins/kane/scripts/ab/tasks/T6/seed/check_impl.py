import importlib
import sys

CASES = [
    (["Foo", "bar", "foo"], ["foo", "bar"]),
    ([" a ", "A", "b"], ["a", "b"]),
    (["", "  ", "x"], ["x"]),
    ([], []),
]
for name in ("impl_a", "impl_b"):
    f = importlib.import_module(name).normalize_tags
    bad = [c for c in CASES if f(list(c[0])) != c[1]]
    print(name, "FAIL" if bad else "ok", len(bad))
