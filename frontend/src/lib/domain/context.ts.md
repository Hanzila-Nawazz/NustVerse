# `frontend/src/lib/domain/context.ts`

Shared actorTx, omitNulls and listRows helpers. Reauthorize inside a transaction, serialize actor writes, use repeatable-read snapshots and limit+1 stable pagination. No network on import.

Admin writes first take the shared nustverse:admin-writes transaction advisory lock, then the actor
profile and any target profile. This serializes role/suspension invariants without cross-admin deadlocks.
Export audit, auditFields and safeAuditDetails for explicit append-only writes and safe read projections.
