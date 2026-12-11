from dataclasses import asdict, dataclass

DEFAULT_CATEGORY = "uncategorised"


@dataclass
class Entry:
    date: str
    amount_cents: int
    description: str
    category: str = DEFAULT_CATEGORY

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, d):
        return cls(d["date"], int(d["amount_cents"]), d["description"], d.get("category") or DEFAULT_CATEGORY)
