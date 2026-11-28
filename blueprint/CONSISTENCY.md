# Blueprint consistency decisions

This phase edits Markdown only. It does not approve a new architecture or grants,
implement applications, apply migrations or contact hosted services.

## Canonical layout
- Module prefix: github.com/nustverse/nustverse/services, Go 1.24.
- Modules: pkg, identity-catalogue, resource, moderation-search, file-check-worker,
  notification-worker. The latter two already owned their go.mod.md files.
- Worker code contracts now live under internal/consumer, repository and
  scanner/extractor or mailer/scheduler. Both entrypoints are cmd/worker.
- HTTP entrypoints are cmd/server. Ports are 8081 identity, 8082 resource,
  8083 moderation/search. Workers expose internal probes at HEALTH_ADDR=:8080.
- Duplicate worker trees were removed. Their useful bounded-stream hashing,
  110s job deadline, scanner, extractor, lease/retry, inbox, SMTP and digest details
  were retained in the canonical contracts. Old overlapping Markdown remains as
  reference-only notes, preventing duplicate package exports and route registration.
- Files below blueprint/services, blueprint/frontend and blueprint/infra are links
  to the sibling-path specifications; they do not define another application tree.

## Shared contracts
- pkg/config owns Config and all typed sub-configs, loaded with Load(serviceName).
  Service-specific requirements do not demand unrelated worker/Auth secrets.
- Provider names are minio and azure_blob. STORAGE_* keys configure both;
  MINIO_ROOT_* is limited to local server/bootstrap credentials.
- pkg/db/postgres, pkg/httputil/response, pkg/storage and pkg/events own their
  respective contracts. Legacy wrappers cannot redeclare package-local symbols.
- Kong uses /api/v1 paths unchanged and routes each /me and /admin endpoint to
  its owner. Public domain hints omit JWT. Internal hooks stay private.
- Kong cannot expand env placeholders itself. An offline Python renderer blueprint
  safely writes one private rendered config; Compose waits for its completion.
- Only identity owns catalogue requests and global admin audit. Campus/school/
  programme lists permit verified incomplete profiles so onboarding can complete.
- api/client.ts and api/types.ts own frontend wire contracts. Retired App Router
  duplicates and nested shell specifications are reference notes only.
- /auth/callback and /api/healthz now have sibling Markdown contracts matching
  existing Auth and Docker references. No route implementation was added.

## Database and event boundary
All 12 migrations through 20261125001200 remain unchanged: 42 public tables plus
profile_directory and moderation_queue views. The current support table is
support_requests. Quotas use upload_daily_usage; exact hashes use file_hash_claims.
Inbox and SMTP persistence use notifications, notification_preferences and
email_deliveries; events use event_outbox. DTO-only counts/flags are projections,
not invented database columns. Existing SQL helpers remain the source of signatures.

The outbox contains resource.check_requested (entity_id=file_check_jobs.id,
payload.revision_id) and resource.status_changed (entity_id=resources.id,
payload.from/to/uploader_id/offering_id/revision_id). Prefixing yields
nustverse.resource.check_requested and nustverse.resource.status_changed.
NUSTVERSE_EVENTS uses LimitsPolicy and file storage. Durables are file-check-worker
and notification-worker; custom prefixes must change both publish and filters.
DB scan attempts permit one initial attempt plus three retries; NATS MaxDeliver=5
is a separate transport budget. Promotion retries retain private clean copies after
transient DB failures and never serve quarantine objects.

## Verification and remaining gates
Local static verification checks module/workspace membership, duplicate exports and
frontend routes, exact schema references, YAML, gateway ownership, ports, env coverage,
checklist targets, Markdown links, unchanged migrations and Markdown-only changes.
Go dependency versions were checked against the package registry without installation.
Go build/vet/test and npm run build do not apply until code/manifests are generated;
no executable module, frontend manifest or Docker image was created in this phase.

The submitted/project baseline still says NestJS modular monolith while the provided
blueprints specify Go services. This discrepancy needs team confirmation before code
implementation; it is flagged rather than silently changing approved requirements.
Restricted backend/worker roles and grants remain unimplemented in the migrations.
Hosted asymmetric JWT verification at Kong, rollout defaults and production recovery/
load tests remain release gates. Local HS256 gateway examples do not imply dynamic
JWKS support. No remote verification, deployment or new schema is authorized here.
