# `frontend/tests/fixtures/api-core.sql`

Disposable PostgreSQL-only synthetic catalogue, accounts, test roles and policies. Never apply to existing or hosted databases. Runtime grants remain a separate approved forward-migration gate.

Both test roles lack usage on the managed Auth schema. Only the API fixture role can execute the private lookup.
