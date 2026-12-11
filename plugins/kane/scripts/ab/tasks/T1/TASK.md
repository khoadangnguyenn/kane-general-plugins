The package `ledger/` keeps a list of money entries in a JSON file and has a tiny CLI (`add`, `list`). Extend it with three features. Everything below is the contract; stdlib only.

Python API (must exist exactly like this)
- `ledger.models.Entry(date, amount_cents, description, category="uncategorised")`: dataclass, `date` is `YYYY-MM-DD`, `amount_cents` is an int (negative = money out). `to_dict()` / `from_dict(d)` round-trip; `from_dict` without `category` gives `"uncategorised"`.
- `ledger.storage.save(path, entries)`, `ledger.storage.load(path)` (missing file -> `[]`), `ledger.storage.migrate(data)`.
- `ledger.cli.main(argv, stdout=None, stderr=None) -> int` (exit code; `None` means `sys.stdout` / `sys.stderr`). All CLI output goes to those two streams.

1. Schema v2 and migration
- `SCHEMA_VERSION = 2`; `save` writes `{"version": 2, "entries": [...]}` and every entry dict has `category`.
- `migrate(data)` is pure: a v1 dict (`version` 1, entries without `category`) returns a v2 dict with `category: "uncategorised"` added to each entry; a v2 dict is returned unchanged; any other version raises `ValueError`. The input dict is not mutated.
- `load` accepts v1 and v2 files (v1 is migrated in memory); other versions raise `ValueError`.
- CLI `migrate <file>`: rewrites the file as v2 and prints `migrated <file> v1 -> v2`; if it is already v2 prints `already v2` and does not rewrite; missing file -> stderr `error: no such file`, exit 2. Exit 0 otherwise.

2. CSV import
- CLI `import <file> <csv>` appends rows to the ledger file (created if missing; an existing v1 file is saved back as v2).
- The CSV needs a header with columns `date`, `amount`, `description` and optionally `category`, in any order; header names are stripped and case-insensitive. A missing required column: stderr `error: missing column <name>` (first missing in the order date, amount, description), exit 2, nothing written. An empty CSV counts as missing `date`.
- Fields are stripped. Blank lines are skipped. Line numbers are the physical file line, the header being line 1.
- A row is invalid, and skipped, if (first matching check wins, in this order): wrong number of fields -> `line N: expected K fields, got M` (K = header field count); date not a real calendar date in exactly `YYYY-MM-DD` form -> `line N: invalid date '<value>'`; amount not matching `-?\d+(\.\d{1,2})?` -> `line N: invalid amount '<value>'`; empty description -> `line N: empty description`. Each error is one line on stderr, in file order. Valid rows are still imported.
- stdout gets `imported <n> rows, <m> errors`. Exit 1 if m > 0, else 0. An empty or missing category cell means `uncategorised`. If no row is valid, the ledger file is neither created nor changed.

3. Report
- CLI `report <file>` prints monthly totals by category. For each month ascending (`YYYY-MM` on its own line): one line per category, sorted by the category total descending (signed), ties by category name ascending, then a `total` line. A line is `"  " + name.ljust(14) + amount.rjust(10)`; amounts are formatted as `-?<whole>.<2 digits>` from cents (`-305` is `-3.05`). Empty ledger: prints `no entries`.

Also: `add <file> <date> <amount> <description> [--category NAME]` (the flag may stand anywhere) now prints `added <date> <amount> <category>` (amount formatted as above) and rejects a bad date or amount (same rules as import) with stderr `error: invalid date '<v>'` / `error: invalid amount '<v>'`, exit 2. `list <file>` prints `<date>  <amount>  <category>  <description>` (two spaces) per entry in file order. No arguments or an unknown command: usage on stderr, exit 2.
Keep `python3 -m unittest discover -s tests -q` green and add tests of your own under `tests/`.
