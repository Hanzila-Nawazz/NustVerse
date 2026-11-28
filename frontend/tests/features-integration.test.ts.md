# `frontend/tests/features-integration.test.ts`

Opt-in LOCAL_INTEGRATION suite against only the runner-created loopback PostgreSQL fixture. Exercise real full-migration constraints, all feature operations, upload lineage/pinning, concurrent submission and admin suspension, escalation, exact 20-row pagination, replacement quotas, privacy, support and audited permanent removal. Storage I/O is injected; live storage has its own suite.
