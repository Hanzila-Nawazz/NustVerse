# `scripts/test-api-core.sh`

Start fresh PostgreSQL 17.12 on ephemeral loopback, replay all unchanged migrations with minimal Auth table, load synthetic fixture, run opt-in Vitest integration and remove container on exit. No existing volumes or database URLs accepted.

API features adds api-features.sql and features-integration.test.ts. API_TEST_COVERAGE=true runs the
complete unit plus local SQL suite under coverage in the same disposable database. Default mode runs
both SQL suites. Credentials/URLs are synthetic loopback fixtures, not runtime grants.
