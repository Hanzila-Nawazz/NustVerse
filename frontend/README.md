# NustVerse API core

This directory is the HTTP backend. It has no application pages, layouts, components or browser session.
The implemented phase has 33 operations across 31 route files: auth, own/public profiles, public published
contribution history, student support intake, catalogue reads, catalogue requests and their two review
stages, process health, private readiness, OpenAPI and offline Swagger. The full planned inventory remains
in `../blueprint/ENDPOINTS.md`; resource workflows, administrative catalogue/account changes, search,
moderation and notification endpoints are later phases. Their Markdown contracts remain intact.

Use Node 22.12+ or Node 24 (verified with 24.22.3), and npm 10+. From this directory:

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
All 12 existing migrations remain unchanged. Runtime grants are still closed and require an approved
forward migration before real database integration. The fixture grants below do not approve runtime access.
The API needs a minimal `auth.users(id,email,email_confirmed_at)` projection plus its operation-specific
public tables, invoker helpers and triggers.

JWTs use exact configured issuer/audience and asymmetric JWKS, or explicitly local HS256. Platform roles
and suspension state are read from PostgreSQL. Writes lock the actor profile and recheck state in the same
transaction; future account-management writes must use the same advisory/profile lock convention. Profile
completion validates active programme, school and campus. Admission-year changes must use the batch route.
Missing profiles are read as onboarding state. Public profiles use the privacy view and published-only counts.

Keep Next private behind Kong. Kong must strip incoming `x-nustverse-proxy-secret`, overwrite `x-real-ip`
with the trusted client address, and inject the configured `TRUSTED_PROXY_SECRET`. Without this setup,
requests deliberately share a conservative `direct` rate bucket; arbitrary forwarding headers cannot select
rate identities. This phase does not implement the Kong deployment. Auth requests share 10/minute;
other implemented business routes share 120/minute. Redis failure returns 503. Process health/spec/docs
are dependency-free. Configure ingress limits for those public operational routes.

`API_PRIVATE_ROUTES_ENABLED` defaults false. Enable it only when Next is on a private listener and public
Kong blocks `/api/v1/readyz` and `/api/v1/auth/hooks/*`. The Auth hook additionally verifies Standard Webhooks
signatures, timestamp age and allowed email domains. GoTrue must independently enforce confirmation,
24-hour verification expiry, password policy and the Before User Created hook before signup is opened.
An environment assertion does not configure GoTrue or prove network isolation.

The OpenAPI document describes the implemented operations only. Every documented business response
passes its Zod output projection before serialization. Swagger includes local traced assets and a CSP nonce,
with external validation disabled. Auth/error responses are never cached. Unknown API paths return JSON 404;
HEAD and unsupported methods return JSON 405 with Allow. CORS permits exact configured origins.

Run `npm run test:integration` for fresh PostgreSQL 17.12 Docker fixtures bound only to loopback. The runner
replays all 12 migrations, creates synthetic catalogue/accounts, grants a disposable nonowner fixture role,
checks a denied role, tests concurrent batch changes and staged reviews, then removes its container. It never
uses an existing Supabase database. The minimal Auth fixture is not live GoTrue integration. Unit tests deny
unexpected fetches. Unrequested full-stack tests remain explicitly skipped in the ordinary unit run.

Shared MinIO helpers bind PUT length/type in SigV4 and sign only the clean bucket for GET. Their future
resource-domain callers must authorize current clean/passed file lineage and wait out PUT expiry before
completion/deletion/processing. This phase has no upload endpoint and does not claim finalization proof.
NATS publishes existing committed outbox rows with Go-compatible envelopes and message IDs. Broker
outage leaves rows pending for the notification worker. No synchronous RPC or Next polling loop is added.

Dependency overrides pin compatible patched PostCSS and URI decoding versions. `npm audit` still reports
two moderate findings through MinIO's transitive `stream-json` notification parser. The API does not use
that parser. The suggested incompatible SDK downgrade was not applied; review an upstream compatible
fix before release. Live Auth, Kong rotation/private reachability, runtime grants, real storage permissions,
upload replay/finalization, full-stack load and recovery remain release gates.
