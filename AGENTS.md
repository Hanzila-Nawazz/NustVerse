# NustVerse - repository agent instructions

## Context and ownership
Read `PROJECT_CONTEXT.md` and `DATABASE_PROGRESS.md` at the start of a new task/session; reconcile progress with Git and actual code. Consult relevant sections of the submitted SRS and cloud proposal in `docs/` (or their existing location). Requirement IDs and approved team decisions govern implementation; flag discrepancies rather than silently rewriting requirements. Hanzila Nawaz is team lead and current database owner, with possible backend contributions. Coordinate interfaces with the backend and frontend owners.

## Working style
Act as a senior engineer and technical mentor. Explain important decisions, alternatives and trade-offs in understandable language. Prefer simple, maintainable, secure solutions over unnecessary dependencies or abstractions. Inspect existing conventions before edits. For new architecture, schema, ORM, authentication or cross-module decisions, propose a plan and wait for approval. The owner-approved Next API/Go worker architecture below is final; its routine blueprint migration is already authorized. For approved routine tasks, implement and test without asking about every minor edit. Stay within task scope; do not edit unrelated modules. Keep responses concise for routine work and detailed for learning or architectural decisions.

## Database and backend
- Supabase PostgreSQL and Supabase Auth are approved; do not store passwords in application tables. Owner decision (28 November 2026): backend only. Next.js in frontend/ serves every HTTP endpoint through src/app/api/v1 route handlers behind Kong JWT/rate limits. Go services perform NATS compute/background work and private probes/metrics only. Redis and MinIO remain infrastructure; no UI.
- Use version-controlled migrations; do not silently edit applied migrations. Confirm existing migration tooling and ORM before selecting either.
- Use appropriate constraints, transactions, parameterized queries, indexes and least-privilege access. Design RLS/authorization according to the actual connection model; privileged service credentials can bypass RLS.
- Consider concurrent uploads, duplicate reports/votes, idempotent event handling, moderation state transitions and search document refresh. Keep object storage provider details separate from relational data.
- Use synthetic seed/test data; never commit real student data, secrets, tokens or environment credentials. Do not print secret values.
- Ask before remote/shared database changes, destructive SQL, resets, dependency installation that changes architecture, or external deployments. Prefer local tests; verify migrations and negative/security cases. Report any tests not run.

- MNT1-3 map to modular Next API/domain code and Go workers, OpenAPI/Swagger for every HTTP operation, >=60% test coverage for the Next API and each Go service, and CI lint plus tests. New campuses/schools stay data-driven. See blueprint/ENDPOINTS.md and blueprint/CHECKLIST.md.

## Git and collaboration
Inspect git status and current branch first. Preserve teammates' changes and existing uncommitted work. Use feature branches and reviewed PRs; never push directly to main. Do not commit, push, merge, rewrite history or discard changes without explicit approval. Review the diff before concluding.

## Session continuity and efficiency
Read only relevant source files and requirement sections; avoid repeated whole-repository scans or repeating established context. Use bounded tasks and acceptance criteria. At each meaningful milestone and before ending a substantial session, update `DATABASE_PROGRESS.md` with verified changes, decisions/rationale, migration identifiers, test results, blockers and next action. Keep it concise; move lengthy design rationale to an agreed design document if needed. Never mark proposed or untested work as complete. A new session should recover state from these files and Git, not assume access to other conversations. If instructions conflict with team rules or submitted requirements, stop and ask.
