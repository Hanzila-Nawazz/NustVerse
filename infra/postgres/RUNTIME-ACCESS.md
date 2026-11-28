# Runtime access for local integration

The phase request explicitly authorizes a genuinely missing forward migration. Migration20261129000100
wires the already-approved connection model; it changes no existing migration, table, column or Auth flow,
uses no owner credentials at runtime and opens no browser access. Earlier approval uncertainty was resolved
against that explicit task scope, not an inferred reply or a new architecture decision.

- `nustverse_api`: nonowner login, no role creation, no database creation, no RLS bypass. CRUD on application data required by HTTP operations and existing invoker helpers/triggers. SELECT only on Auth id/email/email_confirmed_at, never password/token fields. Audit append/read only. RLS policies apply only to this trusted backend role; Next verifies JWT and actor authorization on every operation. It is not a browser RLS model.
- `nustverse_scanner`: nonowner login with table/column grants limited to check jobs, file/revision results, resource state, hash claims, duplicate flags and append-only audit/outbox/search maintenance required by existing invoker triggers. Read-only catalogue/tag data supports search refresh and same-course similarity. No Auth, profiles, roles, support or notification access.
- `nustverse_notification`: nonowner login, read-only resource/catalogue/profile/role/scope/preferences/follow/audit context. Auth projection limited to id/email/email_confirmed_at. Writes only inbox rows, email delivery state and outbox relay delivery state. It cannot change resources, accounts or roles.

Passwords are generated into ignored mode-0600 infra/.env.local, never included in a migration. PostgreSQL bootstrap owns only setup; each application receives its own DSN. No role is a table/schema owner or member of another runtime role. No grants go to anon, authenticated or service_role. DDL, role changes, Auth mutations, audit updates/deletes and cross-worker writes must fail in acceptance SQL.

Existing SQL functions are SECURITY INVOKER. Runtime grants must include nested trigger work; broad SECURITY DEFINER functions or BYPASSRLS would hide missing permissions and are not part of this plan. Schema changes are limited to roles, grants and role-specific RLS policies. Supabase Auth still owns and migrates its managed auth schema.

Implemented grants are narrower than table-wide worker writes: API cannot mark scans passed; scanner can
change only check results/job state/resource status; notification can update only outbox delivered_at and
email delivery fields. All runtime roles lack DDL, role membership, Auth-secret reads and audit mutation.
See infra/tests/runtime-access.sql for executable denial checks.

The official GoTrue version enables RLS on auth.users. Forward migration20261129000300 adds SELECT-only
policies for the API and notification roles. The existing column grants still permit only id/email/
email_confirmed_at; no Auth mutation or password/token read is granted. This is verified with a synthetic
identity inside a rolled-back transaction against the real managed Auth schema.
