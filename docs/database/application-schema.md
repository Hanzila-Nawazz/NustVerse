# Application database

The local database holds the academic catalogue and the records that support the NustVerse application. The API-only Next.js route handlers in frontend/src/app/api/v1 and NATS-fed Go workers will use this schema as they are integrated. Owner decision dated 28 November 2026 supersedes NestJS and Go public HTTP handlers; this phase builds no UI.

| Migration | Purpose |
| --- | --- |
| 20261125000100 | Campuses, schools, programmes, courses, offerings, instructors, allowed domains and resource types |
| 20261125000200 | Profiles linked to Supabase Auth, roles, moderator assignments, batch requests and platform settings |
| 20261125000300 | Drafts, revisions, file metadata, signed upload session records, quotas, tags and check jobs |
| 20261125000400 | Scoped reviews, escalation deadlines, catalogue requests and append-only audit log |
| 20261125000500 | Bookmarks, helpful votes, reports, automatic hiding and download records |
| 20261125000600 | Course follows, notification inbox and preferences, email delivery records and transactional outbox |
| 20261125000700 | Published search documents, weighted text matching, typo fallback, filters, sorting and optional no-result records |
| 20261125000800 | Revision replacement, batch request review, allowed-domain lookup and search suggestions |
| 20261125000900 | General support requests replace the dedicated batch table while preserving rows and IDs |
| 20261125001000 | Owner-only edits to title, description and tags |
| 20261125001100 | Draft-linked catalogue requests and saved review reasons |
| 20261125001200 | Disambiguates the request and decision reasons during support review |
| 20261129000100-20261129000300 | Restricted runtime grants, catalogue locks and managed Auth RLS reads |
| 20261129000400 | Verified email-domain school lock, typed school requests and audited overrides |
| 20261206000100 | Typed runtime settings, restricted patch function, audit/outbox and SQL policy integration |
| 20261206000200 | Content moderation jobs and revision scores |
| 20261206000300 | Private Supabase signup hook |
| 20261206000400 | Private runtime Auth lookup and active-student check |
| 20261206000500 | Auth email-change policy and active-session lookup |

## How the records connect

A student signs in through Supabase Auth. Their profile links that account to a programme, which identifies their school and campus. The profile stores admission year and visibility preferences. Every new profile receives the Student role, and moderator assignments link a moderator to programme and batch records.

The student saves a resource draft and selects a course offering and resource type. The offering supplies the course, term and instructor. A revision points to one external link or a set of file records. The actual file bytes stay in object storage. Submission checks the profile, required metadata, sharing confirmation and quota, then records a check job and an event together. A later replacement enters checks again with a new revision.

A scoped moderator can publish, request changes or reject a checked resource. The queue exposes the escalation deadline for older items. Moderation writes audit history. Published resources appear in the search index and can be bookmarked, voted on, reported or downloaded. The third distinct report hides the resource and removes it from the search index in the same transaction.

Students can follow courses and set email preferences. Workers will relay the saved events, create inbox entries and send email according to preferences. Unique delivery keys let workers retry without creating duplicate notification records.

## Integration boundaries

Batch corrections use `support_requests` alongside account issues, feedback and other queries. The migration renamed the original table in place so request IDs, previous reviews and historical audit references survive. `reason` holds the student's request text and `review_reason` holds the administrator's decision. Future intake must check the verified requester and apply the existing self-correction policy.

The Next API can call `app_private.edit_contribution` with the verified actor and the complete desired title, description and tag ID list. A metadata edit preserves the current revision and publication state. Changing a file or link starts a new revision and temporarily removes the public listing until reapproval.

For missing course, instructor, term or resource type options, `app_private.request_contribution_option` records the typed text against the student's draft. Moderators see it in the catalogue request queue. Administrators resolve escalated requests to a catalogue entry. The Next API must keep pending required options in draft, return resolved choices/review reasons to its consumer, and validate the selected offering on submission. A future frontend consumes this API; no form is implemented in this phase.

Support and catalogue review helpers write decisions and their audit entries together. A declined catalogue request or a resource rejection or change request requires a reason. Existing moderation and automatic hiding flows also write to the audit log. Future administrative role, suspension and catalogue write endpoints must record their actions in the same transaction. Keep routine draft edits, searches and bookmarks out of the audit log.

- All application tables remain closed to the browser API and the ordinary Supabase application roles. The Next API must verify JWTs and bind each operation to the verified actor. Decide the backend connection role and narrow privileges before exposing endpoints. Database-owner test calls are useful for local SQL verification.
- A database helper checks allowed signup domains, and migration `20261206000500` rechecks the target domain and school lock when Auth writes a pending email change or adopts the new address. Supabase Auth owns passwords, verification and session revocation.
- The Next API and workers still need implementations for file checks, equivalent-file resolution, signed URLs, request intake, admin removal and audit, event relay, notification delivery, and API authorization. The download records count issued download URLs. Already issued URLs remain subject to their short expiry.
- Defaults are September academic rollover, Year 4 before Senior in five-year programmes, and a 15-new-resource daily quota in Pakistan time. Drafts and replacement revisions do not consume quota. Moderator authority follows linked programme courses. Batch is stored on appointments and does not limit which uploaded papers a moderator can see. Confirm this interpretation and the defaults before backend rollout.
- Search ranking boosts use initial weights in SQL. Local concurrency checks passed for submission retries, duplicate hash claims, and reports. Representative search load testing remains pending. No-result logging can be enabled by the backend after deciding which queries to retain.

Open [local Studio](http://127.0.0.1:54323/project/default/editor) and select the `public` schema to inspect these tables. Synthetic fixtures in `supabase/tests/resource_workflow.sql` verify the main link submission and review path and roll back at the end.

## Final architecture boundary (28 November 2026)
Next owns Auth/JWT/RBAC, catalogue/profile/support/admin/resource/search/moderation/notification HTTP,
validated parameterized pg transactions, MinIO presigning, Redis limits and OpenAPI/Swagger.
Go file-check-worker consumes resource.check_requested; notification-worker consumes resource.status_changed
and runs the durable event_outbox relay plus background delivery/digest timers. Jobs use existing fields and
helpers; no new job tables or event topics. SQL search triggers remain authoritative for visibility/indexing.
Application tables/views/helpers remain closed until approved restricted Next and worker grants are added
through a forward migration. No database-owner fallback; no browser direct table access or password columns.
The re-plan changes no schema, migration or remote state. Exact HTTP contracts are in blueprint/ENDPOINTS.md.


## Local runtime connection roles - 29 November 2026

Forward migrations20261129000100-20261129000300 supply nonowner Next, scanner and notification roles.
They do not change application tables or columns. The trusted-server model uses explicit table/column
grants and service-only RLS policies; every HTTP operation still binds its verified actor in Next.
API cannot mark scans passed, scanner has no Auth/profile access, and notification cannot mutate resources.
Migration `20261206000400` moves runtime identity reads behind the private by-ID function
`app_private.auth_user(uuid)`. It returns only ID, email, and confirmation timestamp to the API and
notification roles. The function runs as `postgres` with an empty search path. The active-student
helper retains invoker privileges and calls this lookup.
See [runtime permissions](../../infra/postgres/RUNTIME-ACCESS.md) and [local stack](../../infra/README.md).

## Verified-domain school enforcement - 29 November 2026
Migration 20261129000400_lock_profile_school_to_email_domain.sql adds school_change to support_requests.category, requested_school_id (FK schools), internal school_change_domain (verified domain captured by trigger), a payload/category constraint and one-pending-school-request unique index. Request school/domain/user/reason are immutable after submission.

school_change_overrides is an append-only RLS table: request_id PK/FK support_requests, user_id FK profiles, school_id FK schools, email_domain, approved_by FK profiles, approved_at and reason. Runtime API has SELECT only; browser and worker roles have no access. The narrowly scoped SECURITY DEFINER review_support_request verifies the administrator and current verified domain, locks requester then request, checks active target school/campus, inserts an override on approval and appends the support audit in one transaction. Audit details include requested_school_id and school_override_granted. Batch corrections retain their prior behavior. Approval never guesses a programme or changes the profile automatically.

assert_profile_school(actor,programme) compares the programme's school to the verified Auth domain mapping, permitting an exact user/domain/school override or a NULL domain school_id. The profile trigger enforces the check even for trusted direct SQL. Additional triggers recheck affected profiles on Auth email/confirmation changes, programme school reassignment and domain insertion/remapping. Academic statements share advisory lock 689731247 before row writes; API academic mutations acquire the same fence before actor/profile locks. Mismatches raise SQLSTATE 23514, constraint profiles_email_domain_school_lock, mapped to HTTP 422 school_locked_to_email_domain. A stale requester domain at review raises 409 school_change_domain_changed.

No duplicate campus/school columns are added to profiles. Existing rows are not silently rewritten. Domains remain exact and case-normalized; an inactive mapped domain retains its profile lock. NULL mappings impose no school restriction. Overrides remain historical and do not follow email-domain changes. Run scripts/test-api-core.sh for SQL and Vitest regressions; infra/tests/domain_lock.py verifies real local Auth and Kong HTTP flows.


## Runtime settings

`public.app_settings` holds one registered row per policy key. Runtime roles can read it. Only the administrator-checked patch function can write through the application. A change updates the legacy `platform_settings` projection when existing quota, moderation or profile SQL uses that row, records the previous and current values in the immutable audit log, and queues `settings.changed` in the same transaction. Existing schemas and data remain in place.

Search weights are applied at query time to the existing indexed vectors. The upload quota and report threshold remain transactionally enforced in PostgreSQL. The private verification function returns a boolean so the API role needs no access to Auth token columns. The native Auth ceiling, password floor, upload byte/slot ceilings and enforced clean-file rules remain deployment or protocol safety limits.

## Content checks

Migration `20261206000200` stores the current revision’s content check result in `public.resource_revisions.content_check`. `app_private.content_check_jobs` stores claims and attempts. The scanner enqueues after passing file checks, and the existing outbox relay delivers the job ID. The content worker login can execute only claim, retry and completion functions for this workflow. It reads checked files through a separate clean-bucket credential. The completion transaction records scores and evaluates the current settings before moving the resource to `pending_review`. Exhausted attempts retain metadata and objects in `check_failed`.
