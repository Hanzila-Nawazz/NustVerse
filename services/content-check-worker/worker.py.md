# Durable content check worker

`Config.load()` reads DATABASE_URL, DB_REQUIRE_TLS, NATS_URL, NATS_STREAM_NAME, NATS_SUBJECT_PREFIX, STORAGE_ENDPOINT, STORAGE_ACCESS_KEY, STORAGE_SECRET_KEY, STORAGE_CLEAN_BUCKET, STORAGE_REGION, STORAGE_USE_SSL and CONTENT_CHECK_PROVIDER. Azure additionally reads AZURE_CONTENT_SAFETY_ENDPOINT and AZURE_CONTENT_SAFETY_KEY. Default provider is local.

`event_ids` validates the shared envelope. Use the `content-check-worker` durable consumer for `resource.content_check_requested`. Ack after the database has handled the claim or its outcome; terminate malformed envelopes and delay dependency errors. Poll due database jobs as recovery for delayed retries, expired leases and unavailable delivery. Attempt numbers fence stale workers.

`process` claims through app_private functions, screens clean bytes, persists a result or schedules a retry. Use only the dedicated read-only clean storage identity. The private listener serves /healthz, /readyz and /metrics on port 8080. Probes never include job data or credentials. Test malformed delivery, retry/ack semantics, restricted queries, storage and private metrics.
