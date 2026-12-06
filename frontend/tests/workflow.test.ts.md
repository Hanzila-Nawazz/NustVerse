# `frontend/tests/workflow.test.ts`

## Tests to implement
Model repositories using stateful fakes, not fixed success responses. Draft incomplete fields and tags, five-file cap/exclusive links, immutable revision, metadata edits preserve published status, replacement hides on submit, key replay/conflict and quota, scan outage accepted, report third distinct hide, scoped review/self approval and 72h escalation, two-stage catalogue and support reasons, opt-out/read/follows.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.

## API core phase clarification
Current unit scenarios cover profile onboarding/privacy, active hierarchy, batch helper dispatch, own support requests, parameterized catalogue reads and two-stage review. Other resource/moderation/notification workflow scenarios remain future-phase requirements.

Verify uniform acceptance before email delivery, policy preflight before provider update, failure redaction, and password update only after a valid recovery proof.
