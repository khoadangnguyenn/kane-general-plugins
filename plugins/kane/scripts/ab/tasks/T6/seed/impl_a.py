def normalize_tags(tags):
    return list({t.lower() for t in tags if t})
