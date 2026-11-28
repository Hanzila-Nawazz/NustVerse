# `frontend/tests/contracts.test.ts`

## Tests to implement
Parse all 12 migration files locally and compare SQL table/column/enum/helper signatures to blueprint-derived implementation mappings; Zod runtime input/output types agree with contracts.ts, OpenAPI references resolve; exactly 110 operations and no UI endpoints. Cross-language event fixture JSON parity, no duplicate routes.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.

## API core phase clarification
Phase acceptance checks all 110 planned inventory rows, exact parity of the implemented 33-operation subset with route siblings/OpenAPI, migration identifiers/enums/helpers used by this phase, strict input schemas and private output projection. Full remaining workflow contracts are deferred.
