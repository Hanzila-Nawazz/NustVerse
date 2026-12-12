# `frontend/src/lib/domain/accounts.ts`

Accounts flagged for held uploads or reports, and the suspension requests that follow. An account is never suspended automatically.

- `flaggedAccounts` (GET /api/v1/moderation/flagged-accounts): accounts returned by `app_private.flagged_accounts()`. Reviewer scope applies per resource; the reviewer's own account is left out.
- `requestSuspension` (POST /api/v1/moderation/flagged-accounts/{id}/suspension-requests): stores one waiting request per account with the counts at that moment, and writes a `suspension_requested` audit entry.
- `listSuspensionRequests` (GET /api/v1/admin/suspension-requests): administrator list, waiting requests first.
- `reviewSuspension` (POST /api/v1/admin/suspension-requests/{id}/review): approval suspends through `suspendAccount` in `admin.ts`; rejection leaves the account active. Both start the count again.

A direct suspension from the Users page closes a waiting request as approved.
