# `frontend/tests/storage.test.ts`

## Tests to implement
Presign TTL/headers/exact length and host, incomplete upload, expired session, signed PUT replay before expiry, wait/pin boundary and actual object LastModified, reject unexpired completion without queuing scan, private clean only, hidden download denial, partial deletion retry and injected storage errors.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.
