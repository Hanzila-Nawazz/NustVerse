# NustVerse v1.0 - project handoff
## Baseline
Unofficial NUST student academic resource platform; Web Engineering 344 (BESE 15A), team Hanzila Nawaz (lead, currently database owner), Ali Akbar (backend/infrastructure), Danyal Khalid (frontend). Cloud SE-315 team additionally includes Muhammad Safiullah (cost/operations). SRS dated Oct 4 2026; cloud proposal Oct 19 2026. Pilot SEECS: 150 verified students first month, 300 published resources across 20 courses by semester end. Future community, AI, mentorship, opportunities, mobile, Qalam/LMS integration excluded.
## Architecture
Owner decision, 28 November 2026, final: BACKEND ONLY. Client consumers -> Kong (JWT and rate limits) -> Next.js/TypeScript API-only app in frontend/ (App Router src/app/api/v1) -> Supabase PostgreSQL. Next serves every application HTTP endpoint, including Auth integration, signed MinIO URLs and OpenAPI/Swagger. Supabase Auth owns passwords, confirmation and JWTs. Redis provides shared rate limits/cache. Private MinIO holds quarantine and clean files. NATS JetStream feeds two Go services: file-check-worker for signature/ClamAV/hash/text/title-similarity jobs, notification-worker for status notifications/email/digests and durable outbox relay. Go exposes private health/metrics only. Existing SQL triggers maintain search documents atomically; Next handles search/moderation HTTP and existing SQL helpers. Keep services/pkg and version-controlled Supabase SQL migrations; no new ORM/migration history. No UI pages, components, styles or client hooks in this release.

This supersedes earlier NestJS modular monolith and Go HTTP-service plans, plus UI/Tailwind blueprint instructions. Submitted originals remain unchanged. Owner decision, 6 December 2026: Azure AKS is the deployment target, with MinIO in-cluster and nightly MinIO snapshots in Azure Blob. Implementation verification uses local Docker. Keep storage provider metadata separate from relational data. No remote DB/service access during implementation phases without explicit authorization; package/image registries permitted. Catalogue/support/profile and moderation approved refinements remain in force. Endpoint scope and schemas: blueprint/ENDPOINTS.md. Cloud backup operations remain coordinated with Danyal before any deployment.

## Content checking - 6 December 2026

Owner-approved Python `content-check-worker` follows the Go file worker. It scores title, description, extracted text, uploaded images and rendered PDF pages using packaged pretrained ONNX models or Azure Content Safety. PostgreSQL settings choose score thresholds and the hold action. New uploads stay private through both checks and remain private in `pending_review` until a reviewer approves. Flagged resources can be approved or rejected, with no automatic content deletion. Published text edits go through content checking and review. The local toxicity model is primarily English and can miss Roman Urdu abuse. Existing production boundaries and the signed-URL gate remain in force.

## Requirements to preserve
- AUTH1–5: admin-managed official email domains; password >=8 with letter and number; verification link 24h; verified upload/download/vote; default Student role, admin grants privileged roles. Never store passwords in application tables.
- PROF1–6: campus/school/programme/batch required; section/residence optional and visibility controlled; computed year tag based on programme duration, batch self-change once; public published uploads and helpful total. Clarify intermediate year for 5-year programmes and academic year boundary.
- CAT1–6: separate campuses, schools, programmes, courses, instructors, terms; programme-course many-to-many (submitted SRS includes recommended semester; approved refinement below removes it); school-scoped unique course code, aliases; offering course+term+instructor; every resource exactly one offering, unknown term/instructor supported; course/instructor requests moderator then admin. Moderator batch scope remains open.
- UPL1–8: title 5–120 chars, offering/type/term required, optional description/up to 5 tags; PDF DOCX PPTX XLSX JPG PNG ZIP, max 5 files each <=25 MB OR one HTTP(S) link; signed upload 10 min; sharing rights confirmation; drafts; published metadata editable, file replacement rechecks; max 15 uploads/day. Clarify draft validation and quota counting/timezone.
- CHK1–7: signature detection, ClamAV, delete infected files and reject; SHA256 exact duplicate against published or pending files, link existing resource; same-course title similarity >=0.6 flagged; extract first 50 pages PDF/DOCX/PPTX, no OCR; checks <=2 min for 25MB normal load; retry up to 3 times then Check failed; never serve quarantine. Design concurrency-safe duplicate checks and idempotent worker handling.
- MOD1–7: scoped moderators per programme/batch; oldest pending first; approve/request changes/reject, reason required for last two; no self-approval; 3 distinct reporters auto-hide published resource; moderators hide/archive, admin permanently removes; pending >72h escalates. States Draft, Processing, Pending Review, Published, Changes Requested, Rejected, Hidden, Archived; Check failed also required by CHK6. Clarify moderator scope and legal transitions.
- SRCH1–9: normalize course codes (CS 330/CS-330/cs330); aliases; weighted PostgreSQL FTS with GIN: title/code highest, course/instructor next, tags/description next, extracted text lowest; trigram title/course fallback if fewer than 5 FTS hits; boosts helpful/newer/own programme, configurable; combined school/programme/course/instructor/type/term/file type filters; relevance/newest/helpful sort; 20/page; suggestions after 2 chars; published only; optionally log no-result queries. Ensure search document refresh after related metadata changes.
- RES1–7: metadata, files/sizes, counts, uploader year tag, PDF/image preview, downloads signed 5 min; bookmarks; one helpful vote/user/resource reversible; one report/user/resource with reason wrong course, duplicate, broken file/link, copyright, inappropriate, other; related same-course resources.
- NOTF1–6 (medium): uploader state notifications, rejection/change email, moderator queue and daily summary, course follows, unread count/mark read, email opt-out; durable events and idempotency.
- ADM1–5 (medium): manage catalogue/types/tags/domains, roles/suspensions, requests, hidden resources, immutable moderation/admin audit actor/action/time/reason, stats and no-result searches.
- PER1–4: p95 search <=1.5s at 20k published resources, pages <=3s normal 4G, 200 concurrent users, gzip JSON >1KB, paginate lists.
- SEC1–8: HTTPS, Supabase Auth passwords, Kong JWT + backend RBAC, IP rate limits, private object storage, validated input and parameterized SQL, private email, secrets in environment only. Plan RLS/least privilege according to actual backend connection model; service-role bypass must not be mistaken for user-level enforcement.
- REL1–3: 99% availability excluding announced maintenance, daily DB backups retained 7 days; SRS weekly MinIO backup; cloud proposal nightly DB dump to private Blob and 7-day Blob soft delete; coordinate recovery policy. Preserve metadata during retries.
- MNT1-3 (owner-approved architecture mapping): modular Next API/domain code and Go workers; OpenAPI specification and Swagger for all HTTP endpoints; >=60% coverage for the Next API and each Go service separately; reviewed PRs and CI lint plus tests. New campus/school requires no code changes.
## Proposed implementation order (not submitted schema)
1. Inspect repo and confirm tooling/ORM and Supabase local vs hosted setup.
2. ERD and requirements traceability: catalogue, profiles linked to auth.users, roles/scopes.
3. Resources/files/tags, requests, state history, checks and moderation; interactions and audit.
4. Notifications and search documents/indexes; seed synthetic pilot catalogue; integration and concurrency tests; benchmark and backup/restore.
The academic catalogue design and its implementation are approved; see docs/database/academic-catalogue.md. The ORM remains undecided. Local Supabase development and version-controlled SQL migrations managed by the Supabase CLI are approved. Resolve remaining design questions before implementing the affected tables.

## Additional implementation guidance (proposed, not submitted requirements)
- High-priority SRS features AUTH, PROF, CAT, UPL, CHK, MOD, SRCH and RES are mandatory for the demo; NOTF and ADM are medium priority. Preserve the audit requirement and admin capabilities needed by high-priority flows when sequencing work.
- Guests cannot browse resources; verified students must complete academic profiles before using the rest of the site. Moderator access is scoped; confirm batch semantics with the team.
- Success criteria also include 8 of 10 usability-test students finding a given paper within 60 seconds, average moderation within 48 hours, fewer than 5% published resources reported wrong/duplicate, and passing all high-priority test cases.
- The original SRS assigns Hanzila catalogue/data model/search/moderation rules and Ali database integration; current user assignment is database implementation, with possible backend work. Coordinate rather than assume ownership of all API modules.
- Resolve whether normalized course-code uniqueness is enforced, how unknown term/instructor offerings are represented, how shared courses affect moderation, and how file replacement affects published visibility. Decide which rules belong in database constraints/transactions versus backend or workers; do not treat every SRS requirement as a SQL constraint.
- Prefer an initial read-only discovery session, then ERD approval, then bounded implementation milestones. Proposed table names and tooling must be checked against the repository and team decisions.

## Approved development decisions - 24 November 2026
- Hanzila confirmed that Ali has not created a database. Hanzila owns database implementation; Ali will build the backend against the agreed database structure.
- Main scope and technology stack remain commitments. Smaller design details can be refined with Hanzila's approval while preserving the resource-sharing purpose.
- Start with local Supabase/PostgreSQL for development and synthetic tests; create a hosted project later with separate approval. No hosted project is currently configured.
- Use Supabase CLI SQL migrations as the database construction history. The backend ORM remains undecided and must not introduce a competing migration history.
- A course offering is course + academic term + instructor. Do not attach taught batches or student groups to offerings; the term is sufficient for past resources. Admission batch remains part of student profiles. The earlier recommended-semester proposal was superseded by the approved free-browsing refinement below.
- Initial scope was repository preparation and local setup. Hanzila subsequently approved implementation of the academic catalogue and dynamic resource types.

## Verified setup checkpoint - 25 November 2026
- Work is on feat/local-database-setup; changes remain uncommitted and unpushed.
- Supabase CLI 3.4.0 is installed as a pinned development dependency. Local configuration is supabase/config.jsonc.
- Local PostgreSQL 17.12 responds to SQL; Studio responds at http://127.0.0.1:54323. Docker reports core services healthy. Initial downloads are complete.
- One setup issue remains: actual published ports bind to all network interfaces despite the intended loopback network default. Correct and verify this before calling setup fully complete.
- No application tables or migrations have been authored. Auth business rules and application permissions remain future work. No hosted project is configured.
- Next: finish network configuration, explain and review the academic tables, then implement the first approved migration. Keep explanations short, concrete, and paced; explain new files before creating them.
- Later on 25 November: restarting PostgreSQL did not correct all-interface port bindings. Ordinary `supabase stop` completed successfully with data preserved; services are now stopped during schema review. Networking remains unresolved and must be corrected before restarting for development. Initial setup is not fully complete.

## Academic catalogue checkpoint - 25 November 2026
- Approved: permanent UUIDs alongside readable campus codes; campus city/location; shared programme-course links without recommended semester; instructor-school links; school-scoped normalized course codes; offerings unique by course/term/instructor, including unknown values; dynamically managed resource types.
- Migration 20261125000100_create_academic_catalogue.sql implements 12 catalogue tables. See docs/database/academic-catalogue.md for fields, requirement mapping, and boundaries.
- Tested successfully twice on fresh isolated PostgreSQL 17.12 containers with no network or published ports. Reusable command: npm.cmd run db:test:catalogue. Temporary containers removed; main development volumes untouched.
- RLS enabled and application-role table privileges revoked on all catalogue tables pending approved backend authorization. No open policies or application grants.
- Main Supabase migration application subsequently completed; see the current operational checkpoint below. No resources/files, profiles, request workflow, or full search implementation yet. No commits/pushes or hosted changes.
- Keep DATABASE_PROGRESS.md current at each milestone and before ending a session; do not rely on detecting usage-limit timing. Explain small steps and new files in plain language.

## Current operational checkpoint - 25 November 2026
- Supabase is running. Catalogue migration 20261125000100 applied through Supabase CLI to the main local database; migration history and 12 public tables verified.
- Studio table editor: http://127.0.0.1:54323/project/default/editor (HTTP 200 verified). Tables are empty; synthetic test fixtures were rolled back in isolated testing.
- Docker Desktop ignores the intended localhost binding. Workaround: administrator-installed Windows firewall rule NustVerse-Local-Supabase-Block-Remote blocks non-loopback IPv4/IPv6 inbound TCP on ports 54321-54324 for all profiles. Active rule and filters verified; firewall profiles enabled. Docker bindings still show all interfaces; protection depends on Windows Firewall. No second-device access test performed.
- scripts/protect-local-database.ps1 reproduces this machine-level protection. It does not alter other ports or Docker-wide settings. Install before starting the stack on another Windows computer; keep firewall enabled.
- Next design review: users/profiles and roles, then resources/files and moderation. Applied migrations are immutable; new changes require new migrations.

## Application schema follow-up

- Migrations 20261125000200–20261125000800 are applied locally. They cover profiles and roles, resource uploads, checks, moderation, interactions, notifications and search. See docs/database/application-schema.md for file purposes and the backend boundaries.
- Local synthetic SQL verified the draft-to-publication path, replacement, search and report hiding with durable events. No live Auth or worker integration has been verified.
- Defaults used for this implementation: September academic rollover, Pakistan time for quota, no quota charge for drafts or replacements, and moderator authority by programme course membership. Batch scope is recorded without filtering uploaded papers. Confirm these defaults before rollout.
- Tables and helper functions remain closed to application roles until the backend identity and grants are wired up. Auth signup enforcement, signed URLs, scan and notification workers, and production integration remain pending.

## Contribution and support decisions

- Students can edit their own contributions. Keep resource revisions for changed files or links so each version goes through checks and review. Keep submission records tied to revisions so retries return the existing submission. Other students cannot edit the contribution.
- Replace the dedicated batch-change queue with general support requests. Batch corrections can use a support category and still follow the existing approval rule for changes after the student's self-correction.
- The Contribute form can save a draft with typed text for missing catalogue options. Route those requests to the moderator queue and retain the administrator approval step for new entries. A reviewer who declines must supply a reason visible to the requester. Incomplete ordinary fields stay as form validation.
- Keep support, catalogue requests and reports on published resources as separate workflows. Use the append-only audit log for moderation decisions, automatic hiding, catalogue decisions, support resolutions that change account data, role or suspension changes, and other admin catalogue actions. Record actor or system, target, action, timestamp and required reason. Keep private request text in the request.

Local migrations 20261125000900–20261125001200 implement support requests, owner-only metadata edits and draft catalogue review. The focused SQL workflow passed. Ali still needs to wire the trusted backend calls, reviewer and requester views, and audit entries for future administrative writes. Replacements continue to hide the listing while checks and reapproval are pending.

Full local replay through 20261125001200 passed via `npm.cmd run db:test`, including the legacy support upgrade and concurrent submission, hash and report checks. See docs/database/hosted-deployment.md for team-owned hosted setup and handoff. A private hosted database can be verified before application integration.

Hanzila applied the migration series to the team Supabase project and confirmed the table count, support table rename, and sample access checks. This is the private schema milestone. The GitHub handoff and student-facing integration are separate steps.

## Architecture re-plan checkpoint - 28 November 2026
- Blueprint phase only: 110 HTTP method/path contracts across 102 Next route-handler targets, API domain/shared library/test/config blueprints; no application code implemented.
- Removed UI and three Go HTTP-service blueprint trees. Retained two NATS workers plus services/pkg; Kong upstream is next-api:3000. Notification worker owns durable relay for both existing outbox topics; Next only best-effort publishes after commit.
- All 12 migrations unchanged. Search document refresh remains transactional SQL, no redundant index worker. Search ranking configurability is a known SRS/schema gap because migration 007 hardcodes boosts; no invented settings endpoint or columns.
- Remaining rollout gates: approved restricted DB grants, local Auth hook/policy, Kong asymmetric key compatibility/rotation, immutable upload finalization and representative load/recovery checks. See blueprint/CONSISTENCY.md. Historical setup checkpoints above are evidence from prior phases, not current runtime claims.

## API core checkpoint - 29 November 2026
- Implemented 33 operations in 31 Next route files for auth, profiles, published uploader history, own support requests, catalogue reads/requests/reviews and operational documentation/probes. Other endpoint/domain contracts remain blueprints. No UI source or migration changes.
- Shared pg/JWT/Auth/Redis/NATS/MinIO infrastructure is lazy and server-only. Active hierarchy, privacy, fresh authorization, typed staged resolution and transaction rollback are enforced. Runtime grants remain closed.
- API local verification and exact coverage are recorded in DATABASE_PROGRESS.md; frontend/README.md is the runbook. Build and standalone checks require no service credentials. Local integration uses only fresh disposable loopback PostgreSQL and synthetic Auth fixtures, not live GoTrue.
- Remaining rollout gates: approved restricted roles/grants, GoTrue hook/password/24h confirmation policy, Kong/private ingress and key rotation, actual storage permissions/upload finalization, full-stack load/recovery. Two moderate inherited MinIO stream-json advisories remain; compatible patched PostCSS/URI overrides removed the high-severity audit findings.


## Local backend integration checkpoint - 29 November 2026
Compose now runs the complete API-only backend locally; see infra/README.md and DATABASE_PROGRESS.md.
Forward migrations20261129000100-20261129000300 wire restricted API/scanner/notification roles and managed
Auth RLS reads, without changing the12 original migrations or application columns. Local Auth, gateway,
NATS workers and real signed file lifecycle pass acceptance;12 services remain healthy and3 init jobs pass.
These changes are local only. Hosted state, client UI, deployment/load/recovery and other recorded release
gates remain separate. Current runtime has no database-owner fallback or browser table grants.

## Approved institutional school lock - 29 November 2026
The verified institutional email domain locks the student's school when allowed_email_domains.school_id is non-NULL. Profiles continue to store only programme_id; school/campus derive from the programme. Different-school study requires a school_change support request with requested_school_id and typed reason, followed by administrator approval. Approval atomically records an immutable domain-bound override plus decision audit; the student then selects a programme in that school. Rejection grants no override. NULL domain school_id is unrestricted. Changing email domain does not transfer an override. Next profile/support/admin contracts and forward migration 20261129000400 implement this rule, including direct SQL enforcement and concurrent identity-change fencing. No new HTTP route or Go job is required.

## Admin runtime policy - owner decision 6 December 2026

Administrators manage backend business policy through the typed settings registry. PostgreSQL enforces policy used by transactional workflows. Next applies cached request policy, and both workers receive live invalidation through NATS. The original SRS values provide defaults. Security gates and deployment infrastructure have separate safety limits. See the current verification checkpoint in DATABASE_PROGRESS.md.
