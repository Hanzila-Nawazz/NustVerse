# `frontend/src/lib/domain/context.ts`

Shared actorTx, omitNulls and listRows helpers. Reauthorize inside a transaction, serialize actor writes, use repeatable-read snapshots and limit+1 stable pagination. No network on import.

Admin writes first take the shared nustverse:admin-writes transaction advisory lock, then the actor
profile and any target profile. This serializes role/suspension invariants without cross-admin deadlocks.
Export audit, auditFields and safeAuditDetails for explicit append-only writes and safe read projections.

## Academic mutation fence
actorTx has optional final academicWrite:boolean=false. When true, acquire pg_advisory_xact_lock(689731247) before subject/profile row locks (after the existing admin-writes lock). Profile upsert, support review, domain and programme catalogue writes use it. Safe audit details also include requested_school_id and school_override_granted.

## Runtime settings

Admin audit projections include setting_key, previous_value and value for app_setting updates.
