# `frontend/tests/auth.test.ts`

## Tests to implement
JWT fixtures with local generated asymmetric keys: expiry, nbf, issuer/aud/sub, signature and kid rotation, HMAC only local, spoofed platform roles, private profile/email, one batch self-change, suspended appeals, last administrator races, auth hook signatures and stale/replayed header age, no leaked credentials.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.

Cover session-ID validation, provider verification types, first and final email changes, fixed redirects, caller JWT, and sanitized password/nonce errors.
