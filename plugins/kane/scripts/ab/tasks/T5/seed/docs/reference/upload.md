# Upload worker (v2.4)
| key | default | meaning |
|---|---|---|
| `upload.concurrency` | `4` | parallel uploads |
| `upload.retry.max_attempts` | `6` | attempts before the item goes to the dead-letter queue |
| `upload.retry.base_ms` | `250` | first backoff delay |
| `upload.retry.max_backoff_ms` | `30000` (30 s) | upper bound of the exponential backoff between retries |
| `upload.timeout_ms` | `120000` | per-request timeout |

Environment override: `QUILLBUS_UPLOAD_RETRY_MAX_BACKOFF_MS`.
