# Runtime access for local integration

The phase request explicitly authorizes a genuinely missing forward migration. Migration20261129000100
wires the already-approved connection model; it changes no existing migration, table, column or Auth flow,
uses no owner credentials at runtime and opens no browser access. Earlier approval uncertainty was resolved
against that explicit task scope, not an inferred reply or a new architecture decision.

- `nustverse_api`: nonowner login, no role creation, no database creation, no RLS bypass. CRUD on application data required by HTTP operations and existing invoker helpers/triggers. Uses the private by-ID Auth lookup for ID, email and confirmation time. Audit append/read only. RLS policies apply only to this trusted backend role; Next verifies JWT and actor authorization on every operation. It is not a browser RLS model.
- `nustverse_scanner`: nonowner login with table/column grants limited to check jobs, file/revision results, resource state, hash claims, duplicate flags and append-only audit/outbox/search maintenance required by existing invoker triggers. Read-only catalogue/tag data supports search refresh and same-course similarity. No Auth, profiles, roles, support or notification access.
- `nustverse_notification`: nonowner login, read-only resource/catalogue/profile/role/scope/preferences/follow/audit context. Uses the same private Auth lookup to resolve eligible recipients. Writes only inbox rows, email delivery state and outbox relay delivery state. It cannot change resources, accounts or roles.

Passwords are generated into ignored mode-0600 infra/.env.local, never included in a migration. PostgreSQL bootstrap owns only setup; each application receives its own DSN. No role is a table/schema owner or member of another runtime role. No grants go to anon, authenticated or service_role. DDL, role changes, Auth mutations, audit updates/deletes and cross-worker writes must fail in acceptance SQL.

Invoker functions and triggers run with the runtime grants. The narrow Auth lookup executes as `postgres` with an empty search path. Supabase Auth still owns and migrates its managed schema.

Implemented grants are narrower than table-wide worker writes: API cannot mark scans passed; scanner can
change only check results/job state/resource status; notification can update only outbox delivered_at and
email delivery fields. All runtime roles lack DDL, role membership, Auth-secret reads and audit mutation.
See infra/tests/runtime-access.sql for executable denial checks.

Migration `20261206000400` removes the runtime dependency on Auth schema usage. The legacy
`GRANT USAGE ON SCHEMA auth` in `20261129000100` can warn on hosted Supabase because the
platform owns the schema. The new migration changes only application-owned functions. Local
acceptance revokes Auth schema usage and checks the lookup and permission denials against GoTrue.
