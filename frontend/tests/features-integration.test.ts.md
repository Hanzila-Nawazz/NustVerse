# `frontend/tests/features-integration.test.ts`

Opt-in LOCAL_INTEGRATION suite against only the runner-created loopback PostgreSQL fixture. Exercise real full-migration constraints, all feature operations, upload lineage/pinning, concurrent submission and admin suspension, escalation, exact 20-row pagination, replacement quotas, privacy, support and audited permanent removal. Storage I/O is injected; live storage has its own suite.

Catalogue administration must permit an explicitly authorized course/programme link across schools.
Verify that the programme's moderator gains course authority immediately and loses it after unlinking.
Still reject missing records, enforce the administrator guard, preserve each parent school, and audit changes.

## Content checks

Exercise flagged and clean content results in PostgreSQL, reviewer-only score visibility, private state before approval, and published metadata rechecks.
