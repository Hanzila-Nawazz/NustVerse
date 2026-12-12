# `frontend/src/lib/domain/resources.ts`

## Purpose and exports
Server-only `resources` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `listUserResources` (GET /api/v1/users/{id}/resources): Only published public.resources for target uploader; stable published_at/id order, no private fields. Return 200 ListResponse<ContributionSummary>. Jobs: none.
- `getQuota` (GET /api/v1/me/upload-quota): Read public.upload_daily_usage and platform_settings using configured Asia/Karachi date; drafts and replacements free. Return 200 UploadQuotaStatus. Jobs: none.
- `listMyResources` (GET /api/v1/me/resources): Own public.resources in all states, stable updated_at/id order. Return 200 ListResponse<ContributionSummary>. Jobs: none.
- `offeringFor`: for `offering` {course_id, term_id?, instructor_id?} in createDraft and updateDraft, return the matching public.course_offerings row or insert it with an audit entry. Unknown ids are 422 invalid_catalogue_choice; activeChoices and assertUploadSchool still apply and roll the insert back.
- `createDraft` (POST /api/v1/resources/drafts): Insert public.resources as draft plus resource_tags atomically; incomplete fields permitted, present title <=120 and at most 5 distinct active tags. Return 201 ContributionDetail. Jobs: none. createDraft, updateDraft (when offering_id is sent) and submitResource call `assertUploadSchool`: a student whose verified email domain maps to a school (allowed_email_domains) may only use offerings of that school or of an approved school_change override, else 403 `school_locked`; central domains and built-in administrators/moderators are not locked.
- `manageContribution` (GET /api/v1/resources/{id}/manage): Owner-only revisions, file check states, safe error summaries, linked catalogue choices and last review reason. Never storage credentials/quarantine URLs; duplicate pointers disclose published candidates only. Return 200 ContributionDetail. Jobs: none.
- `updateDraft` (PATCH /api/v1/resources/{id}/draft): Lock public.resources; only draft/changes_requested; merge optional fields, validate active offering and type, replace tags transactionally. No client status/current_revision_id writes. Return 200 ContributionDetail. Jobs: none.
- `deleteDraft` (DELETE /api/v1/resources/{id}/draft): Lock draft only; reject submitted revisions. Delete private objects idempotently before deleting metadata; refuse while an unexpired upload session could still PUT; failed storage delete leaves metadata for retry. No arbitrary storage keys accepted. Return 204. Jobs: none.
- `editMetadata` (PATCH /api/v1/resources/{id}/metadata): Call app_private.edit_contribution(actor,resource_uuid,new_title,new_description,new_tags) to preserve the current revision and enforce helper states. Published title or description edits reenter processing. Return 200 ContributionDetail. Jobs: content-check-worker via resource.content_check_requested for published text edits.
- `createRevision` (POST /api/v1/resources/{id}/revisions): Lock resource; create monotonic revision_number in public.resource_revisions. files or HTTP(S) link exclusively; confirm_sharing_rights stores server timestamp. Set current revision only for draft; replacement pointer switches atomically on submission, never while published. Return 201 ResourceRevisionView. Jobs: none.
- `uploadURL` (POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls): Lock resource and unsubmitted owned files revision; enforce slot 1..5 and byte_size 1..26214400; create public.resource_files quarantine and upload_sessions. Random server object_key per session, exact length signed, <=10m TTL. Submitted revision immutable. No file payload through Next. Return 201 UploadSessionResponse. Jobs: none.
- `completeUpload` (POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete): Lock resource/file/session; validate ownership, lineage, issued URL expiry and unsubmitted revision. HEAD quarantine size equals byte_size, then conditionally copy its ETag to a server-only key; mark upload_completed_at/completed_at once. Completion does not wait for the PUT URL to expire: the checked ETag is copied to a key no client can write, so replay cannot replace checked bytes. Expiry governs upload time; completion records the validated pre-expiry object LastModified, not late API wall clock. Accept only an object written inside that session window. Missing object or invalid LastModified rejects. Signing/completion tests must prove replay cannot race submission. Return 200 ResourceFileView. Jobs: none.
- `removeDraftFile` (DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}): Only unsubmitted owned files revision; wait out unexpired upload URLs, delete object then file metadata. Shared resource row lock serializes signing/removal/submission. Return 204. Jobs: none.
- `submitResource` (POST /api/v1/resources/{id}/submit): Validate resolved required choices and active offering hierarchy; call app_private.submit_resource(actor_id,resource_uuid,request_key,revision_uuid). Same key/resource/revision returns original; conflict 409. Helper atomically sets processing, charges only first submit and creates job/outbox. Return accepted even if broker unavailable. Return 202 SubmitResult. Jobs: file-check-worker via resource.check_requested; notification-worker via resource.status_changed.
- `getResource` (GET /api/v1/resources/{id}): Only published public.resources current checked revision; metadata/counts, caller flags, privacy-safe uploader. Files no object_key/storage_container or presigned URLs; hidden/nonexistent 404. Return 200 ResourceDetail. Jobs: none.
- `relatedResources` (GET /api/v1/resources/{id}/related): Published source required; same offering course_id, exclude source, published only. Return 200 ListResponse<RelatedResource>. Jobs: none.
- `downloadURL` (POST /api/v1/resources/{id}/files/{fileId}/download-url): Lock resource/file; published current revision, clean and passed required. Insert public.resource_downloads and mint <=5m GET; inline only pdf/jpg/png with safe MIME and filename, otherwise attachment. Never quarantine. Count URL issuance, including previews. Return 201 DownloadURLResponse. Jobs: none.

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
All operations above are implemented by the API features phase. Completion uses a conditional ETag copy to a server-only quarantine key, protecting against later PUTs on the same link. Source keys are resource/file UUIDs, pinned keys resource/revision/file UUIDs; cleanup removes both. Completion timestamps derive from the validated source, with second-precision LastModified clamped to session creation. Upload and download creation/expiry use one database wall timestamp. Submitted revisions stay immutable.

Infra correction: completion uses SQL greatest(created_at, storageLastModified) and copies that exact
completed_at into resource_files. JS Date loses PostgreSQL microseconds, causing same-second uploads
to violate the existing session CHECK.

## Runtime settings

Upload URL issuance enforces the current format, byte and slot settings. Submission rechecks policy in PostgreSQL before charging quota. Use settings for new signed URL lifetimes and keep issued URLs valid until their recorded expiry.

## Student address lock (owner decision 12 December 2026)
`assertUploadSchool` falls back to `studentSchool` when the verified domain has no school mapping.
