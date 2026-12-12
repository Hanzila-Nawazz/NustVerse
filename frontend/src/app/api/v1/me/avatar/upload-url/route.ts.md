# `frontend/src/app/api/v1/me/avatar/upload-url/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/profiles, and the strict schemas from
@/lib/validation. No JSX, ORM, Edge DB access, file payload buffering or module-scope network calls.
The API never receives image bytes; clients PUT them directly to the signed storage URL.

## Exports and contracts

### POST /api/v1/me/avatar/upload-url (createAvatarUploadURL)
- apiRoute operationId `createAvatarUploadURL`, guard `Verified`, schema `createAvatarUploadURLSchema`.
- Input: `AvatarUploadInput` {content_type: image/jpeg|image/png|image/webp, byte_size: 1..2097152}. Output: `201 AvatarUploadTarget`.
- Domain call: `operations.createAvatarUploadURL(ctx,input)` from `@/lib/domain/profiles`.
- Logic: Require an existing profile (403 profile_incomplete). Sign a quarantine PUT for `<user id>/<random uuid>` bound to the exact Content-Length and Content-Type, valid for min(uploads.url_seconds, 600) seconds. Return upload_key, upload and expires_at. No database row is written.
- Rate limit: the signing bucket (rate.signing per actor per minute) in addition to the role bucket.
- Go job: none. Unsupported methods return 405 with Allow: POST, OPTIONS.
