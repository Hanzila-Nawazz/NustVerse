# `frontend/src/lib/domain/catalogue.ts`

## Purpose and exports
Server-only `catalogue` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `listCampuses` (GET /api/v1/catalogue/campuses): Read public.campuses; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<Campus>. Jobs: none.
- `listSchools` (GET /api/v1/catalogue/schools): Read public.schools; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<School>. Jobs: none.
- `listProgrammes` (GET /api/v1/catalogue/programmes): Read public.programmes; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<Programme>. Jobs: none.
- `listCourses` (GET /api/v1/catalogue/courses): Read public.courses; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<Course>. Jobs: none.
- `listInstructors` (GET /api/v1/catalogue/instructors): Read public.instructors; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<Instructor>. Jobs: none.
- `listTerms` (GET /api/v1/catalogue/terms): Read public.terms; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<Term>. Jobs: none.
- `listResourceTypes` (GET /api/v1/catalogue/resource-types): Read public.resource_types; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<ResourceType>. Jobs: none.
- `listOfferings` (GET /api/v1/catalogue/offerings): Read public.course_offerings; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Return 200 ListResponse<CourseOffering>. Jobs: none.
- `listTags` (GET /api/v1/catalogue/tags): Read public.tags; active choices by default. include_inactive=true allowed only for administrator; hierarchy/filter predicates parameterized. Students see tags with created_by NULL (administrator or seeded) plus tags they created; moderators, administrators and custom roles with catalogue view see every tag (`seesAllTags`). Resource detail and search still show every tag a resource carries. Return 200 ListResponse<Tag>. Jobs: none.
- `createTag` (POST /api/v1/tags): Student create-or-return by normalised name (trim, lowercase, single spaces) against the unique lower(name) index; new rows record created_by (migration 20261212000400). Existing inactive tag returns 409 tag_inactive. Per-student limit 20 per hour through deps.rateLimit key tags:<actor id>. Return 201 Tag. Jobs: none.
- `getCourse` (GET /api/v1/catalogue/courses/{id}): Read public.courses with programme_courses and course_aliases; no semester grouping. Return 200 CourseDetail. Jobs: none.
- `createCatalogueRequest` (POST /api/v1/catalogue/requests): For resource_id call app_private.request_contribution_option(actor,resource_uuid,option_kind,option_name,option_code), then persist optional details in same transaction; only owned draft/changes_requested. Without resource_id insert requester programme request. Kind course/instructor/term/resource_type, one open choice per draft/kind. Return 201 CatalogueRequest. Jobs: none.
- `listMyCatalogueRequests` (GET /api/v1/me/catalogue-requests): Own public.catalogue_requests with saved review_reason and resolved IDs. Return 200 ListResponse<CatalogueRequest>. Jobs: none.
- `catalogueQueue` (GET /api/v1/catalogue/requests/queue): Moderators see pending_moderator requests in their programme scopes. Administrators see every open request, so a programme without a moderator does not block one. Return 200 ListResponse<CatalogueRequest>. Jobs: none.
- `reviewCatalogueRequest` (POST /api/v1/catalogue/requests/{id}/review): Call app_private.review_catalogue_request(actor,request_uuid,decision,reason,resolved_id). A scoped moderator only moves another student's request from pending_moderator to pending_admin; an administrator may set approved/rejected at either stage. Approval takes either resolved_id or new_entry; new_entry adds the course, instructor, term or type in the same transaction, linked to the request's programme or its school. Rejection reason required. Validate resolved row type and active hierarchy; do not silently apply offering to student draft. Return 200 CatalogueRequest. Jobs: none.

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
Implemented all 14 operations. Terms have no is_active filter. Offerings have no is_active column and filter their course/school/campus and known instructor instead. include_inactive is explicitly accepted only on catalogue types with active flags and requires current administrator role. Resolved courses must be active and linked to the requesting programme; resolved instructors must be active and linked to its active school. Term/type resolutions are checked against their exact tables. Review never changes the draft offering.

## Runtime settings

Administrators can include inactive offering choices with include_inactive=true to inspect or correct historical offerings.

## Custom review roles - 12 December 2026
The catalogue queue and stage-one review use `reviewsByScope(actor)` instead of the built-in moderator role alone, so custom review holders with scopes act like moderators. Stage two stays with built-in administrators.
