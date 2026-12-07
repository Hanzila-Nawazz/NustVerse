# `frontend/tests/infrastructure.test.ts`

## Tests to implement
Config lazy validation/redaction, transaction rollback/release and actor isolation, pagination final-full-page, NATS PubAck persistence race/outage/prefix, Redis atomic counters/outage, gzip over local Next server, Swagger assets offline, unsupported public internal route denial.
Reject empty, malformed or duplicated JWT algorithm allowlists and require HTTPS
for the JWKS in staging and production.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.
