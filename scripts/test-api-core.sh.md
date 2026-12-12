# `scripts/test-api-core.sh`

Start fresh PostgreSQL 17.12 on ephemeral loopback, replay all unchanged migrations with minimal Auth table, load synthetic fixture, run opt-in Vitest integration and remove container on exit. No existing volumes or database URLs accepted.

API features adds api-features.sql and features-integration.test.ts. API_TEST_COVERAGE=true runs the
complete unit plus local SQL suite under coverage in the same disposable database. Default mode runs
both SQL suites. Credentials/URLs are synthetic loopback fixtures, not runtime grants.

Infra acceptance can set API_TEST_ROLE=nustverse_api to run all SQL workflows through the restricted runtime
role from migration20261129000100 instead of the broad synthetic api_fixture. Both roles are allowlisted;
the runner always creates a new disposable loopback database.

Revoke runtime Auth schema usage before running all API integration cases to match hosted privileges.

## Domain lock regression extension
Replay supabase/tests/domain_school_lock.sql before the API fixtures. Export API_OWNER_DATABASE_URL only for the disposable loopback fixture control connection; it is never a runtime credential. Include domain-lock-integration.test.ts in the normal integration run and full coverage mode.

student-account-integration.test.ts runs in the same set. It covers student address mapping, the suffix school lock and a password session on an account with an Azure identity.
