# `frontend/src/lib/domain/context.ts`

Shared actorTx, omitNulls and listRows helpers. Reauthorize inside a transaction, serialize actor writes, use repeatable-read snapshots and limit+1 stable pagination. No network on import.
