# Tuning
On slow links we raised the upload backoff bound to 60000 ms in our example config:
```yaml
upload:
  retry:
    max_backoff_ms: 60000   # example value, not the default
```
Raise `upload.concurrency` only if the link is saturated.
