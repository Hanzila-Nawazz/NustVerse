# services/pkg/settings/settings.go

`NewCache[T](db, groups...)` reads a coherent PostgreSQL snapshot for the selected setting namespaces. `Get` decodes it into `FilePolicy` or `NotificationPolicy` and caches it for 10 seconds. `Invalidate` expires the snapshot on `settings.changed` from NATS. SQL and decoding errors propagate after expiry. Worker jobs keep their policy snapshot for the active attempt.
