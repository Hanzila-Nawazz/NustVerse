# `frontend/src/app/api/v1/me/avatar/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/profiles, and the strict schemas from
@/lib/validation. No JSX, ORM, Edge DB access, file payload buffering or module-scope network calls.
The API never receives image bytes; clients PUT them directly to the signed storage URL.

## Exports and contracts

### PUT /api/v1/me/avatar (setAvatar)
- apiRoute operationId `setAvatar`, guard `Verified`, schema `setAvatarSchema`.
- Input: `SetAvatarInput` {upload_key}. Output: `200 MyProfile` with a fresh avatar_url.
- Domain call: `operations.setAvatar(ctx,input)` from `@/lib/domain/profiles`.
- Logic: Key prefix must equal the caller id (403 forbidden). Require a profile (403 profile_incomplete). HEAD the quarantine object: missing, empty, over 2 MB or a stored type outside the three images return 422 invalid_upload. Copy it into the private avatar bucket under a new `<user id>/<uuid>` with an ETag precondition (409 upload_not_finalized if the bytes changed), read the first 16 bytes of the avatar copy and require JPEG, PNG or WebP magic bytes that match the stored type (422 invalid_upload; the copy is deleted). Update profiles avatar columns in one transaction under the account lock. After commit, delete the quarantine object and the previous avatar, best effort.
- Rate limit: the signing bucket.

### DELETE /api/v1/me/avatar (removeAvatar)
- apiRoute operationId `removeAvatar`, guard `Verified`, schema `removeAvatarSchema`.
- Input: none. Output: `200 MyProfile` with avatar_url null.
- Logic: Clear the avatar columns in one transaction, then delete the avatar object best effort. Repeating the call returns the same result.

## Error, environment and test contract
Errors use the shared envelope; storage failures map to 503 dependency_unavailable without internals.
No new env keys. Tests cover key ownership, magic bytes, size/type limits, cleanup on failure and idempotent removal.
