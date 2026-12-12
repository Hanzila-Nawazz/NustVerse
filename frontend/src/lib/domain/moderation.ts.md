# `frontend/src/lib/domain/moderation.ts`

## Purpose and exports
Server-only `moderation` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `moderationQueue` (GET /api/v1/moderation/queue): public.moderation_queue scoped by can_moderate_course or administrator; oldest pending_since/resource_id first. Own uploads are listed with is_own_upload true; review_resource refuses to publish them for their uploader, escalation_at exposed; escalated review admin only. Return 200 ListResponse<ModerationQueueItem>. Jobs: none.
- `listReports` (GET /api/v1/moderation/reports): resources with open reports, meaning at least one unresolved row (`resolved_at IS NULL`) in public.resource_reports while the resource is still published or hidden. Same scope as the queue: administrator sees all, others need can_moderate_course; own uploads are excluded. Optional programme_id keeps courses linked to that programme through programme_courses. `programme_names` lists every programme the course belongs to, sorted. Order: open report_count DESC, first_reported_at, resource_id. `latest_reasons` holds up to 3 newest open reports; the stored JSON body is parsed in TS into category plus details cut to 200 characters, and older plain-text rows return details only. Return 200 ListResponse<ReportedResourceItem>. Jobs: none.
- `dismissReports` (POST /api/v1/moderation/reports/{resourceId}/dismiss): reviewerResource lock and scope (out of scope 404), own upload 403 forbidden, status must be published or hidden (409 invalid_state). Sets resolved_at, resolved_by and the 3..500 character reason on every open report, then audits `reports_dismissed` with dismissed_count. No open reports is 409 invalid_state. Resource status is unchanged. Return 200 DismissReportsResult. Jobs: none.
- `moderationDetail` (GET /api/v1/moderation/resources/{id}): Authorize course scope before hydration; checked metadata, flags, reports and audit history; no quarantine URL. Reviewer clean-file preview uses the dedicated scoped route below. Return 200 ModerationResourceDetail. Jobs: none.
- `moderationPreview` (POST /api/v1/moderation/resources/{id}/files/{fileId}/preview-url): Scope plus non-self reviewer and current pending_review revision; admin required when escalated. Only passed clean PDF/images; <=5m inline URL. Do not insert resource_downloads because trigger allows published only. Audit preview access. No quarantine signing. Return 201 {file_id:uuid,url:string,expires_at:timestamp}. Jobs: none.
- `reviewResource` (POST /api/v1/moderation/resources/{id}/review): app_private.review_resource(actor,resource_uuid,decision,reason); a hidden or archived decision also resolves open reports in the same transaction (reason defaults to `Resource <decision> by a moderator`) and audits `reports_dismissed`. The automatic threshold hide leaves reports open. exact legal states, reasons for changes_requested/rejected; no self-publication, hidden restore admin only, >72h admin only. Audit/outbox/search in transaction. Return 200 {resource_id:uuid,status:ResourceStatus}. Jobs: notification-worker via resource.status_changed.
- `resourceHistory` (GET /api/v1/moderation/resources/{id}/history): Same resource scope as detail; public.audit_log resource history only, safe details projection. Return 200 ListResponse<AuditLogEntry>. Jobs: none.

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

## API features privacy
Unsubmitted drafts are unavailable to reviewers. Detail history is bounded to the latest 100 audit entries;
the dedicated history endpoint paginates all entries. Duplicate candidates require publication or the
reviewer's own course scope. Audit details are allowlisted; raw scanner or storage diagnostics stay private.

## Runtime settings

Escalation uses the platform settings projection updated by app_settings. Clean preview URLs use downloads.url_seconds. Self-approval remains forbidden.

## Content checks

Queue and detail return the current revision’s optional `content_check` after existing reviewer scope checks. Held items use `pending_review` and accept publication or rejection. Public resource and owner endpoints omit these scores.
