# `frontend/src/lib/db.ts`

## Exports and dependencies
Import server-only, pg and AppError. Export type Querier (parameterized query), getPool():Pool,
withTx<T>(fn:(tx:PoolClient)=>Promise<T>, options?:{readOnly?:boolean}):Promise<T>, closePool():Promise<void>.
Use lazy globalThis singleton only to avoid development HMR pool multiplication; no actor state in pool.
Bound pool 20, idle 30s, connect 5s, statement timeout 5s; TLS verifies CA/hostname outside local.
Use transaction BEGIN/COMMIT/ROLLBACK with release in finally, transaction-local statement timeout,
read-only repeatable-read snapshot when pagination/hydration must agree. Preserve original errors on rollback.
Every domain write rechecks caller identity/state and role/scopes under the same transaction. Pass actor UUID
into existing app_private helpers exactly, never SET role from user input or trust Supabase JWT role claim.
Migrations revoke all current app grants, including service_role; approved restricted runtime roles/grants are
an implementation gate. Never connect as postgres owner or silently create grants at startup.
Next needs domain tables plus minimal auth.users(id,email,email_confirmed_at) projection. File/notification
workers need separate narrow grants; grants must cover SECURITY INVOKER helpers/views/triggers too.
Tests: commit, rollback, release on exception, concurrent actor isolation, read snapshot, parameterization,
permission denial without grants. Local fixture credentials only, no hosted access.

## API core phase clarification
withTx also accepts an optional signal, checks it before acquisition and commit, and rolls back/releases on failure. Actor transactions use a per-subject advisory lock plus existing profile row lock before fresh authorization. Read operations use repeatable-read snapshots. Disposable tests use nonowner api_fixture and api_denied roles with fixture-only policies, not proposed production grants.

A rollback failure marks the client for disposal before release; broken transaction state is never returned to the pool.

## API features snapshot option
withTx also accepts repeatableRead?:boolean for the optional search analytics transaction. Set isolation
in BEGIN before the statement-timeout query; ordinary read-only snapshots remain REPEATABLE READ READ ONLY.
