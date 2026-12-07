# Shared Go worker library

This module implements configuration, pgx transactions and error classification, JetStream events,
the PostgreSQL outbox relay, private MinIO operations, structured logging, and private probes/metrics.
The sibling `.md` files remain the contracts. No application HTTP handlers live here.

Use Go 1.24 or newer. Copy `.env.example` into an ignored local file and load it into the process
environment. Config.Load does not read dotenv files. Supply a restricted worker database role;
the library does not create runtime roles, grant privileges, or fall back to a database owner.

From `services/pkg`, run these jobs sequentially:

```sh
go build ./... && go vet ./... && go test ./...
go test -race -coverprofile=/tmp/nustverse-pkg-coverage.out ./...
go tool cover -func=/tmp/nustverse-pkg-coverage.out
```

Unit tests use synthetic fixtures and loopback servers. Two integration tests are disabled unless
`LOCAL_INTEGRATION=true`. For those tests only, start disposable local PostgreSQL 17 and NATS 2.10
with JetStream, publishing ports on 127.0.0.1. Set `PKG_TEST_DATABASE_URL` to a disposable database
named `pkg_test` and `PKG_TEST_NATS_URL` to the local broker. The database fixture needs permission
to create its outbox table and two temporary restricted test roles. It extracts table/index DDL
from migration 006 and cleans up afterward. Never point it at the development or hosted database.
Both test endpoints must use literal loopback IPs. Tests do not read DATABASE_URL or NATS_URL.

```sh
LOCAL_INTEGRATION=true \
PKG_TEST_DATABASE_URL='postgres://postgres@127.0.0.1:<test-port>/pkg_test?sslmode=disable' \
PKG_TEST_NATS_URL='nats://127.0.0.1:<test-port>' \
go test -race -coverprofile=/tmp/nustverse-pkg-coverage.out ./...
```

Integration verifies disjoint relay claims, partial-publish commit, read-only/denied writes,
broker MsgID deduplication and durable redelivery. S3 tests use a local HTTP fixture; they verify
promotion, retries, copy/delete failure preservation, missing/denied objects and safe errors.
Full application migrations, hash/report/job concurrency and actual MinIO permissions remain
worker/API integration checks. No real student records or remote services are used.

The workspace lists pkg, file-check-worker and notification-worker. See ../README.md for worker gates.
Standalone Docker builds use GOWORK=off. Keep builds/tests sequential on this laptop.
