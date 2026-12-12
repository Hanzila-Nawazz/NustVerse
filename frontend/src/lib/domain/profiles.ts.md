# `frontend/src/lib/domain/profiles.ts`

## Purpose and exports
Server-only `profiles` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `getMyProfile` (GET /api/v1/me/profile) reads the actor's email and confirmation via app_private.auth_user(actor.id), plus public.profiles, user_roles and moderator_scopes. An absent profile returns onboarding state without creating a row. Return 200 MyProfile. Jobs: none.
- `upsertMyProfile` (PUT /api/v1/me/profile): Upsert own public.profiles after hierarchy/active programme validation. Programme and admission_year required at initial completion. Do not accept roles, suspensions or batch_self_changes. Existing admission_year changes use change_own_batch, never overwrite through upsert. Return 200 MyProfile. Jobs: none.
- `changeOwnBatch` (POST /api/v1/me/batch): Call app_private.change_own_batch(actor_id,new_year); one self-change, repeat same value is idempotent, further corrections use support. Return 200 MyProfile. Jobs: none.
- `getPublicProfile` (GET /api/v1/users/{id}): Select public.profile_directory with published upload/helpful aggregates; section/residence follow visibility; never expose email. Published uploads are listed by GET /api/v1/users/{id}/resources. Return 200 PublicProfile. Jobs: none.

- `createAvatarUploadURL` (POST /api/v1/me/avatar/upload-url): Require a profile, then sign a bound quarantine PUT for `<actor id>/<uuid>`, at most 10 minutes. Return 201 AvatarUploadTarget. No row is written.
- `setAvatar` (PUT /api/v1/me/avatar): Check key ownership and profile, HEAD (size <= 2 MiB, declared image type), copy to the private avatar bucket under a new `<actor id>/<uuid>` with an ETag precondition, sniff the avatar copy's magic bytes, then update avatar columns under the account lock. Delete the avatar copy on any failure before commit; after commit delete the quarantine source and previous avatar best effort. Return 200 MyProfile.
- `removeAvatar` (DELETE /api/v1/me/avatar): Clear avatar columns, then delete the object best effort. Idempotent. Return 200 MyProfile.
- Every MyProfile and PublicProfile response replaces the private avatar columns with `avatar_url` (signed GET, at most 300 seconds, or null; a signing failure yields null).

## Authorization and persistence
All actor identifiers come from validated JWT sub and current DB status, never request fields.
Recheck active profile, platform role, course scope and ownership inside write transactions; read endpoints
also enforce their guard. Use public table/helper names exactly as migrations define them. All SQL parameters
bound, all sorts/tables selected from compile-time allowlists; lock order consistent for concurrent operations.
Lock resource before revision/file/session and mutations; append audit within the same transaction as admin
or moderation changes. No service_role or database-owner workaround for closed grants.
Never expose signed URLs, auth.user email or storage identifiers through generic DTO spread.

## Errors, env and tests
Use AppError codes from ENDPOINTS; SQLSTATE 42501 maps forbidden, 23505 conflict, 23514 validation,
P0002 not_found; P0001 business helpers use operation-specific explicit mapping, never raw exception text.
Read config through lib/config only. Test using dependency injection and local PostgreSQL fixtures:
all operations success, every guard boundary, invalid state, rollback, repeat submissions and races;
validate exact output schemas. This module participates in >=60% API coverage across all source.

## API core phase clarification
Implemented all four profile methods plus separate published-contribution listing in resources.ts. Initial completion requires programme/year and active campus/school/programme hierarchy. Omitted optional section/residence preserve existing values; explicit null clears them. Existing admission-year changes cannot pass through PUT. Public output uses profile_directory and published-only counts.

## Domain school lock (owner decision 29 November 2026)
Own profile returns optional locked_school_id and approved_school_ids (empty when none); only the verified email domain is used. Upsert calls app_private.assert_profile_school(actor,programme) after active hierarchy validation and before writing; the database trigger repeats enforcement for direct SQL. The programme determines school/campus. A mismatch returns 422 school_locked_to_email_domain with support-request instructions. NULL domain school_id permits any active hierarchy. Approved domain-bound overrides authorize their exact target school. Acquire the academic advisory transaction fence before profile row locks.

## Permissions - 12 December 2026
`getMyPermissions` (GET /me/permissions, guard Verified) returns `effectivePermissions(actor)` read-only.

## Student address lock (owner decision 12 December 2026)
A verified student-pattern address on student.nust.edu.pk has no domain mapping. `studentSchool` supplies its
locked_school_id and `assertStudentSchool` runs after app_private.assert_profile_school in Upsert. See `student-email.ts`.
