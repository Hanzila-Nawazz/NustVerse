# `resource/cmd/main.go`

**Purpose**: Entry point for the resource microservice. Same startup/shutdown pattern as identity-catalogue but additionally initialises the MinIO client and NATS connection.

## Startup sequence
1. Load `internal/config.Config`.
2. Init `zap` logger.
3. `pkg/db.Connect` → pool.
4. `pkg/minio.NewClient` → MinIO client; call `EnsureBuckets`.
5. `pkg/nats.Connect` → NATS conn + JetStream context; call `EnsureStreams`.
6. Build repositories, services, handlers.
7. Mount router.
8. Start HTTP server.
9. Graceful shutdown: drain HTTP, close NATS, close DB pool, MinIO has no connection to close.
