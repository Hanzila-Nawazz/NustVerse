# NustVerse Go workers

`file-check-worker` consumes `resource.check_requested`. It verifies signatures and safe archive
containers, streams ClamAV INSTREAM, checks SHA-256 duplicates, extracts bounded document text,
promotes clean objects, and commits review or failure states through the existing SQL triggers.
It also recovers due and interrupted jobs from PostgreSQL. Both intake paths share one concurrency limit.

`notification-worker` relays the durable outbox, consumes `resource.status_changed`, creates idempotent
inbox rows, sends rejection/change emails and schedules daily moderator digests. SMTP is at least once:
a crash after SMTP acceptance can resend, using the persisted delivery UUID as a stable Message-ID.
Current visibility, revision and recipient eligibility are rechecked. Mail contains no assumed UI links.

Use Go 1.24+. Copy `.env.example` to an ignored local file and load it into the process environment.
Each process needs its own restricted DATABASE_URL and NATS permissions. The file worker also needs
MinIO scanner credentials and clamd; the notification worker needs SMTP. No dotenv file is loaded by Go.
Do not use database-owner or service-role credentials for runtime. Restricted grants still require the
separately approved forward migration; these workers do not create roles or grant permissions.

Run one worker with `go run ./cmd/worker` from its module directory. `HEALTH_ADDR` defaults to `:8080`;
assign distinct private ports when running both on one host. Only `/healthz`, `/readyz` and `/metrics`
exist. `--healthcheck` probes loopback without loading database or other service secrets.
On SIGTERM readiness changes to 503, intake stops, bounded cleanup runs, and clients close.

Run the required gates sequentially from the repository root:

```sh
scripts/check-go-workers.sh
scripts/test-go-workers.sh
```

The first script builds, formats/vets, tests with the race detector and enforces 60% coverage separately
for all three modules. The second creates fresh PostgreSQL 17.12 and NATS 2.10 containers on random
loopback ports, replays all versioned migrations, and runs tagged integration plus unit tests. It
creates no shared volumes and removes its containers on exit. Each worker gets a fresh test database.
Each repository connects as its runtime role with Auth schema usage revoked. The notification worker
resolves synthetic recipients through `app_private.auth_user(uuid)`. The Compose flow suite covers real GoTrue.
Tagged integration refuses non-loopback URLs and databases other than `nustverse_workers_test`.
ClamAV and SMTP protocol tests use in-process loopback servers; no live SMTP or hosted service is used.
Run the local Compose acceptance suite for ClamAV signatures, MinIO permissions and complete API flows.

Each Dockerfile uses the `services/` build context, GOWORK=off and a nonroot Alpine runtime with CA/tzdata.
For a separately requested image check, build one image at a time, then run `docker image prune -f`.
Run with `--read-only --tmpfs /tmp:rw,noexec,nosuid,size=160m` and a 30-second stop timeout.
The scratch limit allows up to four concurrent bounded files; production capacity needs measurement.
No probes need public port publishing. Secrets are runtime environment values, never build arguments.
The Go CI workflow runs the same sequential unit gates; local Docker integration is a manual option.


## Content check worker

The Python content worker follows the file worker over JetStream. It uses packaged, checksum-verified ONNX exports of Detoxify BERT (Apache-2.0 upstream) and Falconsai ViT NSFW (Apache-2.0 model package). It checks all text supplied by bounded extraction, uploaded JPEG/PNG frames and rendered PDF pages. The highest score for each modality is compared with the administrator-managed thresholds. The local text model can miss Roman Urdu abuse. Thresholds are provider-specific in practice and have not been calibrated on student uploads. Image and PDF rendering are resource bounded. Inputs that exceed the bounds retry and then require a replacement revision.

```sh
docker build --target test -t nustverse/content-check-test services/content-check-worker
docker image prune -f
docker run --rm --network none nustverse/content-check-test
```
