# Blueprint consistency review

Reviewed on 28 November 2026. This is a design review, not implementation completion.
The exhaustive active target list is [CHECKLIST.md](CHECKLIST.md).

- [x] Preserve file-check-worker and notification-worker, each with one Go module.
- [x] Merge scan, lease, retry, delivery, SMTP and digest detail into those workers.
- [x] Remove the duplicate worker directories and normalize all Markdown references.
- [x] Align six module paths, Go 1.24 and cmd/server versus cmd/worker entrypoints.
- [x] Align ports, env keys, gateway route ownership and offline config rendering.
- [x] Match event_outbox topics, NATS subject prefix, consumers and scaler names.
- [x] Audit table/column/helper references against all 12 immutable migrations.
- [x] Resolve competing shared config, response and repository type declarations.
- [x] Retain misplaced blueprint mirrors as links to sibling-path source contracts.
- [x] Resolve duplicate frontend routes and add missing callback/health route contracts.

Verification evidence and unresolved team release gates are recorded in
[CONSISTENCY.md](CONSISTENCY.md) and [DATABASE_PROGRESS.md](../DATABASE_PROGRESS.md).
