from dataclasses import asdict, dataclass


@dataclass
class Entry:
    date: str
    amount_cents: int
    description: str

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, d):
        return cls(d["date"], int(d["amount_cents"]), d["description"])
