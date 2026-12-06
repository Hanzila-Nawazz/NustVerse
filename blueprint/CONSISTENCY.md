# Final architecture reconciliation

Owner decision: 28 November 2026. This is a Markdown-only re-plan, not application implementation.
The earlier NestJS-versus-Go architecture gate is CLOSED by the owner's explicit final decision.

## Ownership
Client -> Kong JWT/rate limits -> Next.js API in frontend/src/app/api/v1 -> Supabase PostgreSQL/Auth.
Next owns all HTTP contracts in ENDPOINTS.md and modular domain logic, validation, pg transactions,
JWT/RBAC, Redis limits, MinIO presigning and OpenAPI/Swagger. frontend/ contains no UI. Next15 API-only
App Router needs no page/layout. middleware stays Edge-safe; route handlers explicitly use Node runtime.
Go workspace has pkg, file-check-worker and notification-worker only. No public Go handlers/upstreams.
Scanner handles file checks, bounded extraction and title similarity. Notification worker handles inbox,
SMTP, digests and durable outbox relay. Probe/metrics endpoints remain private on 8080.
SQL triggers maintain resource_search_documents synchronously, including hidden-resource removal;
there is no redundant index/scoring service. Original submitted documents remain unchanged.

## Contract inventory and changes
110 HTTP method/path contracts, 102 Next route files; all application routes under /api/v1.
Endpoint count includes auth/session/domain hook, support, catalogue/admin, user published uploads,
resource/draft/upload/interaction, search, moderation preview/history, notifications/follows, health and docs.
No unrelated product features. New session endpoints replace browser Supabase calls; scoped clean previews
and public profile upload listing make existing MOD3/PROF6 flows explicit. Bounded suggestions use items;
all potentially growing lists use pagination, search fixed20. TypeScript DTO exports preserve prior wire
contracts except documented pagination/auth/preview additions. All table/column/helper names follow SQL.
Retired UI blueprint files and reference mirrors were deleted, not left as competing future code targets.
Three HTTP-only Go service trees were deleted after moving their responsibilities to Next domains.
services/pkg retains only worker configuration, DB, NATS/outbox, private MinIO storage, logging and telemetry.

## Persistence and messaging
All 12 migrations through 20261125001200 unchanged: 42 public tables, profile_directory and moderation_queue.
Current table is support_requests, not batch_change_requests. No applied migration was edited or added.
Direct pg queries and existing app_private helpers preserve migration ownership; no ORM introduced.
resource.check_requested entity_id=file_check_jobs.id, payload {revision_id}.
resource.status_changed entity_id=resources.id, payload {from,to,uploader_id,offering_id,revision_id}.
NATS subject prefix default nustverse, stream NUSTVERSE_EVENTS, LimitsPolicy/FileStorage, DiscardNew,
MaxBytes256MiB local, seven-day max age and two-minute MsgID dedup. Consumers file-check-worker and
notification-worker, at least once. Next post-commit publishing is bounded best effort; notification worker
always relays undelivered DB events. Consumers must handle out-of-order status events and DB idempotency.
File scan budget initial attempt plus3 retries, separate NATS MaxDeliver5, job deadline110s with lease3m.
Private clean copies survive transient post-promotion DB failure; only checked authorized files get read URLs.

## Security and infrastructure
Kong has one upstream next-api:3000, preserves /api/v1 paths, validates protected JWTs and shares Redis
limits. Public auth/health/docs have explicit exceptions; private Auth hook and readiness blocked at public
Kong. Next independently verifies JWT issuer/audience and fresh DB role/suspension/scopes for writes.
Local GoTrue uses HS256. Production uses an ES256 allowlist and the project JWKS.
Next refreshes its cached keys on unknown key IDs after a short cooldown. Kong loads
the key set at startup and rolls when the published keys change.
Auth uses provider-signed Standard Webhooks, domain allowlist and 24h verification; no passwords in app tables.
No module/build-time connections; no application secrets in NEXT_PUBLIC, Docker ARGs or Next config.
Compose local-only, service-specific secret allowlists, private worker ports, restricted process DSNs,
MinIO quarantine/clean private, Mailpit capture, scanner concurrency1 and bounded volume/log/cache usage.
One heavy build/test at a time; docker image prune -f after builds, never volume pruning.

## Known implementation and release gaps
- Current migrations grant no runtime backend/worker access. Restricted roles/grants need owner review and
  a forward migration before integration; never use database-owner/service-role bypass as authorization.
- SRCH configurable ranking boosts are not present: migration 007 hardcodes constants. A separately approved
  forward migration is needed for configurable weights; no invented columns/settings endpoint in this phase.
- Signed PUT replay: complete only after its <=10m URL expires, validate HEAD size and trusted LastModified
  inside the session window, record that upload timestamp. Return409 upload_not_finalized while active.
  This is a deliberate upload-finalization latency tradeoff that avoids an unapproved version-ID migration.
  Prove immutability/replay/clock-boundary behavior with local MinIO before integration. URL expiry governs
  write time, completion API call can arrive later. Do not silently reject every late completion as expired.
- Local Auth hook/private reachability/password/expiry policy, gateway signing-key rotation, restricted grants,
  extracted-text limits, SMTP ambiguity and per-worker coverage need executable validation. No hosted test
  or dependency integration claim follows from this document. SMTP stable Message-ID reduces duplicates
  but does not make provider acceptance exactly once.
- Representative200-user/search20k/p95<=1.5s, backups/restore and cloud hosting remain release checks.

## Verification for this phase
Static local checks verify endpoint/route/domain/DTO parity, no UI or public Go handler targets,
three-module workspace, exact migration table/helper references, Markdown-only changes and byte-for-byte
unchanged migrations. Package metadata and selected peer constraints checked through npm registry only;
no dependencies installed, Docker job or remote runtime/database connection.
Build/vet/test and npm build are NOT RUN because executable Go modules/Next package/source do not exist.
The documented implementation gates remain mandatory, including lint/tests and >=60% API and each worker
coverage. Checked targets in CHECKLIST mean blueprint present, never runtime completion.

Final local evidence: 2,802 static assertions passed; 110 Next method contracts, 102 route files,
203 sibling targets in CHECKLIST, all 66 functional requirement IDs mapped, and all 61 explicit old
Go router-table operations retained (administrative inline routes reviewed separately). Markdown links
resolve, migrations match Git byte-for-byte, and git diff --check passes. These are static checks only.
