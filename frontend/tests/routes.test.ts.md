# `frontend/tests/routes.test.ts`

## Tests to implement
Use table-driven tests for all 110 endpoint method contracts from registry; instantiate NextRequest and await route context params. Happy DTO/status and schema, unauthenticated/unverified/incomplete/suspended/wrong role, path/query/body errors, ownership/lineage and scope, 404 private object, 405/Allow, public hook, CORS, no-store. Inject dependencies, no network.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.
