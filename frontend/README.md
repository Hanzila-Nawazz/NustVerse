# NustVerse API core

This directory is the HTTP backend. It has no application pages, layouts, components or browser session.
All 120 operations across 112 route files are implemented: auth, profiles, catalogue and requests,
contributions and signed uploads/downloads, interactions, scoped moderation, search, notifications,
and catalogue/account/support administration. Contracts remain in `../blueprint/ENDPOINTS.md`
and each source file's Markdown sibling. Runtime release gates remain explicit below.

Use Node 22.19+ or Node 24 (verified with 24.22.3), and npm 10+. From this directory:

```sh
npm ci
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run test:smoke
```

The build and standalone smoke check require no service credentials. Next generates its own framework
404 artifact; no UI source is included. Runtime services connect lazily. `npm start` serves the regular build;
`.next/standalone/server.js` is the deployment entrypoint. Docker builds use the repository root context:
`docker build -f frontend/Dockerfile .`. The canonical infrastructure Dockerfile has the same contents.
Docker images are intentionally not built by the unit suite. Build only one image at a time, then run
`docker image prune -f`. Never prune volumes.

Copy `.env.example` to ignored `.env.local` and supply process-specific credentials. Leave unused optional
settings unset. Use a restricted database login, never `postgres`, `supabase_admin` or a service-role key.
Apply the migrations through `20261212000100` before starting the API. The restricted
`nustverse_api` role reads identity fields via `app_private.auth_user(uuid)` and uses the existing
application table, helper and trigger privileges. Its runtime connection works without usage on the
managed Auth schema.

JWTs use exact configured issuer/audience and a cached public JWKS to verify ES256 by `kid`.
Set `SUPABASE_JWT_ALGORITHMS=ES256,RS256` if the project uses both algorithms.
Local GoTrue uses an explicit HS256 secret. Platform roles
and suspension state are read from PostgreSQL. Writes lock the actor profile and recheck state in the same
transaction; account-management writes use the same advisory/profile lock convention. Profile
completion validates active programme, school and campus. Admission-year changes must use the batch route.
Missing profiles are read as onboarding state. Public profiles use the privacy view and published-only counts.

Keep Next private behind Kong. Kong must strip incoming `x-nustverse-proxy-secret`, overwrite `x-real-ip`
with the trusted client address, and inject the configured `TRUSTED_PROXY_SECRET`. Without this setup,
requests deliberately share a conservative `direct` rate bucket; arbitrary forwarding headers cannot select
rate identities. Kong deployment remains a release gate. Auth requests share 10/minute, search 60/minute,
download/preview signing 60/minute per actor, and other business routes 120/minute. Redis failure returns 503. Process health/spec/docs
are dependency-free. Configure ingress limits for those public operational routes.

`API_PRIVATE_ROUTES_ENABLED` defaults false. Enable it only when Next is on a private listener and public
Kong blocks `/api/v1/readyz` and `/api/v1/auth/hooks/*`. The Auth hook additionally verifies Standard Webhooks
signatures, timestamp age and allowed email domains. GoTrue must independently enforce confirmation,
24-hour verification expiry, password policy and the Before User Created hook before signup is opened.
An environment assertion does not configure GoTrue or prove network isolation.

The OpenAPI document covers all 120 business and operational methods. Every documented business response
passes its Zod output projection before serialization. Swagger includes local traced assets and a CSP nonce,
with external validation disabled. Auth/error responses are never cached. Unknown API paths return JSON 404;
HEAD and unsupported methods return JSON 405 with Allow. CORS permits exact configured origins.

Run `npm run test:integration` for fresh PostgreSQL 17.12 Docker fixtures bound only to loopback. The runner
replays all 12 migrations, creates synthetic catalogue/accounts, grants a disposable nonowner fixture role,
checks a denied role, concurrent submissions/admin suspension, staged reviews, replacements, upload
lineage, search pagination, distinct-report hiding, inbox privacy and audited removal, then removes its container. It never
uses an existing Supabase database. The minimal Auth fixture is not live GoTrue integration. Unit tests deny
unexpected fetches. Unrequested full-stack tests remain explicitly skipped in the ordinary unit run.

Uploads bind exact PUT length/type in SigV4. Completion waits for expiry plus one second, checks
size/LastModified, then conditionally copies the observed ETag to a deterministic server-only quarantine
key before recording completion. A PUT already in flight can finish on the old key without replacing
bytes used by workers. Submitted revisions are immutable. Deletion checks outstanding sessions and
removes current, original upload and pinned quarantine keys idempotently before deleting metadata.
Failed copies/deletions retain metadata for retry. No file bytes pass through Next.

Run `npm run test:storage` for a fresh loopback MinIO container. It proves exact MIME signing,
private reads, stale ETag rejection, clean-only signing, expired replay rejection, and a deliberately
unfinished PUT overwriting its original key after the pinned copy is made. The container is removed.
This fixture uses root credentials only for its own empty store; production IAM is a separate gate.
Expired original keys are private but can persist until removal. Quarantine retention/lifecycle must
also collect abandoned uploads and objects resurrected by an old in-flight PUT after deletion.

Submissions call the existing SQL helper, preserving quota, idempotency, checks and transactional outbox.
The Go notification worker owns outbox relay and retry, keeping HTTP acceptance independent of NATS.
No synchronous RPC or Next polling loop is added. Moderation enforces course scope, escalation and
nonself publication/preview rules. Role/suspension writes serialize before actor/target profile locks,
keep one active administrator and append immutable audits. Support review locks the requester profile
before its request, matching student write ordering. Administrative cache invalidation follows commit.
Search uses the SQL ranking helper, one read snapshot and a next-page probe; empty browsing has the
same combined filters. SQL search triggers remain authoritative for visibility.

Dependency overrides pin compatible patched PostCSS and URI decoding versions. `npm audit` still reports
two moderate findings through MinIO's transitive `stream-json` notification parser. The API does not use
that parser. The suggested incompatible SDK downgrade was not applied; review an upstream compatible
fix before release. Live Auth, Kong rotation/private reachability, runtime grants, real storage permissions,
clock synchronization, quarantine lifecycle, full-stack load and recovery remain release gates.

For combined unit plus PostgreSQL coverage, run `API_TEST_COVERAGE=true npm run test:integration`.
Ordinary `npm run test:coverage` also enforces all four >=60% API thresholds without Docker.

## Frontend developer handoff

Use [API_GUIDE.md](../docs/api/API_GUIDE.md), [OpenAPI YAML](../docs/api/openapi.yaml) and the
[Postman collection](../docs/api/NustVerse.postman_collection.json). Swagger is served at `/api/docs`
and `/api/v1/docs`; the live specification is `/api/v1/openapi.json`. `npm run docs:generate` refreshes
artifacts from runtime contracts and `npm run docs:validate` detects drift and validates OpenAPI 3.1.
The complete local stack and restricted runtime grants are implemented; earlier core-phase grant/Kong
release notes above describe historical boundaries. Current setup is in [infra/README.md](../infra/README.md).
