# NustVerse  -  database development progress

## Current checkpoint
- Submitted baseline: Web Engineering SRS v1.0 (4 October 2026); Cloud Computing proposal (19 October 2026).
- Owner: Hanzila Nawaz (team lead, database; possible backend contributions).
- Repository discovery completed. Original tracked files were README.md and an empty docs/requirements/SRS.md; no application code or tooling existed.
- Approved: local Supabase/PostgreSQL, Supabase CLI SQL migrations, and the academic catalogue implementation. ORM and later feature schemas remain undecided.

## Milestones
- [x] Read-only repository discovery and requirements traceability
- [x] Repository preparation and initial local configuration
- [x] Local database services verified healthy
- [x] Block non-loopback access to local ports using an active Windows firewall rule
- [x] Academic catalogue relationships and design reviewed in conversation
- [x] Academic catalogue migration written and isolated integration checks passed
- [x] Apply academic catalogue migration to main local Supabase; history and all 12 tables verified
- [ ] Approve remaining feature schemas and authorization model
- [x] Local database environment and catalogue/profile/role migrations
- [x] Resource, file check, moderation and report schema applied locally
- [x] Search, interactions, notification and audit schema applied locally
- [ ] Backend integration, security, concurrency and performance tests
- [ ] Deployment migrations, backup/restore verification and documentation

## Decisions
Submitted architecture and approved refinements are recorded in PROJECT_CONTEXT.md. Hanzila owns the database; Ali has not created a competing database. Academic catalogue implementation is approved. Programme-course links have no recommended semester. Offerings use course + term + instructor, without taught-batch links. Resource types are dynamically managed records; resource/file workflow tables remain a later milestone.

## Latest implementation evidence
- Last verified: 25 November 2026.
- Branch: feat/local-database-setup, based on ecd93cf. No commits or pushes performed.
- Added .gitignore, package.json/package-lock.json with exact Supabase CLI 3.4.0, supabase/config.jsonc, and docs/database/local-development.md. Updated README.md, requirements index, project context, and this progress file. Original Word documents preserved.
- Docker Desktop started; engine 29.4.1 reports Linux containers. Node.js 24.15.0 and npm 11.12.1 available. npm installation completed and reported zero vulnerabilities.
- Local project: nustverse. Downloads finished; PostgreSQL 17.12 responds to a SQL version query and Studio returns HTTP 200 at http://127.0.0.1:54323. Docker reports database, Auth, Studio, metadata, gateway, and email inbox healthy; REST is running.
- Local access workaround complete: Docker still publishes on all interfaces, but enabled Windows firewall rule NustVerse-Local-Supabase-Block-Remote blocks inbound TCP 54321-54324 from non-loopback IPv4/IPv6 addresses on every profile. Active rule, port/address filters, and enabled firewall profiles verified. Loopback Studio access returns HTTP 200. No second-device network test performed. Reproducible administrator script: scripts/protect-local-database.ps1.
- Optional Supabase Storage, Realtime, Edge Functions, and Analytics disabled for this phase; seed loading disabled pending synthetic fixtures. This does not change the submitted object-storage plan.
- Auth currently uses generated development defaults. The schema has roles, closed grants and RLS plus an allowed-domain helper. Signup enforcement and backend authorization integration remain pending.
- Git ignore checks passed for .env files, node_modules, temporary state, logs, and signing keys. git diff --check passed with a Windows line-ending notice.
- Migration: supabase/migrations/20261125000100_create_academic_catalogue.sql. Creates campuses, schools, programmes, courses, programme_courses, course_aliases, instructors, instructor_schools, terms, course_offerings, allowed_email_domains, resource_types.
- Added supabase/tests/academic_catalogue.sql, scripts/test-catalogue.mjs, npm command db:test:catalogue, and docs/database/academic-catalogue.md.
- Verified migration application to fresh isolated PostgreSQL 17.12 and synthetic integration checks twice (manual execution, then reusable command). Checks passed for shared courses, normalized duplicates, known/unknown offering duplicates, namesake instructors, foreign keys, invalid data/domains, type deactivation, RLS and denied application access. Fixtures rolled back; disposable containers removed.
- All 12 tables have RLS enabled and privileges revoked from PUBLIC/anon/authenticated/service_role pending the backend access model. These are closed tables, not complete RBAC.
- Migration 20261125000100 successfully applied using Supabase migration up to local 127.0.0.1:54322. Verified supabase_migrations.schema_migrations entry and all 12 public tables. No hosted changes, real data, ORM selection, commits, or pushes. No full API, concurrent-load, or performance tests performed.

## Application schema checkpoint
- Hanzila authorized the remaining database groups in sequence with concise milestone notes and focused checks.
- Group 1 applied locally: 20261125000200_create_users_and_roles.sql. Added profiles linked to auth.users, roles/default Student assignment, user_roles, programme/batch moderator scopes, batch-change requests, platform settings, privacy-aware profile directory and computed year tags.
- Defaults recorded: academic year rolls over in September; fifth-year programmes use "Year 4" before final-year Senior; upload timezone Asia/Karachi. Programme determines school/campus without duplicate profile fields. Application grants remain closed pending backend integration.
- Group 2 applied locally: 20261125000300_create_resource_uploads.sql. Added drafts, revisions, file metadata, tags, upload sessions and quotas, check jobs, and duplicate claims. Application succeeded before interruption. Focused business-flow checks remain pending.
- Group 3 applied locally: 20261125000400_create_moderation.sql. Added scoped reviews, escalation deadline, two-stage catalogue requests and append-only audit records. Programme membership controls queue eligibility. Batch scopes are recorded but do not filter individual uploads.
- Group 4 applied locally: 20261125000500_create_student_interactions.sql. Added bookmarks, helpful votes, distinct reports, automatic hide and clean-file download records. Migration succeeded. Focused flow checks pending.
- Group 5 applied locally: 20261125000600_create_notifications.sql. Added follows, preferences, inbox, email delivery records and workflow events saved in the same transaction as state changes and check jobs. External consumers are pending.
- Group 6 applied locally: 20261125000700_create_search.sql. Added published resource documents, weighted full-text and trigram search, filters, ranking, pagination, and optional no-result records.
- Follow-up migration 20261125000800_complete_workflow_helpers.sql applied locally. Adds replacement submission, administrator batch review, allowed-domain lookup, and search suggestions.
- Focused local SQL check passed in supabase/tests/resource_workflow.sql. Verified idempotent link submission, denial of unauthorized moderation, scoped publication, normalized course-code search, alias refresh, replacement, automatic hiding after three distinct reports, removal from search, event/audit records, and closed table grants. Synthetic records rolled back. Live Auth, file scanner, notification delivery, concurrency and load were not tested.

## Next action
The approved contribution and support changes are applied locally:

- Step 1, 20261125000900: renamed the batch request table to support_requests in place. Batch correction is one category and retains admin approval after a student's self-correction.
- Step 2, 20261125001000: owner-only title, description and tag edits. File or link replacement retains the existing revision workflow.
- Steps 3–4, 20261125001100: typed course, instructor, term and resource-type requests link to the draft. Catalogue reviews save the reviewer, timestamp and reason on the request and in the audit log. Declines require a reason. New entries follow moderator review then administrator approval.
- Step 5: the expanded resource_workflow.sql exposed an ambiguous support review reason. Fixed it in forward migration 20261125001200. Rerun passed for support, owner edits, reasoned declines and audits, plus the previous submission, replacement, search and report flow. Fixtures rolled back. Legacy request row preservation relies on the in-place rename. Backend and form integration remain pending.

Inspect the local public schema in Studio at http://127.0.0.1:54323/project/default/editor. Review backend grants and the trust model with Hanzila and Ali before wiring the Auth, API and worker flows. See docs/database/application-schema.md for file purposes, decisions and integration boundaries. Hosted setup, commits, pushes, and destructive operations require separate approval.

## Local verification and deployment handoff

- `npm.cmd run db:test` passed a clean replay of all 12 migrations through 20261125001200 using PostgreSQL 17.12 and the local GoTrue image in a disposable Docker namespace. The main development database was untouched.
- Passed catalogue and resource workflows, preserved synthetic pending and approved batch requests and their historical audit ID through the rename, and verified concurrent same-key submission, duplicate hash arbitration and three-reporter hiding. The disposable database was removed.
- Added docs/database/hosted-deployment.md for hosted verification, release gates, recovery, and GitHub handoff.
- Hanzila applied all 12 migrations to the team Supabase project and confirmed the hosted checks: 42 public tables, support_requests present, batch_change_requests absent, and the resources SELECT and profiles UPDATE samples denied for anon, authenticated and service_role.
- GitHub read-only check: default and only remote branch is main at ecd93cf, with README.md and the requirements index tracked. Local branch feat/local-database-setup is ready for diff review and approved staging. No Git staging, commits or pushes performed in this review.
- Live Auth, API authorization, pending catalogue choice enforcement, object storage, workers, load testing and restore rehearsal remain application or production release gates.

## Update template (replace with concise current evidence at each milestone)
- Date / task / branch:
- Completed and verified:
- Decisions and rationale:
- Files / migrations changed:
- Tests run and results (or not run):
- Open issues / blockers:
- Next action:

## Earlier blueprint consistency checkpoint - 28 November 2026 (superseded architecture)
- Task/branch: Markdown-only reconciliation on `docs/reconcile-blueprints`; explicitly authorized commit, no push.
- Consolidated workers into `services/file-check-worker` and `services/notification-worker`, where the module blueprints already lived. Merged detailed consumers, scanners/extraction, repositories, SMTP and digest contracts; removed duplicate worker trees and fixed references, workspace, build and scaler names.
- Aligned six Go module paths/Go 1.24, API ports 8081/8082/8083, worker probes 8080, typed shared config and env examples. Added missing CORS dependency declarations and callback/health route blueprints. No executable files or dependencies were installed.
- Resolved stale gateway paths and overlapping route ownership, documented safe offline Kong configuration rendering, and retained obsolete/misplaced Markdown as explicit references instead of competing code targets. Removed duplicate frontend routes and conflicting package declarations.
- Preserved migration-defined tables, columns, helpers, outbox topics and event payloads. All 12 migration files remain unchanged; no migration or database operation was needed.
- Verification passed: 3,780 local static assertions over 148 active blueprint targets, 97 API route/method contracts, 19 unique Next.js URLs, and 42 tables plus two views. Checks covered YAML, schema identifiers, module/workspace paths, duplicate exports/routes, gateway routing/JWT scope, ports, env coverage, local Markdown links and Markdown-only scope. `git diff --check` passed. All 12 unique pinned external Go dependency versions were verified through the permitted package registry without downloads/installations beyond small manifest metadata.
- Go build/vet/test and frontend npm build were not run: this phase has no executable Go modules, frontend package manifest or generated application code. No Docker jobs, remote database connections or remote service calls occurred; registry metadata was the only permitted external access.
- Open gates: project/SRS baseline describes a NestJS modular monolith while the supplied implementation blueprints describe Go services. Team confirmation is required before implementation. Restricted backend/worker grants and hosted asymmetric JWT verification at Kong remain separate release decisions; no approval was inferred here.
- Next action: review `blueprint/CONSISTENCY.md` and the refreshed checklist, confirm the architecture gate, then implement a bounded approved phase with its required build/test commands. SQL/Auth/storage/worker integration remains unverified by this documentation phase.

## Final architecture re-plan - 28 November 2026
- Task/branch: docs-only re-plan on docs/reconcile-blueprints; owner explicitly authorized this phase commit, no push.
- Decision: CLOSED the NestJS-versus-Go architecture gate. Final backend is Kong -> API-only Next.js in frontend/src/app/api/v1 -> Supabase PostgreSQL/Auth, Redis and private MinIO. Go is NATS background computation plus private probes/metrics. Older architecture checkpoints are historical.
- Built as blueprints: ENDPOINTS.md has 110 method/path contracts with guards, input/output DTOs, SRS IDs and job ownership; 102 sibling Next route specs, server domain/shared libs, configuration, environment/lockfile and test specs. No application code generated.
- Removed UI pages/layouts/components/styles/client hooks and reference mirrors. Deleted identity-catalogue, resource and moderation-search Go HTTP trees; moved their behavior to Next domain specs. Retained file-check-worker, notification-worker and services/pkg, with notification worker owning durable outbox relay. SQL search refresh triggers remain authoritative.
- Updated workspace, Compose/Docker/Kong/MinIO/NATS/Redis/scaling/env blueprints, CI lint/tests and coverage gates, AGENTS.md, PROJECT_CONTEXT.md, README.md, application-schema wording, CHECKLIST/CONSISTENCY/REVIEW. MNT1-3 now explicitly cover modular code, OpenAPI/Swagger and >=60% coverage for Next and each Go service separately.
- Schema: all 12 migrations through 20261125001200 are byte-for-byte unchanged; no SQL, grants or database operation. Exact 42 public table and two view references checked; helper signatures reviewed against migrations. Support/catalogue decisions, revisions, quota, scope, audit and outbox contracts preserved.
- Verification: 2,802 local static assertions passed for endpoint/route/domain/DTO parity, schema references, no UI/public Go HTTP targets, three Go modules, Markdown-only scope and unchanged migrations. Checklist parity passed for 203 sibling targets; local Markdown links resolved. All 66 functional requirement IDs mapped and all 61 explicit prior Go router-table operations retained; inline administrative routes reviewed separately. git diff --check passed. Detailed counts and acceptance boundaries are in blueprint/CONSISTENCY.md; selected npm versions/peer constraints verified from registry metadata only.
- Not run: Go build/vet/test/coverage, frontend npm build/lint/tests, Docker or database tests. This phase has no executable Go modules, frontend manifest or generated application source. No dependencies installed. No hosted/remote service connection; only npm package registry metadata requested.
- Open implementation gates: approved restricted runtime DB grants, local Auth domain hook/password/24h verification, Kong asymmetric signing/rotation, signed PUT finalization immutability/expiry proof, configurable search weights absent from migration 007, end-to-end concurrency/load/recovery and actual coverage. Signed PUT completion deliberately waits out URL expiry before pinning upload timestamps; no unsupported version columns added.
- Next action: implement a bounded API/worker phase from CHECKLIST, keeping the sibling.md contracts. Add any approved grants/configurability migration forward only, then run required sequential build/vet/lint/test/coverage gates locally. No implementation or rollout gate is marked complete here.

## Shared Go module implementation - 28 November 2026
- Task/branch: services/pkg and services/go.work on feat/shared-go-pkg; phase commit authorized, no push.
- Implemented config, pgx pool/transactions/error mapping, JetStream events/consumer, durable outbox relay, private MinIO storage, JSON logging and private health/readiness/Prometheus metrics, with synthetic unit/local integration tests and env example.
- Corrections: workspace lists pkg until worker manifests exist; pinned NATS SDK uses DoubleAck/Term; relay uses bounded detached completion while ordinary transactions honor cancellation. Storage checks immutable-key ETags and preserves clean copies on failures. Sibling contracts retained and updated.
- Verification passed: go build ./... && go vet ./... && go test ./... from services/pkg, with workspace enabled and GOWORK=off; uncached go test -race -count=1 -coverprofile run against disposable PostgreSQL 17.12 and NATS 2.10.29. All six packages passed, total coverage 90.2% (config 97.1%, db 92.5%, events 84.3%, logging 100%, storage 87.9%, telemetry 93.1%). Integration verified disjoint claims, partial/cancelled publish commit, restricted/denied/read-only writes, broker deduplication and durable redelivery. All phase containers removed; docker image prune -f completed. No hosted or other remote service access; dependency/image registries only.
- Migration identifiers: no changes to any migration. Local integration extracts only event_outbox table/index DDL from 20261125000600; synthetic fixture grants are disposable and do not approve runtime roles.
- Open boundaries: API/worker executables, approved runtime grants, complete migration/hash/report/job concurrency tests and real MinIO permission integration remain later phases. No frontend package.json exists, so npm build is outside this shared-module phase.
- Next action: implement a bounded worker/API phase from the retained contracts; add its workspace entry when the module exists. This phase is ready for teammate review; no push or merge authorized.

## Go workers implementation - 29 November 2026
- Task/branch: implement both remaining Go workers from sibling contracts on feat/go-workers; phase commit authorized, no push.
- Built: NATS file-check pipeline with ClamAV INSTREAM, bounded signature/archive/hash/text checks, same-course title flags, clean promotion, leases, retries and crash recovery. Notification worker owns outbox relay, status inbox fanout, escaped SMTP mail, opt-outs, current-state/revision checks, stable Message-ID, email retries and daily digests. Private probes/metrics, shutdown, slim nonroot Dockerfiles, env template and sequential CI/test scripts are implemented.
- Corrections recorded in sibling contracts: reject resource before duplicate SHA/AV updates to release trigger-managed claims; fence attempts and require live leases; single-message intake and just-in-time email claims prevent prefetched lease expiry; expired final email attempts terminate; event-time reasons and fresh recipient/visibility checks prevent stale disclosure. SMTP remains at least once.
- Schema: no migration or grants changed; all 12 through 20261125001200 retained. Tests use synthetic fixtures in fresh disposable loopback PostgreSQL/NATS containers, never existing Supabase or hosted services. Minimal Auth fixture columns exercise joins without claiming live Auth integration.
- Verification passed: sequential GOWORK=off go mod verify, go build ./..., go vet ./..., go test ./..., gofmt and uncached race/coverage gates for all three modules. Unit coverage: pkg 85.0%, file-check-worker 80.0%, notification-worker 78.5%. Tagged full-migration/NATS integration plus unit coverage: file-check-worker 81.9%, notification-worker 80.7%, with race detection. Confirmed disjoint claims, simultaneous SHA arbitration, duplicate rejection rollback, similarity flags, event/inbox deduplication, digest deduplication, opt-out and final-attempt recovery. All disposable containers removed. No hosted services contacted; registries only. docker image prune -f completed (0B reclaimed).
- Open release gates: approved restricted runtime DB roles/grants, actual ClamAV signatures and MinIO permissions, Next API implementation and full-stack concurrency/performance/recovery acceptance. No Docker image build or deployment has been requested; Dockerfiles remain unbuilt. Frontend package.json does not exist, so npm build is not applicable to this Go-only phase.
- Next action: teammate review of the committed worker phase, then approved runtime grants and local full-stack integration when the Next API exists. No push or merge authorized.

## Next API core implementation - 29 November 2026
- Task/branch: auth/identity and catalogue API core on feat/api-core; phase commit authorized, no push.
- Built: Node/Next API-only project and real npm lockfile; all shared libraries; 33 operations in 31 Node route files for Auth sessions/domain hook, own/public profiles, published uploader history, own support intake, catalogue reads/requests/two-stage reviews, health/readiness and OpenAPI/offline Swagger. Added env example, matching slim nonroot Dockerfiles, runbook, sequential CI and tests. Remaining resource/admin/search/moderation/notification domain methods/routes stay blueprinted without stubs.
- Decisions/corrections: pg preserves SQL ownership; fresh DB roles/suspension/scope checks, actor advisory/profile locks, active programme hierarchy, nullable profile patches, protected batch correction and privacy projections. Terms/offerings have no invented is_active column. Resolution rows must match active linked catalogue types. Standard Webhooks verifies raw payloads; direct-signup GoTrue policy remains a release gate. Default-denied private paths and authenticated Kong rate identity are explicit env/deployment contracts.
- Packaging fixes verified: explicit tracing root avoids parent tooling lockfile nesting; traced Swagger assets work without network. Static Next route params can be undefined and normalize to {}. Pinned Next app-route sender uses array Content-Type values that native compression rejects, so response configuration supplies JSON types before sending; standalone smoke proves native gzip and gzip;q=0. No manual compressed handler bodies or UI source.
- Schema/migrations: all 12 through 20261125001200 unchanged; no runtime grants or existing database modified. Disposable PostgreSQL 17.12 replays the complete history and uses synthetic nonowner api_fixture/api_denied roles plus fixture-only policies. Minimal Auth fixture is not live GoTrue integration.
- Frontend verification passed with Node 24.22.3: lint, strict typecheck, npm run test:coverage (187 passed; 6 integration tests explicitly skipped in this run), npm run build without service credentials and standalone health/all 33 OpenAPI operations/local Swagger/CSP/gzip/404/405/private-route smoke. All src/**/*.ts included except declarations. Coverage: statements 94.49%, branches 91.81%, functions 88.18%, lines 95.74%.
- Local integration passed separately: 6/6 PostgreSQL tests for closed/denied roles, forbidden Auth writes, profile creation/default Student role/privacy, concurrent batch correction, every catalogue query, owned draft request uniqueness, staged reviewer/admin boundaries, typed resolutions, audit reasons, rollback and suspended appeals. Disposable container removed. No live Redis/NATS/MinIO/GoTrue/Kong/full-stack acceptance claimed.
- Go verification passed sequentially for pkg, file-check-worker and notification-worker: module verification, gofmt, go build ./..., go vet ./..., go test ./... plus uncached race/coverage gates. Total coverage respectively 85.0%, 79.9%, 78.7%; no Go files changed.
- Dependency/delivery boundaries: compatible patched PostCSS and URI-decoder overrides removed high-severity audit findings. Two moderate transitive MinIO stream-json parser advisories remain, in the unused notification parser; no incompatible SDK downgrade. Docker base image manifest verified and Dockerfiles match, but API images were not built/deployed. Only package/image registries contacted externally. No hosted service, real email/data, push or merge.
- Next action: teammate review of this phase; approve restricted runtime grants, configure/verify local Auth and Kong/private ingress/key rotation, then implement the remaining bounded API phases and actual storage upload finalization/permissions/full-stack load/recovery.

## Remaining API features implementation - 29 November 2026
- Task/branch: remaining 77 operations on feat/api-features; phase commit authorized, no push.
- Built: all 110 operations in 102 Node route files, matching strict wire schemas, Edge inventory and OpenAPI. Added contribution drafts/revisions/quota/upload completion/downloads, bookmarks/helpful/reports, scoped moderation/escalation/history, SQL search/filtering/suggestions, inbox/preferences/follows, and catalogue/account/support/audit/statistics administration. Retained sibling contracts, extended env/runbook/CI and local test runners.
- Upload correction: expiry cannot stop an already started PUT. Completion waits expiry plus one second, validates source size/LastModified, conditionally copies its ETag to a server-only quarantine key and updates existing file metadata. Original and pinned UUID keys allow retry cleanup. One database timestamp defines each upload/download creation and expiry. Live MinIO demonstrated an in-flight source overwrite after pinning without changing checked bytes; expired replay, stale ETag, altered MIME and anonymous reads were denied.
- Authorization/concurrency: fresh actor checks and resource-first lineage locks; unresolved catalogue choices block submission. Existing SQL helpers own quota/idempotency/state/outbox. Admin writes serialize before actor/target locks to preserve one active administrator. Support review locks requester before request, and invalidation follows commit. Audit projections and inbox payloads omit private diagnostics/hidden titles. Direct deferred-FK deletion preserves audit/outbox without invalid intermediate states.
- Blueprint corrections: admin owns administrative support methods; no clearing current_revision_id on hidden removal; the durable notification worker owns outbox relay, so committed HTTP writes never wait for NATS. Search probes the next page in the same repeatable-read snapshot and retains SQL ranking constants until approved schema work.
- Schema: all 12 migrations through 20261125001200 are unchanged; no migration, runtime grants, existing database or hosted service operation. PostgreSQL fixtures use an explicitly nonowner synthetic role and minimal Auth projection; MinIO proof uses its own empty root fixture, not production IAM.
- Frontend verification passed on Node 24.22.3: lint, strict typecheck, npm run build, and standalone health/all 110 OpenAPI operations/offline Swagger/CSP/gzip/404/405/private-route smoke. Ordinary Vitest: 358 passed, 20 opt-in integration tests skipped; statements 77.70%, branches 66.28%, functions 74.02%, lines 82.84%, all >=60%.
- Combined unit/PostgreSQL verification passed: 377 tests, one separate MinIO test skipped; statements 93.53%, branches 89.26%, functions 88.04%, lines 94.38%. Nineteen SQL tests replay all migrations and cover every feature method, concurrent submissions/admin suspension, escalation, exact 20-row pagination, replacements/quota rollback, distinct-report hiding, notification privacy and audited deletion. Separate live MinIO test passed. All disposable containers removed.
- Go verification passed sequentially with GOWORK=off: go build ./... && go vet ./... && go test ./... for pkg, file-check-worker and notification-worker. No Go source changed. No API Docker image build/deployment; docker image prune -f completed, with no volume pruning.
- Open release gates: approved restricted runtime DB grants, actual GoTrue/Kong configuration/key rotation/private ingress, production storage IAM and quarantine lifecycle for abandoned/late PUT source objects, configurable search weights, full-stack performance/recovery, and the previously recorded MinIO parser advisory. No load/recovery/live Auth acceptance is claimed.
- Next action: teammate review of the phase commit, then approved runtime grants and local full-stack release acceptance. No push or merge.

## Local backend infrastructure completed - 29 November 2026
- Branch: feat/local-infra, starting tree clean. User authorized a phase-only conventional commit; no push/merge or hosted service access. Runtime access is the genuinely missing migration wiring allowed by the phase, using the existing approved connection model.
- Built all infra blueprints: Compose, Kong renderer/JWT/rates/CORS, Redis/NATS persistence, private MinIO policies, cached-signature ClamAV, Mailpit, API/worker/init slim images and future KEDA/HPA/network-policy manifests. Slim PostgreSQL17.12 + official GoTrue replace the larger CLI stack for this separate local volume. See infra/README.md.
- New forward migrations20261129000100-20261129000300 add nonowner runtime roles, term locking/storage metadata permission and SELECT-only Auth RLS visibility. All12 earlier migrations unchanged;15 replay atomically with exact SQL checksums and standard Supabase history columns;42 app tables. Browser roles remain closed. Runtime cannot read Auth secrets, mutate Auth/audit, create schema objects or cross worker write boundaries.
- Integration fixes: explicit nats.js host/decoded credentials; domain hints120 vs Auth10; GoTrue policy denials use200/HookError403; completion preserves PostgreSQL microseconds with SQL greatest; promotion records the clean container so permanent removal deletes actual clean bytes. Sibling contracts and regressions updated.
- Verification passed: all three Go modules build/vet/test/race; unit coverage pkg85.0%, scanner79.9%, notification78.5%. Full-migration Go SQL/NATS integration81.7%/80.5%. API lint/typecheck, final npm run build in the Docker builder,381 tests (one separate SDK storage test skipped); combined restricted-role coverage93.53% statements,89.40% branches,88.04% functions,94.38% lines. Eight offline infra tests, shell syntax, Compose config, real GoTrue15-migration replay and actual permission denials passed.
- Live acceptance passed through Kong:110-operation inventory/denial matrix, real Auth+Mailpit confirmation, native weak-password422/domain403, profiles/admin, NATS link/file checks, moderation/search/inbox, signed PNG PUT and real expiry/pinning, real ClamAV/hash, private preview, publication/download and audited permanent object removal. EICAR detected by the real offline daemon. Gateway concurrent10/IP, spoofed headers, exact CORS/private paths, Redis outage503/recovery and persisted counters passed.
- Local stack left running:12 healthy services plus3 successful init jobs. Only127.0.0.1:8000 (Kong),9000 (S3),8025 (Mailpit) published; Next/workers/DB/Auth stay private. Normal upload TTL restored to10m and final health/private readiness/Swagger/OpenAPI/Auth checked. No volumes pruned. Completed build artifacts pruned; about2.6GiB free. MinIO rejects low-space writes, so runtime preflight now reserves2.5GiB.
- A failed bootstrap statement logged the local API DB password and a diagnostic read exposed it. That credential was rotated and API recreated; setup now checks role existence and suppresses password-statement logging. No hosted credential involved; no secret staged or copied to handoff files.
- Remaining release gates: production TLS/asymmetric key rotation, refreshed AV signatures, future client confirmation page, quarantine late/abandoned-source lifecycle, configurable search weights, prior MinIO parser advisory, full load and backup/restore rehearsal. K8s is validated offline only; no deployment or remote CI claimed.
- Next: teammate review of this local phase commit, then the separately scoped release gates. Synthetic local acceptance records are retained; real student data was never used.

## Kong SRS integration completed - 29 November 2026
- Branch: test/kong-srs-integration, based on c8997b2 with a clean starting tree. User authorized a phase-only commit, no push. Local Compose only; migrations and hosted services untouched. Detailed evidence and commands: docs/testing/local-acceptance.md.
- Added repeatable synthetic HTTP/document acceptance: 612 checks in 1,019.1s, all 108 public operations succeeded, both private operations blocked, 99 bearer denials and no missing operation. A further 106 HTTP checks verify shared-course behavior against the rebuilt API image.
- Fixed rejected-upload cleanup retaining original signed-ingress bytes. Worker deletes ingress copies before checked copies, preserves checked bytes on source-delete failure and leaves unrelated objects alone. Regression failed before the fix; live spoof/EICAR/duplicate cases now verify physical source/checked-object deletion.
- Fixed a same-school API restriction contrary to the approved shared-course design. Administrator links now lock/verify both existing records independently, preserving parent schools and audit controls. SQL and Kong regressions verify immediate moderator authority grant/revocation. Sibling contracts updated; no schema change.
- API: 381 tests passed against restricted nustverse_api and all 15 migrations; statements 93.53%, branches 89.40%, functions 88.04%, lines 94.38%. The separately skipped SDK storage case passed in its live MinIO suite. Lint/typecheck and final slim-image npm run build passed on Node 24.22.3.
- Go: all three modules build/vet/test/race passed after the fix. Unit coverage: pkg 85.0%, file worker 79.8%, notification 78.7%. Full-migration SQL/NATS integration: file worker 81.8%, notification 80.7%. Eight offline infra tests, real GoTrue migration replay/runtime denials and gateway rates/spoof/CORS/Redis outage/recovery passed.
- Live cases include all seven formats, first 50 PDF/DOCX/PPTX pages, actual 10m PUT expiry/pinning, clean previews/download/removal, four scan attempts to Check failed and new-revision recovery, support/catalogue/moderation/replacement/search/report flows, actual decision mail, opt-out preserving inbox, idempotent daily summaries and 15/day quota rollback. Only the synthetic 72h timestamp and temporary digest hour are controlled fixtures.
- Final state: 12 healthy services and 3 successful init jobs; temporary digest worker removed, ClamAV restored, normal TTL 10m and persistent environment unchanged. Slim images built sequentially and dangling images pruned; about 2.4 GiB free. Synthetic records retained; no volumes pruned, hosted access, push or merge.
- Remaining release gates: production TLS/key rotation, fresh AV signatures, future client confirmation, abandoned/late PUT lifecycle, approved configurable search weights, prior MinIO parser advisory, representative load and backup/restore. Next: teammate review of the phase commit.

## Frontend developer handoff completed - 29 November 2026
- Branch: docs/api-handoff, clean starting tree based on test/kong-srs-integration. User authorized a phase-only conventional commit; no push, merge or remote service access.
- Built docs/api/openapi.yaml for all110 canonical operations, a112-request Postman collection (110 operations, Swagger alias, direct binary PUT), and API_GUIDE.md with Auth/onboarding, uploads/expiry/idempotency, pagination/search, error envelopes, exact rate policies and a generated endpoint/SRS table. README now gives sequential local Compose startup and source checks. Submitted SRS originals remain unavailable; traceability uses the approved context/inventory and requirements index.
- Added /api/docs as an internal rewrite to the existing offline Swagger route, with identical middleware/CORS/method guards and Kong public docs120/minute policy. OpenAPI records the alias, guard semantics, tags and both gateway/application error shapes; shared error components reduce repeated schema text. No business operation, migration, runtime environment key or credential changed.
- Added pinned dev-only OpenAPI3.1 parser/YAML validation and docs:generate/docs:validate. Body and enabled-query examples pass runtime Zod validators; YAML/collection/SRS table parity is checked in the ordinary test suite. Minimum source-check Node is22.19 because of the parser dependency; verified runtime is24.22.3.
- Passed: API lint, strict typecheck,363 tests (20 opt-in SQL/storage integration tests skipped), production npm run build and credential-free standalone smoke covering /api/docs HTML/CSP/405, all110 OpenAPI operations, gzip and private-route denial. Coverage statements77.80%, branches66.89%, functions74.02%, lines82.97%, all above60%.
- Passed sequential GOWORK=off go build ./... && go vet ./... && go test ./... for pkg, file-check-worker and notification-worker (cached unit results, no Go changes). Eight offline infrastructure tests include anchored alias/method/JWT policy checks. No Docker image was rebuilt and the running stack was not reconfigured; the infra guide documents rebuilding Next and reloading Kong for this alias.
- Scope preserved: all15 migrations unchanged; no database or hosted connection, synthetic acceptance run, deployment, volume pruning, real data or secrets. Existing production TLS/rotation, AV freshness, client confirmation page, abandoned-upload lifecycle, configurable search weights, MinIO advisory and load/recovery gates remain open.
- Next: teammate review of this handoff commit; frontend developer can import the collection and consume the guide. Rebuild Next/reload Kong locally when adopting this phase.

## Domain school lock implementation - 29 November 2026
- Branch: feat/domain-school-lock, clean start from docs/api-handoff. Phase commit authorized; no push. Owner approved a verified-domain school lock and audited school-change support flow.
- Added forward migration 20261129000400: typed school requests, immutable domain-bound school_change_overrides, restricted grants, profile/Auth/catalogue triggers and atomic audited administrator review. Earlier 15 migrations unchanged. Next retains programme-derived school/campus, clear 422 lock errors, private onboarding constraint fields and existing support routes.
- Milestone verification: SQL regression and 23 Vitest integration tests passed against fresh disposable PostgreSQL with restricted nustverse_api. Covers initial/update rejection, NULL mapping, admin boundaries, rejection/approval, immutable grants, stale domain, hierarchy remaps, duplicate intake/reviews and concurrent domain mutation. No hosted access or remote services.
- Final verification passed: API lint/typecheck, 396 Vitest tests with restricted-role SQL integration, 93.56% statements / 89.60% branches / 88.05% functions / 94.41% lines; one separate unchanged opt-in storage SDK test skipped. Host and slim-image npm run build and standalone 110-operation/Swagger/gzip/private-route smoke passed. All three Go modules passed sequential GOWORK=off go build ./... && go vet ./... && go test ./... (cached unit tests; no Go changes). Eight offline infra tests and shell/JavaScript/Python syntax checks passed.
- Actual GoTrue replay passed all 16 migration checksums, repeat application, SQL regressions and restricted/browser privilege checks in an isolated local namespace. Added SQL tests are also wired into the legacy full catalogue runner; that separate Supabase-image runner was not invoked. No earlier migration changed, no new runtime env keys or dependencies, and no hosted access.
- Applied 20261129000400 only to local Compose, now 43 public tables and 16 migration records. Pre-application check found zero existing profile/domain mismatches. Rebuilt/recreated next-api; docker image prune -f completed after build and recreation, with no volume pruning. Cleared only disposable Go build cache for space; about 2.5 GiB remains free. All 12 services are healthy; init jobs remain successful.
- Live acceptance: python3 infra/tests/domain_lock.py passed real local Mailpit/Auth confirmation and Kong HTTP onboarding, wrong-school 422, strict typed request validation, student-review 403, pending-request/review 409, rejection without grant, approval with one audited exact-school override, cross-campus derived hierarchy, unapproved-third-school rejection, NULL mapping freedom, private lists and public OpenAPI. Unique synthetic accounts/catalogue/support/audit evidence retained.
- Phase issues: none. Existing production TLS/key rotation, AV freshness, future client confirmation, abandoned upload lifecycle, configurable search weights, MinIO advisory and load/recovery gates remain separate. Next: teammate review of this phase commit; no push/merge or hosted application authorized.

## Frontend developer handoff refresh - 29 November 2026
- Branch: docs/handoff-refresh, clean start from a9c9f8a; compared all changes since handoff425c6fd. User authorized a phase-only conventional commit; no push or merge.
- Refreshed runtime OpenAPI/Swagger descriptions, generated YAML,112-request Postman collection and API guide for school locks and school_change. Added named school/batch/feedback and approve/reject examples; Postman intake uses schoolId. Documented NULL/inactive mappings, private fields, existing-profile intake, duplicate/stale reviews, exact-domain approval and explicit follow-up programme selection.
- Validation: pinned local OpenAPI3.1 parser with external resolution disabled, generated-artifact parity, all body/named examples against runtime Zod and endpoint/SRS inventory passed. Added standalone checks for own/public field separation, transfer examples/errors and Swagger live-spec/offline settings. Sibling contracts retained and updated.
- API passed on Node24.22.3: lint, strict typecheck, docs:generate/docs:validate,373 tests with24 opt-in SQL/storage tests skipped, npm run build and credential-free standalone110-operation/Swagger/CSP/gzip/404/405/private-route smoke. Coverage77.90% statements,67.36% branches,74.04% functions,83.05% lines, all above60%.
- All three Go modules passed sequential GOWORK=off go build ./... && go vet ./... && go test ./... with two-process compilation. No Go source changed. docker image prune -f completed (0B reclaimed); no image rebuild, volume pruning or running-stack reconfiguration.
- All16 migrations unchanged; no dependency, env key, database or hosted/remote service changes. Submitted SRS originals remain unavailable; retained approved endpoint requirement IDs. Existing production/load/recovery release gates remain separate; this docs phase has no new blocker.
- Next: teammate review; rebuild Next locally to adopt the refreshed Swagger examples. Live stack acceptance was not rerun in this documentation phase.

## Admin runtime settings - 6 December 2026

- Forward migration 20261206000100 registers 59 typed settings with descriptions, defaults and bounds. The administrator-checked write records the actor, reason and value change in the immutable audit log and emits a durable settings event. The existing quota, report threshold, escalation and academic rollover SQL reads a transactionally updated compatibility row.
- The API applies live upload policy, new URL lifetimes, verification age, per-role rates, pagination and search settings. The scanner and notification worker reload policy snapshots on the settings event. Next caches its snapshot in Redis for ten seconds, and both workers use a ten-second refresh bound. Password, signature, malware, exact-hash and clean-file checks are mandatory.
- Audited term and offering corrections close the remaining catalogue write gaps. Offerings can be inspected with inactive choices by administrators. OpenAPI, Swagger and Postman describe 114 operations.
- Verified the official Auth schema with all 17 migrations, exact checksums, repeat application and closed browser grants. The API passed 411 tests with restricted-role PostgreSQL and real local Redis/NATS, with 93.64% statement, 89.32% branch, 88.07% function and 94.54% line coverage. The separate real MinIO test, lint, typecheck, production build, standalone smoke and eight offline infrastructure tests passed.
- All three Go modules passed sequential build, vet, tests and race checks. Unit statement coverage is 84.5% shared, 79.2% scanner and 77.4% notification. Worker PostgreSQL/NATS integrations passed at 81.1% and 79.3%. Dangling Docker images were pruned.
- Verified with disposable local services. Acceptance through rebuilt Compose containers, representative load and recovery remain deployment checks.

## Content checks - 6 December 2026

- Migration 20261206000200 adds revision scores, a restricted worker role and a fenced content job. File-check success queues the content job and keeps the resource private. Content checks apply administrator-managed thresholds and place successful checks into the existing reviewer queue. Flagged uploads await approval or rejection. Published title or description edits enter the same gate.
- Verified 18 migration checksums and idempotent replay with disposable local GoTrue and PostgreSQL. SQL checks cover grants, deduplication, expired leases, threshold boundaries, scoped review and failed retry recovery. All three Go modules passed build, vet and tests. Disposable Go integrations passed at 80.9% file worker and 79.4% notification worker coverage.
- The default local provider uses checksum-pinned Detoxify BERT and Falconsai ViT ONNX exports. Both thresholds default to 0.85. The worker renders checked PDFs, uses read-only clean storage and exposes private health and metrics. Held uploads require moderator approval or rejection. Rejection retains the objects.
- Local Compose verification used a synthetic checked PDF. JetStream delivered the outbox event and the worker scored its extracted text and three rendered pages, held it outside search, and retained the object after rejection. Storage write, delete and quarantine reads were denied. The production and test images built with dangling image pruning.
- Next lint, typecheck, OpenAPI/Postman parity, production build and standalone smoke passed. Restricted-role tests passed 411 cases with 93.64% statement coverage. The separate MinIO SDK test passed. The Python worker passed 13 offline tests, including both packaged models and mocked Azure, at 76% coverage. Nine infrastructure unit tests passed.
- Roman Urdu detection and production threshold calibration remain limitations. Azure was exercised with mocked responses. Full Kong acceptance and production load verification were outside this phase’s disposable checks.

## Azure AKS delivery - 6 December 2026

- On `docs/handoff-refresh`, added Kustomize base, AKS and local overlays, a protected ACR release workflow, in-cluster TLS and the Azure setup and operations runbook. Kong serves the API and signed object paths on separate hosts. The AKS overlay adds issuer and ingress rules, HPAs, three JetStream scalers and nightly Blob snapshots with seven-day lifecycle expiry.
- Migration `20261206000300` adds the native Supabase PostgreSQL signup hook. It reuses the active-domain check so hosted Auth can enforce the rule while the signed HTTP route stays private. All 18 earlier migration files are unchanged.
- Kubernetes validation passed for 245 rendered resources and templates with strict Kubernetes 1.34, cert-manager and KEDA schemas. Workflow validation and 10 infrastructure tests passed. Disposable Docker verified Redis and NATS TLS, replayable MinIO bucket setup, Kong RS256 checks and signed PUT/GET with bound upload size and MIME type, anonymous/quarantine denial and the backup identity's read-only permissions. The ClamAV TCP probe passed at 1.03 GiB under its 2150 MiB limit.
- Official local Auth and PostgreSQL replayed all 19 migrations and passed signup hook access cases. Next production build, lint, typecheck, 383 unit tests and standalone smoke passed. API statement/branch coverage was 77.23%/66.11%. Go build, vet, tests and race coverage passed in all three modules (84.5% shared package, 79.2% file worker, 77.4% notification worker). Content worker passed 13 tests at 76% coverage.
- No Azure deployment, hosted database change or full Kubernetes runtime test was performed. First rollout still needs DNS and certificate issuance, hosted Auth/SMTP, Cilium policy enforcement, autoscaling and Blob backup/restore verification. The runbook records the Azure for Students system-pool size and quota requirements.

## Rebuilt Compose integration - 6 December 2026

- Rebuilt the Next production image and both Go worker images. Added a local Kong acceptance path for the live upload lifetime, extraction page limit, content thresholds and rejection email subject. The new cases use synthetic files and preserve moderator approval for publication.
- Recreated the 16 local Compose services with their volumes preserved. All long-running services reached healthy and all three setup jobs exited successfully. The retained database reports 19 applied migrations through 20261206000300 and 62 registered settings. The content worker image was rebuilt offline using the three verified packaged assets.
- The full Kong run passed 728 HTTP checks across all 112 public operations and blocked both private operations. Signed uploads, all seven formats, scanner rejection and four-attempt outage recovery passed. A clean PDF published after approval. Toxic extracted text scored 0.9917 and was held, then approved. The synthetic image scored 0.2719 at the temporary 0.20 threshold and was held, then rejected. The live rejection email used the updated subject and the test restored the settings.
- Disposable Auth and PostgreSQL passed migration checksum, replay, role and content workflow checks. Python passed 13 worker tests at 76% coverage and 10 infrastructure tests at 79% across the initializer, preflight and Kong renderer. OpenAPI and Postman validation passed.
- The focused school-lock and gateway checks passed, including Redis outage and recovery. The shared Go integration runner now covers its database outbox and broker tests with the race detector. All three modules passed build, vet, unit and integration tests. Integration statement coverage was 90.3% shared, 81.1% file check and 79.3% notification.
- The combined API suite passed all 412 tests with restricted-role PostgreSQL and live Redis, NATS and MinIO. Coverage reached 93.83% statements, 89.32% branches, 88.27% functions and 94.73% lines. Lint, typecheck, production build and standalone smoke passed.
- Verified all seven temporarily changed settings returned to their original defaults. Production image score calibration and representative load remain open verification items.

## Frontend developer handoff refresh - 6 December 2026

- Regenerated OpenAPI 3.1 and Postman for 114 canonical operations and 116 collection requests. Live Swagger shares the settings, held-content and review examples. The guide documents typed settings, domain administration, content rechecks, reviewer scope and escalation, and configurable search.
- Updated the root README and regenerated the standalone architecture document with five inline diagrams and the 114-operation index. Offline Chromium verified navigation, mobile overflow, and light/dark selection and persistence.
- API validation, lint, typecheck, production build and standalone Swagger smoke passed. Coverage was 77.29% statements, 66.32% branches, 73.20% functions and 82.27% lines, with 383 passing tests and 29 opt-in integration tests skipped.
- Scope uses the verified schema through 20261206000300. The documentation refresh requires no database change. The rebuilt Compose acceptance evidence above still applies to the business flows. First AKS rollout, production threshold calibration, representative load and recovery verification remain open.
- Sequential Go build, vet and unit tests passed in the shared package, file-check worker and notification worker. Dangling image pruning reclaimed 0 bytes. Compose acceptance was not repeated in this phase. Next: teammate review of the handoff before the first AKS rollout.

## Hosted Supabase runtime Auth compatibility

- Added forward migration `20261206000400`. The API and notification worker read a bounded identity projection through `app_private.auth_user(uuid)`. The active-student SQL helper uses the same lookup under its existing invoker permissions. The new migration reuses existing roles and applies no grants on the managed Auth schema.
- Retained the earlier migration checksums. The hosted runbook documents the historical Auth schema grant warning and the deployment order. API and worker integration runners revoke runtime Auth schema usage before executing their suites.
- The local Compose database reproduced SQLSTATE `42501` for the former direct read with all four runtime roles denied Auth schema usage. Migration `20261206000400` then applied successfully. The real GoTrue permission test passed for confirmed, unconfirmed and missing IDs, lookup owner and ACL checks, and denial of direct reads.
- The rebuilt Next API and notification images passed 785 local Kong checks across all 112 public operations, with both private operations blocked. The run covered real Auth and profile onboarding, support and admin listings, signed uploads, scanner recovery, content review, inbox delivery, decision email and an idempotent digest. It used a temporary 15-second upload URL lifetime.
- Next production build, lint, typecheck, standalone smoke and all 412 API tests passed with restricted PostgreSQL and real Redis, NATS and MinIO. Coverage was 93.85% statements, 89.38% branches, 88.27% functions and 94.75% lines.
- All three Go modules passed build, vet, unit, race and integration tests. Integration statement coverage was 90.3% shared, 81.0% file check and 79.4% notification. The content worker passed 13 tests at 76% coverage. The 10 infrastructure tests, real GoTrue replay of all 20 checksummed migrations, and focused school-lock flow also passed.
- Local Compose remains healthy with Auth schema usage revoked from all four runtime roles. Verified the original upload lifetime and digest schedule were restored. Hosted rollout remains pending. Apply the forward migration before releasing the updated API and notification worker.

## Auth email flows - 7 December 2026

- Added password reset, verified email change, reauthentication and password update. Signup resend and recovery requests return generic acceptance before delivery. The shared client callback supports all five provider link types. Invite and magic-link issuance have no application route.
- Forward migration `20261206000500` enforces the active allowed domain and the school lock during the email change, including inside GoTrue. The API checks the current Auth session so revocation takes effect before the old JWT expires. Earlier migrations are unchanged.
- The local Compose Auth email test passed through Kong, GoTrue and Mailpit, including invalid and reused proofs, known and unknown reset requests, old access and refresh denial, both inbox confirmations and reauthentication. Supabase-issued invite and magic-link callbacks were also verified from Mailpit. The SQL policy test passed against the real local Auth schema. Hosted rollout remains pending.
- Verified all 21 migration checksums and replay on local Compose. Rebuilt the slim Next image and reran the email flows against it, including replay of the first email confirmation. The temporary auth rate was restored.
- API lint, typecheck, OpenAPI and Postman validation, production build, standalone smoke and 432 tests with restricted-role PostgreSQL passed. Statement coverage was 93.55% and branch coverage was 89.40%. The separate live storage test was skipped.
- All three Go modules passed sequential build, vet and tests at 84.5% shared, 79.1% file-check and 77.4% notification statement coverage. Ten infrastructure tests and the local Kubernetes render passed. Docker image pruning completed with volumes preserved.

## Supabase signing keys

- Next requires a protected JWT key ID in JWKS mode and defaults to ES256, with RS256 available through an explicit allowlist. It caches public keys and refreshes on unknown key IDs after a short cooldown. Issuer, audience and live session checks still apply.
- The AKS Kong init container loads public JWKS keys over HTTPS. Both production verifiers reject HS256, while local GoTrue, Kong and Next use the local HS256 secret. The AKS runbook records the existing P-256 key and the Kong rollout steps for rotation.
- The slim renderer image built and both Kubernetes overlays rendered and passed strict schema validation. A disposable Kong 3.9.1 instance with a local HTTPS JWKS accepted ES256 and opted-in RS256. Wrong or missing key IDs, expired tokens, invalid signatures and HS256 returned 401.
- Next passed lint, typecheck, the production build, standalone smoke and 410 unit tests at 77.82% statement coverage and 67.60% branch coverage. The 29 opt-in integration tests were skipped. All three Go modules passed build, vet and tests with race coverage of 84.5% shared, 79.2% file check and 77.3% notification. Twelve infrastructure tests passed.
- Rebuilt the slim API image and verified local GoTrue signup, Mailpit confirmation, login, refresh, protected requests and revocation through Kong. Docker image pruning completed. The release uses the existing migration series through `20261206000500`. Hosted AKS deployment and signing-key rotation still need a rehearsal.

## Scheduled database backups

- REL2 now has a nightly AKS PostgreSQL backup at 20:00 UTC. One read-only snapshot covers `public`, `app_private`, durable `auth.users` rows and verification counts. The job uses the session pooler on port 5432 with hostname verification and a private `postgres-backups` Blob container with seven-day active retention.
- The restore uses the 21 existing migrations through `20261206000500` to prepare the target, rebuilds email identities, revalidates foreign keys and compares every application and Auth user table count before committing. No migrations changed.
- The local Compose round trip passed for 46 tables and 57 Auth users. A bad manifest count rolled back, a populated target was refused, and a TLS hostname mismatch failed while the matching hostname produced the same restored data counts and Auth export.
- Base, AKS, local and template resources passed strict Kubernetes schema validation. All three Go modules passed build, vet and tests. Next production build passed under Node 24.
- Azure upload, alert delivery and the first hosted restore remain to be verified at rollout. See [AKS monitoring](docs/deploy/AZURE_AKS.md#9-monitor-and-verify-backups) and the [quarterly restore runbook](docs/deploy/RESTORE.md).

## Web client accessibility and local setup - 12 December 2026

- The student client uses the shared navigation and page landmarks on all six routes. The local API and authentication gates remain in place.
- Added a local demo catalogue seed. It supplies the H-12 campus, SEECS and Software Engineering prerequisites on a fresh schema. The seed replayed twice with identical counts in temporary tables and succeeded against the local schema inside a rolled-back transaction. No migrations changed.
- On local Kong, the production client passed 75 axe scans, 921 manual and scripted checks, and 45 photo contrast measurements across desktop, tablet and phone. No axe violations remained. Lint, typecheck, production build and all 15 web tests passed.
- Follow-up checks found that long resource text overflowed on phones and tablets, the drawer's Download action scrolled without moving focus, and the profile tracker used page-level headings. Text now wraps, keyboard focus follows the Download action, and tracker headings nest under the upload title.
- Verified the follow-up against local Kong using the student account. It passed 101 axe scans, 1,251 browser checks, 20 targeted follow-up checks and 56 photo contrast measurements across four widths, including 360 px for USE1. Lint, typecheck, production build and all 15 web tests passed again.
- The standalone Docker image built using the local npm cache after the registry stalled. Chromium loaded the homepage photo and the sign-up domain list through local Kong. The web servers were stopped after testing.
- Next action is teammate review on the web client branch.

## Microsoft sign-in - 12 December 2026

- On `build/auth`, added public Azure OAuth start and PKCE callback routes and the web sign-in button on both tabs. The callback uses existing session storage conventions and routes students through the existing profile form.
- The HTTP signup hook is blocked at Kong. The hosted runbook specifies the native PostgreSQL hook, whose dashboard enablement remains unverified. Registration and either hook leave academic profile creation to `PUT /me/profile`.
- Forward migration `20261212000100` reads provider-owned identity data through a restricted helper. The callback and protected requests check the NUST tenant, verified matching email and exact active allowed domain. The school lock uses the same verification projection when Azure verification supplies the only proof.
- The official GoTrue schema passed migration replay and checksum checks for all 22 migrations. The new SQL test passed tenant, email binding, active domain, fallback verification and school-lock cases. All 12 infrastructure tests passed.
- API lint, typecheck, production build, standalone smoke and OpenAPI/Postman generation passed. The restricted-role run passed 457 tests at 93.50% statement coverage, and the remaining live MinIO test passed separately. The web passed lint, typecheck, production build and all 15 tests.
- Chromium passed both auth tabs, visible keyboard focus and cancellation at 1440 and 390 px. The demo student signed in through local Kong. Mocked Microsoft callbacks covered PKCE, profile completion and the saved destination. The locked web listener stopped after testing.
- Next action is the hosted acceptance in the AKS runbook after applying the migration and deploying API, Kong and web changes. The local stack lacks Azure. The hosted flow, full Compose SRS scenario and Go suites were outside this phase's verification.

## Student archive follow-up - 12 December 2026

- Wired course pages and follows, signed previews, related resources, keyboard search suggestions, catalogue requests, public profiles, draft editing and deletion, notification controls, and school change requests into the existing web client.
- Catalogue request creation uses the existing catalogue route. Offering requests include the course and term in an instructor request because the API has no offering request kind. No migrations changed.
- Verified the production build against local Kong and MinIO using Chromium and the demo accounts. A draft was opened and submitted with a PDF, the moderator requested changes, and the student submitted replacement PNG and ZIP files on a new revision. The published image preview loaded, the ZIP downloaded, and signed downloads matched stored SHA-256 hashes.
- Verified keyboard suggestions, related resources, course follows, catalogue request statuses, public profile visibility, inline draft deletion, notification preferences, unread counts, and mark-all-read. A synthetic account on a mapped domain exercised the real school lock and support request.
- Lint, typecheck, production build and 19 Vitest tests passed. Chromium passed 21 WCAG A/AA axe scans and overflow checks at 1440, 820 and 390 px. The test server was stopped. Next action is teammate review.

## Staff web client implementation - 12 December 2026

- Added the role-gated review and administration routes to the existing web client. The client reads roles from /me/profile and uses the existing authenticated request and refresh flow.
- Moderation review uses the scoped API and supports reported resource lookup by ID. The pending queue API lacks programme and status filters, totals, and a moderator hidden or reports list. The client filters pending results using catalogue membership where needed. The signed reviewer endpoint supports clean pending PDFs and images.
- Administration covers catalogue entries and links, offering merges, domains, users and scopes, support, escalations, hidden resources, audit logs, settings and no-result searches. Destructive actions use inline confirmation. No migrations changed.
- Lint, typecheck, the production build and all 25 web tests passed. Local Chromium covered 22 staff screens at 1440, 820 and 390 px with no axe WCAG A/AA violations in those scans. Guest redirects, student denial, drawer focus and mobile navigation passed.
- Local browser tests verified approval, changes requested, self-approval denial, signed PDF preview, catalogue creation and deactivation, both catalogue review stages, support review, report lookup, hide and restore, audit filtering, settings restoration and user suspension, role and scope changes. Hamza received the administrator role through local SQL. The throwaway user ended active with only the student role. The web server was stopped.
- Backend follow-up remains for scoped report and hidden-resource lists and signed downloads for pending files outside the supported preview formats.

## NUST catalogue and local demo documents - 12 December 2026

- Added replayable catalogue data under `database/seed/`. The local NUST catalogue contains 8 campuses, 27 institutions, 58 programmes (55 active), 3,507 courses, 4,428 programme-course links and 212 offerings. The completed pass added official curricula that were previously unreachable. NIPCONS kept its school ID at its own Rawalpindi campus.
- All 23 verified domains are active. NICE and IGIS use SCEE for their school locks. The two university-wide domains have no school lock. Every institution has at least three distinct seeded offerings in each of Spring and Fall 2026.
- Two local replays and two isolated fresh-seed replays produced identical full-row hashes across 13 catalogue tables within each pair. Verified all five requested listings through Kong. The Bachelor of Military Art and Science remains listed without course links because its public curriculum and departmental scheme name no courses. See the [seed notes](database/seed/README.md).
- Published all 30 original two-page PDFs from 10 schools and five resource types through local Kong, signed uploads, file and content checks, and moderator approval. The loader replay confirmed publication and search for all 30, including each PDF's hash. Temporary upload settings and moderator scopes were restored after the initial load.
- The already applied migrations through `20261206000500` were sufficient. No migrations changed. Add Military Art and Science course links when NUST publishes the course list.

## Profile avatars - 12 December 2026

- Owner approved profile pictures and the schema change. Branch feat/avatar-upload. Migration `20261212000200_add_profile_avatars` adds nullable `avatar_object_key`, `avatar_content_type` and `avatar_updated_at` to `public.profiles`, set together. A CHECK requires the key `<profile id>/<uuid>` with the row's own id as prefix and limits the type to JPEG, PNG and WebP. The content type column is an addition to the requested two columns: signed reads need the stored type without a storage HEAD per view. Existing table grants cover the columns; no grant or RLS change. The migration is idempotent and was applied twice to the local Compose database only.
- New operations: POST /me/avatar/upload-url, PUT /me/avatar and DELETE /me/avatar (guard Verified, profile required). Bytes go straight to quarantine through a bound SigV4 PUT of at most 10 minutes and 2 MiB. Set copies the checked bytes into the private avatar bucket with an ETag precondition, sniffs magic bytes on that immutable copy, then records the key under the account lock. The quarantine source and previous avatar are deleted after commit, best effort. MyProfile and PublicProfile return `avatar_url`, a signed inline GET of at most 300 seconds, or null. Resource lists and uploader fields carry no avatar. Upload-URL and set use the signing rate bucket.
- Verified: frontend lint, typecheck and 478 unit tests (79.2% statements, 70.3% branches); disposable PostgreSQL integration (29 tests, including CHECK enforcement and profile signing); disposable MinIO live test (bound PUT, conditional copy into the avatar bucket, nothing written to resources, a late PUT cannot change the promoted copy, anonymous read denied, signed inline GET with image/png). OpenAPI, Postman and API guide regenerated. Web client gained `avatarUploadURL`, `setAvatar`, `removeAvatar` and `uploadAvatar`; web typecheck, lint and 29 tests passed.
- Not verified: the flow through local Kong and the running next-api, which still runs the previous image. No UI wiring yet; the web redesign branch will add it.
- Lead decision: no PutObject on the clean bucket. Avatars now live in a separate private bucket, `STORAGE_AVATAR_BUCKET` (default `avatars`). `infra/minio/init.sh` creates it with no anonymous access and grants the next-api identity Get, Put and Delete on `avatars/*` only; scanner and content-check get nothing; the backup reader and AKS backup script include it. Kong `storage-get` also matches `/avatars/<uuid>/<uuid>`. Compose, `.env.example`, preflight and both AKS ConfigMaps carry the setting. A throwaway MinIO run of the real init script confirmed: API can copy quarantine to avatars and cannot write or copy into resources; the avatars bucket is private. AKS steps are in docs/deploy/AZURE_AKS.md (rebuild minio-init, next-api and kong-config; complete `minio-init-$RELEASE_SHA`). The readiness probe does not check the avatar bucket.
- Follow-ups: avatar image moderation through the content-check worker; a sweeper for abandoned avatar uploads in quarantine (no session row is kept, a late PUT on a still-valid URL can recreate a deleted source object, and avatar keys share the resource key shape, so a prefix lifecycle rule cannot target them); optional per-user hourly cap on avatar uploads beyond the signing rate limit.

## Web redesign and dashboard stats - 12 December 2026

- Added GET /me/dashboard-stats (Student guard, read-only, parameterised, scoped to the signed-in user): this week's per-day new files in followed courses, downloads, bookmarks and own actions, previous week totals, a 7x24 new-files grid, latest 8 new files, upload counts, followed courses and streak. No schema change. Contracts, validation, manifest, OpenAPI, Postman and API guide updated; dashboard-stats, contracts and api-handoff tests pass (16).
- Web client redesign of the user-facing pages (home, dashboard, browse, course, upload, notifications, settings, profile, public profile, sign in, verify, 404 and error). Admin and moderator review pages follow in a separate PR.
- Local dev only: `DevDemoSession` signs in a demo account when `.env.development.local` holds demo credentials (ignored by git); production builds never read that file.
- Deploy dependency: migration `20261212000200_add_profile_avatars` must be applied to the hosted database before this web and API release, because profile queries read the avatar columns.

## Custom roles - 12 December 2026

- Owner-approved scope, branch feat/roles. Migration `20261212000300_custom_roles` (additive, idempotent, amended in place before any hosted apply) adds `roles.name`, `roles.is_system` and timestamps, replaces the three-code CHECK with a slug format check, and adds `public.role_permissions(role_code, module, can_view, can_edit, can_remove)` for browse, upload, review, catalogue, users and settings. `app_private.has_role` keeps its signature: moderator is also true for a custom role with review view or edit, administrator for a custom role with any catalogue, users or settings flag. Moderator scopes may now belong to the built-in moderator or to a held custom role with review view or edit (trigger check; the holding-role foreign key still drops scopes on revoke). Grants follow the runtime pattern.
- Operations: GET and POST /admin/roles, PATCH and DELETE /admin/roles/{code}, GET /admin/roles/{code}/users and GET /me/permissions. Codes are slugs of the name; built-in roles return 409 role_locked; a held role returns 409 role_in_use; writes need a reason and are audited as entity_type `role`. grantRole and revokeRole accept any code except student. Inventory: 130 operations.
- Decisions: one central check, `customRoleCheck` in `frontend/src/lib/auth.ts`, runs in `apiRoute` after the guard. Built-in administrators, plain students and scoped built-in moderators are unchanged. For a custom-role holder, admin and review routes map to their module and student routes map by operation to browse or upload (GET view, DELETE remove, other methods edit, signed download is view); a missing flag returns 403. Once a student holds any custom role, browse and upload come only from the OR of the custom roles. Profile, notifications, settings, auth, reference lists and dashboard stats stay open. Role definitions and role grants stay with built-in administrators so a custom role cannot raise itself. Custom review holders with scopes get the same resource and catalogue queues as moderators.
- Web: Roles section under People (list, built-in lock marker, counts, holders panel with Remove, editor drawer with the 6 x 3 toggle grid, read-only built-ins). The client reads GET /me/permissions once with the session (falls back to built-in roles on an older API) and uses it for the header, route guards, admin tabs, upload and bookmark controls and the scopes editor. Screenshots in `deliverables/ui-redesign/pages/roles-*.png`, including a custom-role user.
- Verified: migration applied twice to the local Compose database only; `supabase/tests/custom_roles.sql` (has_role, scope holder rules, cascades, checks) passed there in a rolled-back transaction and in a fresh disposable PostgreSQL replay. API typecheck, lint, 535 unit tests, OpenAPI/Postman regeneration, the integration suite as `nustverse_api` (29) and infra tests (12) passed. Web typecheck, lint and tests passed.
- Not verified: the standalone smoke build, the flow through local Kong and next-api (the running image predates these endpoints) and the hosted database. Known limit: a custom admin-module role passes database helpers that check for administrator, so the API check is the only fence there.
- Deploy dependency: apply `20261212000300` before releasing the API, because actor loading reads `roles.is_system` and `role_permissions`.

## Student tags and filter clean-up - 12 December 2026

- Branch feat/filters-tags. Migration `20261212000400_student_tags` (additive, idempotent) adds nullable `tags.created_by uuid` referencing `profiles(id)` with ON DELETE SET NULL and a partial index. Existing table grants cover the column; no RLS change. Applied twice to the local Compose database (second run skipped cleanly). Not applied to the hosted database.
- New `POST /api/v1/tags` (createTag, Student): create-or-return by normalised name through the existing unique `lower(name)` index; deactivated tags return 409 `tag_inactive`; 20 creations per student per hour through the Redis limiter. Endpoint inventory is now 130 (ENDPOINTS, OpenAPI, Postman, API guide, smoke, contracts and Kong policy tests updated).
- Web: upload form "Add a tag" input (max five tags in total, created on submit); shared `CourseCombobox` with search, clear and viewport-aware panel now also drives the browse course filter; `courseLabel` hides placeholder codes (`NO-CODE-*` and code tails that repeat the title) behind "No code"; repeated programme names in filter menus get " · school, campus"; staff filter toolbars show a "Clear" button when a filter is not at its default.
- Deploy dependency: apply `20261212000400_student_tags` before the API release that writes `tags.created_by`.

## Dashboard week history - 12 December 2026

- GET /me/dashboard-stats takes an optional `weeks_ago` query (0 to 8, default 0; anything else is 400) and echoes it. `days`, `previous_week` (the week before the selected one), `new_files_by_hour` and `new_files` shift back by that many weeks; `today`, `uploads`, `followed_courses` and `streak_days` stay current. The value is bound as a query parameter, never interpolated. No schema change, no endpoint count change (130).
- Web: the dark "New this week" card has older and newer arrows (newer off at 0, older off at 8). Older weeks show "Week of 30 Nov" there and on the Downloads, Activity and map cards. Changing week refetches only the stats and dims the previous week until the new one arrives; the banner count and streak strip keep showing the current week. The dev sample fallback ignores weeks_ago.
- Verified: API typecheck, lint, dashboard-stats (weeks_ago 0, 3 and a rejected 9), contracts and api-handoff tests, routes and custom-roles tests; OpenAPI and Postman regenerated. Web typecheck, lint and tests passed. Not verified: the page in a browser against a live API.

## Merge of feat/filters-tags into feat/roles - 12 December 2026

- Both branches grew the inventory from 129 by one operation each (getMyPermissions and createTag), so the merged inventory is 131 operations and 137 Postman requests. The "130" figures in the two sections above are per-branch and superseded. ENDPOINTS, OpenAPI, Postman, API guide, smoke, contracts and Kong policy tests now assert 131.
- Migrations `20261212000300_custom_roles` and `20261212000400_student_tags` are independent; apply both before the merged API release.

## Browse school links, search totals and upload school lock - 12 December 2026

- Migration `20261212000500_search_match_total` recreates `app_private.search_resources` with an extra `match_total bigint` column (`count(*) OVER ()` before LIMIT/OFFSET); EXECUTE stays with `nustverse_api` only. `GET /search` now fills `pagination.total` and derives `has_more` from it, replacing the look-ahead query; a page past the end has no total. Applied locally with a ledger row (the compose `db-migrate` run stops on a pre-existing checksum drift of `20261206000100`, edited in git after it was applied locally). The hosted database needs this migration before the API release.
- Upload school lock: `assertUploadSchool` in createDraft, updateDraft (when `offering_id` is sent) and submitResource returns 403 `school_locked` when a student whose verified email domain maps to a school picks another school's offering without an approved school change. Central domains and built-in administrators and moderators are not locked. The profile already exposes `locked_school_id` and `approved_school_ids`, so no contract change.
- Web: Schools page links use the abbreviation (`/browse?school=SEECS`); Browse resolves `school` as an id or a case-insensitive abbreviation against the loaded schools and replaces an unknown value with `school=all`, so stale ids from another database no longer filter everything out. Numbered pagination ("Showing 1 to 20 of 37", "Page 1 of 2"). Course panel never opens empty and sits above the results card. "Supported by SEECS" removed. Upload form shows "Locked to your school email domain" when locked.
- Verified: API typecheck, lint, upload-school-lock, contracts, api-handoff, routes, features, domain-lock, workflow and student-tags tests, docs:validate (OpenAPI and Postman regenerated). Web typecheck, lint, all vitest. Local API rebuilt; Playwright: Schools to SEECS lists 10 files and later filters keep working, stale id becomes all schools (37 files), pagination, course panel, upload lock (mocked profile, both demo accounts are on the unlocked student.nust.edu.pk domain), signed-out return path.

## Tag visibility and database permission checks - 12 December 2026

- Owner decision: the upload tag list (`GET /catalogue/tags`, `listTags`) shows students only tags with `created_by` NULL (administrator or seeded) plus their own. Moderators, administrators and custom roles with catalogue view see every tag (`seesAllTags`). Resource detail and search still show every tag a resource carries.
- Migration `20261212000600_permission_checks` (0500 was taken by search_match_total) adds `app_private.has_permission(user_id, module, action)`: active student required; built-in administrator gets everything; others get the OR of their held roles' `role_permissions` rows. `has_role(uid,'administrator')` is now the built-in role only (the custom-role admin branch from 0300 is removed; the custom review branch for moderator stays). `patch_app_setting` checks settings edit, `review_support_request` users edit, and the pending_admin stage of `review_catalogue_request` catalogue edit. `review_resource` is unchanged and now treats only built-in administrators as administrators. No API code faked administrator; the shortcut was the SQL `has_role` branch.
- Still API-only: direct catalogue, user and settings table writes (`writeCatalogue`, suspend, role grants) run as `nustverse_api` with no session actor. The API still requires the built-in administrator for the pending_admin catalogue request stage, which is stricter than the database.
- Verified: migration applied twice to the local Compose database and recorded as `20261212000600 permission_checks`; `supabase/tests/custom_roles.sql` (catalogue editor approves a catalogue request but gets 42501 on settings and support requests; student fails all three; built-in administrator passes all three) passed rolled back locally and in the fresh replay of `scripts/test-api-core.sh` (API_TEST_ROLE=nustverse_api, 29 integration tests passed). API typecheck, lint, 555 unit tests (31 opt-in skipped), docs:validate; infra 12 tests; web typecheck and lint.

## Reported resources list for moderators - 12 December 2026

- New endpoint `GET /api/v1/moderation/reports` (`listReports`, guard Reviewer, MOD5 RES6). Lists published or hidden resources with at least one row in `public.resource_reports`. Same scope as the moderation queue: built-in administrator sees all, moderators and custom review roles need `app_private.can_moderate_course`; the caller's own uploads are excluded. Optional `programme_id` filters through `programme_courses`. Order: report count DESC, first report, resource id. Each item has course, `programme_names`, uploader, status, `report_count`, first/last report times and up to 3 latest reasons (stored JSON parsed in TS into category plus details cut to 200 characters; plain-text rows give details only).
- No migration. `resource_reports` has no resolved state, so "open" means the resource is still published or hidden. Moderators cannot dismiss reports on a published resource yet; that needs a later schema change (for example `resolved_at`). The query runs as `nustverse_api` with existing SELECT grants.
- Inventory is now 132 operations (contracts, smoke, infra Kong policy test, ENDPOINTS.md, Postman 138 requests). Kong `protected-api` already covers the path.
- Web: Review > Reports is now a scoped list (programme filter, Clear, one load feedback, Review action to `/review/{id}`); the resource ID box is gone.
- Verified: API typecheck, lint, all vitest, docs:validate (OpenAPI, Postman and API guide regenerated), new `tests/reports-queue.test.ts`, integration suite against a disposable database as `nustverse_api` (admin sees the hidden reported resource with 3 reasons, programme filter, moderator own-upload exclusion, student 403). Infra unittest and migration smoke. Web typecheck, lint, vitest. Clean build plus smoke. Local API rebuilt; one demo student report created through Kong; Playwright confirmed it on `/review/reports` as the demo admin.

## Dismissing reports - 12 December 2026

- Migration `20261212000700_report_resolution` adds nullable `resolved_at`, `resolved_by` and `resolution_reason` to `public.resource_reports`, a check that they are all set or all NULL, a partial index on open reports, and column UPDATE for `nustverse_api`. `app_private.hide_after_reports()` now counts only open reports, so one new report after a dismissal does not hide the resource again. No new table.
- New endpoint `POST /api/v1/moderation/reports/{resourceId}/dismiss` (`dismissReports`, Reviewer, reason of 3 to 500 characters). Same scope as `listReports`; own upload is 403, nothing open is 409 `invalid_state`. It audits `reports_dismissed` and leaves the resource status unchanged. `listReports` now returns only unresolved reports.
- A moderator `hidden` or `archived` decision resolves open reports in the same transaction. The automatic threshold hide leaves them open for a moderator.
- `reportResource` returns 403 `own_resource` when a student reports their own upload. The web app hides the report form on own files.
- Inventory is now 133 operations (Postman 139 requests). The reports list has a Dismiss action with a reason and confirmation.
- Applied twice to the local Compose database and recorded with its checksum. The hosted database needs `20261212000700` before the API that reads `resolved_at` is deployed.

## Upload status on the dashboard - 12 December 2026

- Web only, no API or schema change. The dashboard shows the five most recently updated uploads (`GET /me/resources`) under the banner with course, date and status. A row opens the same status tracker as Profile > My uploads. Reviewer feedback for rejected and changes-requested rows comes from `GET /resources/{id}/manage`. The list refreshes every 10 seconds while a file is processing.
- The student's catalogue requests (`GET /me/catalogue-requests`) sit in their own card, labelled as not files. The count rings are replaced by one line of totals.
- Review > Resource queue and the escalated list now say that the reader's own uploads are not listed. The catalogue request queue does not hide the reviewer's own requests, so it has no such line.
- Verified: web typecheck, lint and vitest. Playwright at 1440 and 390 wide with no sideways scroll.

## One account per student - 12 December 2026

- Owner decision: for students, the same prefix is the same person and the same account. `frontend/src/lib/student-email.ts` maps a student-pattern address on its own school domain to `<local>@student.nust.edu.pk`, the Microsoft sign-in address, for register, login, resend, password reset and email change. Staff, mismatched suffixes and abbreviations shared by two schools stay as typed.
- Register for an existing confirmed account ignores the typed password and mails a reset link to the student inbox. Register, resend and password reset return `email`, the inbox to open, derived from the typed address only. Login falls back to the typed address for older accounts.
- The school lock now covers student-pattern addresses on `student.nust.edu.pk`, with the same approved overrides. It is enforced in the API (profile, uploads, email change). No migration: the database triggers still cover mapped domains only, and `nustverse_api` is the only writer of profiles.
- Password sessions on accounts with a linked Azure identity now pass through `loadTokenActor`, the same as refresh.
- Not covered: existing duplicate accounts are not merged, and a student with only an older school-address account who signs up again gets a second, separate account.
- Verified: API typecheck, lint, vitest (603 passed, opt-in integration suites skipped), docs:validate; `scripts/test-api-core.sh` as `nustverse_api` (32 passed, including the Azure identity and suffix lock cases); infra unittest (12); web typecheck, lint, vitest (52). Local API rebuilt: `infra/tests/auth_flows.py` passed, plus a `seecs.edu.pk` sign-up through Kong and Mailpit (one Auth user after two sign-ups, both addresses sign in) and a browser check of the sign-up and reset text. Test users removed. Microsoft sign-in is not testable locally.
- Follow-up: Auth keeps the first password when an unconfirmed address signs up again, so someone can pre-register a student address and wait for the student to open the link. This existed before; it now also applies through the school address.

## Administrators can decide any open catalogue request - 12 December 2026

- Owner decision: a request whose programme has no moderator stayed in `pending_moderator` and nobody could act on it. Administrators now see every open request and can approve or reject it at either stage. Moderators keep the first stage for their programmes (send on, or reject).
- `20261212000800_admin_catalogue_review.sql` replaces `app_private.review_catalogue_request` only. No data, table or endpoint change. Apply it to the hosted database before deploying the API.
- Web: drafts in Profile and on the dashboard say they were not submitted and link to "Finish upload". The upload form names files that did not finish uploading.
- Verified: API typecheck, lint, vitest, docs:validate; `scripts/test-api-core.sh` (33 passed, including an unattended request decided by an administrator); web typecheck, lint, vitest; browser check of the request drawer and both draft messages, no sideways scroll at 390.

## Password chosen on the confirmation link - 12 December 2026

- Auth keeps the first password when an unconfirmed address signs up again, so someone could register a student's address with their own password and wait for the student to open the link. `POST /auth/register` now takes the email only and sends Auth a random password nobody sees. `POST /auth/verify` with type `signup` requires `password` and sets it, like recovery, which also replaces any password already on a pending account.
- Web: the sign-up form asks for name and email. The link page asks for the password.
- No migration and no new endpoint. The API and web must be deployed together.
- Verified: API typecheck, lint, vitest, docs:validate; web typecheck, lint, vitest; `infra/tests/auth_flows.py` against local Auth, including a password planted through the provider that stops working; browser sign-up, link and sign-in. `smoke.py` and `srs_flows.py` were updated but not run.

## Email goes to the typed address - 12 December 2026

- Owner decision, replacing the address mapping in "One account per student": register, resend and password reset mail exactly the address that was typed. Each address is its own Auth user with its own password. Once verified, a student's school address and student.nust.edu.pk address with the same name part open one NustVerse account.
- `20261212000900_student_sibling_accounts.sql` adds `app_private.student_addresses` and `app_private.student_account`. It changes no data. Apply it to the hosted database before deploying the API.
- `loadActor` opens the other address's account only when the signed-in address is verified and has no profile. An account with its own profile always stays itself. Suspension and the Microsoft policy are checked on the account that opens. Login accepts a password chosen on either address.
- A password reset from an address without a sign-in, for example after using Microsoft only, sends a signup link to that address. Changing the main address needs a session of the main address (409 `main_address_required`).
- Not covered: two addresses that already have separate profiles are not merged. A password reset signs out only the sessions of the address it was done on.
- Deploy order matters: every signed-in request calls `student_account`, so the API fails without the migration.
- Verified: API typecheck, lint, vitest, docs:validate; `scripts/test-api-core.sh` (34 passed); web typecheck, lint, vitest (53 passed); `infra/tests/auth_flows.py` through Kong, Auth and Mailpit; browser sign-up with a `seecs.edu.pk` address. Microsoft sign-in is not testable locally. `smoke.py` and `srs_flows.py --catalogue-sharing-only` passed sign-up, link and sign-in, then stopped at the profile step because the synthetic catalogue is no longer in this local database.

## Administrators can restore archived resources - 12 December 2026

- Owner decision: archiving must be reversible. An administrator who is not the uploader can now restore an archived resource, the same rule as for a hidden one. Archived still cannot become hidden.
- `20261212001000_restore_archived_resources.sql` replaces `resource_state_guard` and `review_resource`. It changes no data. Apply it to the hosted database before deploying.
- `GET /admin/resources/hidden` and the `hidden_resources` count now include archived resources. The web page is called "Hidden and archived" and shows the status.
- A restore returns 409 `conflict` when the same file was uploaded again since; the page says to archive or remove the newer copy first.
- Verified: API typecheck, lint, vitest, docs:validate; `scripts/test-api-core.sh` (34 passed, including archive, refused restore by the uploader, and restore); web typecheck, lint, vitest (62 passed); browser archive and restore. The 409 message was not seen in a browser.

## Approving a catalogue request adds the entry - 13 December 2026

- Approving used to need an entry that already existed, so a request for a missing instructor could not be approved from the request. `POST /catalogue/requests/{id}/review` now accepts `new_entry` instead of `resolved_id` and adds the course, instructor, term or type in the same transaction. Instructors are linked to the programme's school and courses to the programme.
- A reason is required for a rejection only.
- Web: "Add as a new instructor" is the default, with the requested name filled in. An entry with the same name or course code is selected first when it exists.
- No migration.
- Web: side panels close when the area outside them is clicked, and a whole row opens its item in Browse, My uploads, Bookmarks and the staff lists.

## Email address choice, request notifications and decision history - 13 December 2026

- `20261213000100_notification_address.sql` adds `notification_preferences.email_to`, `app_private.account_addresses` and `app_private.notification_email`. A student picks which of their verified NUST addresses receives email. Without a choice it goes to the account's own address, as before.
- `20261213000200_request_decision_notifications.sql` adds triggers that write an inbox notification when a support or catalogue request is approved or rejected. The event is stored as delivered because the relay carries resource events only. Requests decided before this migration get no notification.
- `GET` and `PUT /me/notification-preferences` return `email_to` and `addresses`. `PUT` accepts `email_to`.
- `GET /catalogue/requests/queue` now also returns approved and rejected requests: all of them for administrators, those in scope for moderators. Waiting requests come first. Both request lists return `reviewer_name`, and audit logs return `entity_name`.
- Web: Settings lists both addresses and where email goes. The profile Requests tab also lists support requests. Admin request lists show decided requests with who decided and when.
- Deploy order matters: the notification worker calls `notification_email` for every resource event. Apply both migrations to the hosted database before deploying.

## One browser at a time - 13 December 2026

- Owner decision: a new sign-in ends the student's older sessions, on either of their addresses. The newest sign-in wins. Signing in on a phone also signs the laptop out.
- `20261213000300_one_session_per_student.sql` adds `app_private.end_other_sessions`. The API calls it after a password sign-in, a Microsoft sign-in and an email link that opens a session. Every request already checks that its session still exists, so the older browser is refused at once. Apply the migration before deploying, or sign-in fails.
- Web: the header checks the unread count every 10 seconds while the page is visible, which also keeps the badge current. When the server has ended the session, the page opens sign in and says why. A lost connection, a rate limit or a server error during a token refresh no longer signs the user out.
- Email links: Auth used the link before it refused a weak password, so the student saw a vague error and then an expired link. `POST /auth/verify` now returns the session with `password_refused`, and the page sets another password with it. The page names what the password is missing, asks for it twice, and no longer shows the menu of whoever is signed in. The hosted Auth password rule is stricter than the local one (letters and digits), so the page asks for a capital letter, a small letter, a number and a symbol.
- Changing a password also ends older sessions on the student's other address.

## Final decision on catalogue requests - 13 December 2026

- Reported by Hanzila: a student who is also a moderator could reject an instructor request. CAT5 gives the final decision to an administrator.
- `20261213000400_catalogue_final_decision.sql`: a moderator can only send another student's request to an administrator. Moderators can no longer reject a request or handle their own. This covers every request type. The API and the review screen follow the same rule.

## Two administrators on one entry, and abuse in Urdu and Punjabi - 13 December 2026

- Catalogue entries, terms, offerings, roles, settings and review scopes: the form sends the values it opened with in `expected`. If someone changed them since, the API saves nothing and returns `409 stale_edit`. Admin writes already run one at a time, so no save can slip in between. No migration. `expected` is optional, so older clients keep working.
- Content check: the text model only knows English. Roman Urdu abuse scored 0.149 and Urdu script 0.001 against a limit of 0.85. `abuse.py` adds a word list for Roman Urdu, Punjabi and Urdu script; a match scores 1.0 and holds the file for a moderator. Words with an ordinary meaning are left out.
- The upload progress screen now lists the content check. When it holds a file the uploader sees what was found (`content_flags` on the contribution: `text`, `image`), that nobody else can see it, and what happens next. The reviewer sees each finding with its score and limit.
- Not covered: pictures inside DOCX, PPTX, XLSX and ZIP files, and text inside photos.

## Flagged accounts and suspension requests - 13 December 2026

- Owner and lead decision: too many held uploads or reports flag the account, a moderator asks for a suspension, and an administrator decides. No account is suspended automatically.
- Migration `20261213000500_suspension_requests.sql` adds the table, `app_private.account_flag_evidence`, `app_private.flagged_accounts` and three settings: `accounts.held_upload_limit` (3), `accounts.report_limit` (5 different students) and `accounts.flag_days` (90). Administrators can change them in Runtime settings.
- A held upload stops counting once a reviewer publishes it, a report once a reviewer dismisses it. A decision on a request, or lifting a suspension, starts the count again.
- Four endpoints (137 in total): flagged accounts and the request under `/moderation`, the list and the decision under `/admin/suspension-requests`.
- Apply the migration before deploying this API.

## Public documentation - 13 December 2026
- `/docs` has an overview and 29 pages with 61 pictures. All pages are built ahead of time, so the full text is in the first HTML response. No migration and no API change.
- The descriptions are the focus mode texts in `web/src/lib/explain`. `web/tests/docs.test.ts` fails when an explained part of the site is on no docs page or a picture is missing.
- Pictures come from `scripts/docs-shots.py`, which refuses any address that is not local. Run it again when a screen changes.

## Phone layout and focus mode on touch screens - 13 December 2026

- Focus mode on a touch screen: the first tap explains, a second tap uses the element, and scrolling does nothing. The text sits in a panel at the edge of the screen. With a mouse or a keyboard nothing changed.
- Review and admin tables show each row as a block on phones, and keep the last column in view on tablets.
- No migration and no API change.

## Peak load - 19 December 2026

- Load test on the live site: 200 virtual users on 2 API copies had 9.4% failed API requests, and for short moments no copy was ready. The database is about 120 ms away from the cluster, so requests held the 4 connections of a copy for a long time.
- Reads now need fewer round trips: the transaction start and its time limit are one message, and reads use the account check from the start of the same request. Writes still check the account again under their lock.
- The public list of email domains is kept for 30 seconds in each copy. Registration always asks the database.
- A full connection queue answers `503` with `Retry-After` instead of `500`, and does not fail the readiness check.
- `DB_MAX_CONNS` for the API is 5. The session pooler allows 15 connections for the API login, so 3 copies x 5 is the limit. The API scales at 40% CPU.
- No migration.
