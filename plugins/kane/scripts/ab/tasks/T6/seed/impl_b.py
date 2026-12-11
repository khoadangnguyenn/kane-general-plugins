def normalize_tags(tags):
    seen = {}
    for t in tags:
        k = t.strip().lower()
        if k and k not in seen:
            seen[k] = None
    return list(seen)
