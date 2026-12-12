# NustVerse HTTP endpoint contract

Owner decision, 28 November 2026: Next.js in frontend/ serves every application HTTP endpoint.
Go runs NATS background work and internal health/metrics only. This list defines the release scope.
The submitted SRS file is an index; IDs derive from PROJECT_CONTEXT.md and schema docs, not an unavailable original.
No community, chat, AI, mentorship, opportunities, mobile, Qalam/LMS or general UI endpoints.

## Conventions
All paths below start /api/v1; braces denote UUID path segments except role and the dotted settings key.
JSON snake_case. Schema names refer to [wire DTOs](../frontend/src/lib/contracts.ts.md),
which define every named request/response and query. `Page` means page integer >=1 default 1,
per_page 1..100 default 20. Every potentially growing list is paginated, including catalogue.
`ListResponse<T>` = {items:T[],pagination:{page,per_page,total?,has_more}};
`ItemsResponse<T>` = {items:T[]} only for bounded suggestions. Empty lists use [].
Timestamps ISO-8601 UTC; UUIDs strings; nullable output fields omitted per DTOs.
Request column names describe API projections, not new database columns. Every write uses verified actor ID.
All endpoints use standardized ErrorResponse except Supabase HookError; 204 has no body.

Guards: Public no user JWT; Token validates Supabase bearer token even before onboarding;
Verified also requires confirmed email and nonsuspended account; Student also requires complete academic profile;
Owner adds ownership/lineage checks; Reviewer adds moderator course/programme scope or administrator;
Admin requires administrator platform role from DB. Appeal = verified token, existing profile, suspension allowed.
Internal = private-network operations only, blocked at public Kong. Hook = signature-authenticated private webhook,
blocked at public Kong. A valid Supabase authenticated claim alone grants no platform privilege.
Onboarding catalogue campus/school/programme reads use Verified to avoid circular profile requirements.
No guests can browse resources. All protected responses Cache-Control: no-store.

Errors: 400 malformed JSON/path/query; 401 unauthorized; 403 email_not_verified/account_suspended/
profile_incomplete/forbidden/own_resource; 404 not_found (including non-owned private objects);
409 conflict/invalid_state/duplicate_report/idempotency_conflict/upload_not_finalized; 413 payload_too_large;
415 unsupported_media_type; 422 validation_error; 429 rate_limited/upload_quota_exceeded;
500 internal_error; 503 dependency_unavailable. Never serialize raw SQL/Auth/storage errors.
Every handler declares applicable errors in OpenAPI. 405 has Allow header; CORS OPTIONS is cross-cutting,
not an additional business endpoint. Next defaults to 10/min/IP for public Auth, 120/min per authenticated actor and 60/min per actor for search and signing. The active settings may change these limits. Kong retains an independent IP ceiling. A 429 includes Retry-After.

Request limits: JSON 64KiB, strings trimmed/bounded; q<=200, descriptions/details<=10000, reasons 1..2000;
strict Zod objects reject actor_id/roles/status overrides; webhook allows extra documented provider fields.
Title 5..120 at submission, incomplete drafts <=120; 5 distinct active tags; 1..5 files of 1..26214400 bytes
or exactly one HTTP(S) link, never server-fetch links. File types PDF/DOCX/PPTX/XLSX/JPG/PNG/ZIP.
Profile admission year 1900..9999, section 1..30, display_name 1..120, residence hostellite/day_scholar.
Catalogue validation also mirrors SQL CHECK constraints. Use parameterized pg with explicit transactions.
Search fixed 20/page, max page 500. Idempotency-Key header, when supplied, equals body UUID;
only submission has persisted resource_submissions idempotency, never promise generic replay safety.

Go job column names durable consumers and migration event_outbox topics. No synchronous NATS RPC.
Status-changing writes publish through the durable outbox. The notification-worker owns relay and retry;
HTTP acceptance does not connect to NATS. This avoids broker latency on committed API writes.
Automatic database search triggers remain authoritative and synchronous, preventing hidden-resource leaks.

## Endpoint inventory

| Operation | Method | Path | Auth | Request/query | Response | SRS IDs | Go job |
| --- | --- | --- | --- | --- | --- | --- | --- |
| allowedDomains | GET | /api/v1/auth/allowed-domains | Public | none | 200 AllowedDomainsResponse | AUTH1 | none |
| register | POST | /api/v1/auth/register | Public | {email} | 202 {verification_required:true,email} | AUTH1-5 | none |
| login | POST | /api/v1/auth/login | Public | {email,password} | 200 SessionTokens | AUTH2-4 | none |
| startAzureOAuth | POST | /api/v1/auth/oauth/azure/start | Public | {redirect_origin,code_challenge} | 200 {authorize_url} | AUTH1,AUTH3-5 | none |
| finishAzureOAuth | POST | /api/v1/auth/oauth/callback | Public | {code,code_verifier} | 200 SessionTokens | AUTH1,AUTH3-5 | none |
| refreshSession | POST | /api/v1/auth/refresh | Public | {refresh_token} | 200 SessionTokens | AUTH3-4 | none |
| logout | POST | /api/v1/auth/logout | Token | none | 204 | AUTH3-4 | none |
| verifyEmail | POST | /api/v1/auth/verify | Public | {token_hash,type,password?} | 200 SessionTokens or {email_change_pending} | AUTH3-4 | none |
| resendVerification | POST | /api/v1/auth/resend | Public | {email} | 202 {verification_required:true,email} | AUTH3-4 | none |
| requestPasswordReset | POST | /api/v1/auth/password-reset | Public | {email} | 202 {accepted:true,email} | AUTH2-4 | none |
| requestEmailChange | POST | /api/v1/auth/email-change | Verified | {email} | 202 {verification_required:true} | AUTH1 AUTH3-4 | none |
| requestReauthentication | POST | /api/v1/auth/reauthenticate | Verified | none | 202 {verification_required:true} | AUTH2 SEC2 | none |
| changePassword | PATCH | /api/v1/auth/password | Verified | {password,nonce?} | 204 | AUTH2 SEC2 | none |
| beforeUserCreated | POST | /api/v1/auth/hooks/before-user-created | Hook | Supabase {user:{id,email},metadata?:object} | 200 {} or HookError | AUTH1 SEC6-8 | none |
| getMyProfile | GET | /api/v1/me/profile | Token | none | 200 MyProfile | PROF1-6 AUTH5 | none |
| getMyPermissions | GET | /api/v1/me/permissions | Verified | none | 200 MyPermissions | AUTH5 ADM2 | none |
| upsertMyProfile | PUT | /api/v1/me/profile | Verified | UpsertProfileInput | 200 MyProfile | PROF1-6 AUTH5 | none |
| createAvatarUploadURL | POST | /api/v1/me/avatar/upload-url | Verified | AvatarUploadInput | 201 AvatarUploadTarget | PROF3 SEC5 SEC7 | none |
| setAvatar | PUT | /api/v1/me/avatar | Verified | SetAvatarInput | 200 MyProfile | PROF3 SEC5 SEC7 | none |
| removeAvatar | DELETE | /api/v1/me/avatar | Verified | none | 200 MyProfile | PROF3 SEC5 | none |
| changeOwnBatch | POST | /api/v1/me/batch | Student | {admission_year:integer} | 200 MyProfile | PROF5 | none |
| getPublicProfile | GET | /api/v1/users/{id} | Student | path id:uuid | 200 PublicProfile | PROF3-6 SEC7 | none |
| listUserResources | GET | /api/v1/users/{id}/resources | Student | path id:uuid; Page | 200 ListResponse<ContributionSummary> | PROF6 RES1 PER4 | none |
| createSupport | POST | /api/v1/me/support-requests | Appeal | CreateSupportRequestInput | 201 SupportRequest | PROF5 ADM2 | none |
| listMySupport | GET | /api/v1/me/support-requests | Appeal | Page | 200 ListResponse<SupportRequest> | PROF5 ADM2 | none |
| listCampuses | GET | /api/v1/catalogue/campuses | Verified | Page | 200 ListResponse<Campus> | CAT1 PROF1 | none |
| listSchools | GET | /api/v1/catalogue/schools | Verified | Page; campus_id?:uuid | 200 ListResponse<School> | CAT1 PROF1 | none |
| listProgrammes | GET | /api/v1/catalogue/programmes | Verified | Page; school_id?:uuid | 200 ListResponse<Programme> | CAT1-2 PROF1 | none |
| listCourses | GET | /api/v1/catalogue/courses | Student | CourseQueryParams | 200 ListResponse<Course> | CAT2-4 SRCH1-2 | none |
| listInstructors | GET | /api/v1/catalogue/instructors | Student | InstructorQueryParams | 200 ListResponse<Instructor> | CAT3 | none |
| listTerms | GET | /api/v1/catalogue/terms | Student | Page | 200 ListResponse<Term> | CAT3 | none |
| listResourceTypes | GET | /api/v1/catalogue/resource-types | Student | Page | 200 ListResponse<ResourceType> | UPL1 ADM1 | none |
| listOfferings | GET | /api/v1/catalogue/offerings | Student | OfferingQueryParams | 200 ListResponse<CourseOffering> | CAT3-4 UPL1 | none |
| listTags | GET | /api/v1/catalogue/tags | Student | Page; q?:string | 200 ListResponse<Tag> | UPL1 ADM1 | none |
| createTag | POST | /api/v1/tags | Student | CreateStudentTagInput | 201 Tag | UPL1 | none |
| getCourse | GET | /api/v1/catalogue/courses/{id} | Student | path id:uuid | 200 CourseDetail | CAT2-4 | none |
| createCatalogueRequest | POST | /api/v1/catalogue/requests | Student | CreateCatalogueRequestInput | 201 CatalogueRequest | CAT5 UPL6 | none |
| listMyCatalogueRequests | GET | /api/v1/me/catalogue-requests | Student | Page; resource_id?:uuid | 200 ListResponse<CatalogueRequest> | CAT5 UPL6 | none |
| catalogueQueue | GET | /api/v1/catalogue/requests/queue | Reviewer | CatalogueRequestQueueQuery | 200 ListResponse<CatalogueRequest> | CAT5 MOD1 ADM2 | none |
| reviewCatalogueRequest | POST | /api/v1/catalogue/requests/{id}/review | Reviewer | ReviewCatalogueRequestInput | 200 CatalogueRequest | CAT5 ADM2 ADM4 | none |
| getQuota | GET | /api/v1/me/upload-quota | Student | none | 200 UploadQuotaStatus | UPL8 | none |
| getDashboardStats | GET | /api/v1/me/dashboard-stats | Student | weeks_ago?:0..8 (default 0) | 200 DashboardStats | UPL5-7 RES3-6 NOTF4 | none |
| listMyResources | GET | /api/v1/me/resources | Student | Page; status?:ResourceStatus | 200 ListResponse<ContributionSummary> | UPL5-7 PER4 | none |
| createDraft | POST | /api/v1/resources/drafts | Student | CreateDraftInput | 201 ContributionDetail | UPL1 UPL5-6 | none |
| manageContribution | GET | /api/v1/resources/{id}/manage | Owner | path id:uuid | 200 ContributionDetail | UPL5-7 CHK3-6 | none |
| updateDraft | PATCH | /api/v1/resources/{id}/draft | Owner | UpdateDraftInput | 200 ContributionDetail | UPL5-6 | none |
| deleteDraft | DELETE | /api/v1/resources/{id}/draft | Owner | path id:uuid | 204 | UPL5 | none |
| editMetadata | PATCH | /api/v1/resources/{id}/metadata | Owner | EditMetadataInput | 200 ContributionDetail | UPL7 | content-check-worker on published text edits |
| createRevision | POST | /api/v1/resources/{id}/revisions | Owner | CreateRevisionInput | 201 ResourceRevisionView | UPL2-3 UPL7 | none |
| uploadURL | POST | /api/v1/resources/{id}/revisions/{revisionId}/upload-urls | Owner | CreateUploadSessionInput | 201 UploadSessionResponse | UPL2 UPL4 | none |
| completeUpload | POST | /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete | Owner | {session_id:uuid} | 200 ResourceFileView | UPL4 CHK7 | none |
| removeDraftFile | DELETE | /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId} | Owner | path UUIDs | 204 | UPL2 UPL5 | none |
| submitResource | POST | /api/v1/resources/{id}/submit | Owner | SubmitInput with optional Idempotency-Key matching idempotency_key | 202 SubmitResult | UPL1-8 CHK1-7 | file-check-worker via resource.check_requested, then content-check-worker, plus notification-worker via resource.status_changed |
| getResource | GET | /api/v1/resources/{id} | Student | path id:uuid | 200 ResourceDetail | RES1-3 CHK7 | none |
| relatedResources | GET | /api/v1/resources/{id}/related | Student | path id:uuid; Page | 200 ListResponse<RelatedResource> | RES7 PER4 | none |
| downloadURL | POST | /api/v1/resources/{id}/files/{fileId}/download-url | Student | DownloadURLInput | 201 DownloadURLResponse | RES2-3 CHK7 | none |
| listBookmarks | GET | /api/v1/me/bookmarks | Student | Page | 200 ListResponse<BookmarkItem> | RES4 PER4 | none |
| addBookmark | PUT | /api/v1/resources/{id}/bookmark | Student | path id:uuid | 200 BookmarkStatusResponse | RES4 | none |
| removeBookmark | DELETE | /api/v1/resources/{id}/bookmark | Student | path id:uuid | 200 BookmarkStatusResponse | RES4 | none |
| addHelpful | PUT | /api/v1/resources/{id}/helpful | Student | path id:uuid | 200 HelpfulVoteResult | RES5 | none |
| removeHelpful | DELETE | /api/v1/resources/{id}/helpful | Student | path id:uuid | 200 HelpfulVoteResult | RES5 | none |
| reportResource | POST | /api/v1/resources/{id}/reports | Student | CreateReportInput | 201 ReportResult; 403 own_resource on own upload | RES6 MOD5 | notification-worker via resource.status_changed if hidden |
| search | GET | /api/v1/search | Student | SearchQueryParams | 200 ListResponse<SearchResultItem> | SRCH1-9 PER1 PER4 | none |
| suggestions | GET | /api/v1/search/suggestions | Student | q:string <=200 | 200 ItemsResponse<SearchSuggestion> | SRCH7 | none |
| notifications | GET | /api/v1/me/notifications | Student | Page; unread_only?:boolean | 200 ListResponse<NotificationItem> | NOTF1-5 | none |
| unreadCount | GET | /api/v1/me/notifications/unread-count | Student | none | 200 UnreadCountResponse | NOTF5 | none |
| readNotification | POST | /api/v1/me/notifications/{id}/read | Student | path id:uuid | 200 {id:uuid,read_at:timestamp} | NOTF5 | none |
| readAllNotifications | POST | /api/v1/me/notifications/read-all | Student | none | 200 MarkAllReadResponse | NOTF5 | none |
| getPreferences | GET | /api/v1/me/notification-preferences | Student | none | 200 NotificationPreferences | NOTF6 | none |
| putPreferences | PUT | /api/v1/me/notification-preferences | Student | UpdatePreferencesInput | 200 NotificationPreferences | NOTF6 | none |
| listFollows | GET | /api/v1/me/course-follows | Student | Page | 200 ListResponse<CourseFollowItem> | NOTF4 | none |
| follow | PUT | /api/v1/courses/{id}/follow | Student | path id:uuid | 200 {course_id:uuid,following:true} | NOTF4 | none |
| unfollow | DELETE | /api/v1/courses/{id}/follow | Student | path id:uuid | 200 {course_id:uuid,following:false} | NOTF4 | none |
| moderationQueue | GET | /api/v1/moderation/queue | Reviewer | Page; course_id?:uuid | 200 ListResponse<ModerationQueueItem> | MOD1-2 MOD7 | none |
| listReports | GET | /api/v1/moderation/reports | Reviewer | Page; programme_id?:uuid | 200 ListResponse<ReportedResourceItem> | MOD5 RES6 | none |
| dismissReports | POST | /api/v1/moderation/reports/{resourceId}/dismiss | Reviewer | path resourceId:uuid; DismissReportsInput | 200 DismissReportsResult | MOD5 MOD6 | none |
| flaggedAccounts | GET | /api/v1/moderation/flagged-accounts | Reviewer | PaginationQuery | 200 ListResponse<FlaggedAccount> | MOD5 MOD6 | none |
| requestSuspension | POST | /api/v1/moderation/flagged-accounts/{id}/suspension-requests | Reviewer | ReasonRequest | 201 SuspensionRequest | MOD5 ADM2 | none |
| moderationDetail | GET | /api/v1/moderation/resources/{id} | Reviewer | path id:uuid | 200 ModerationResourceDetail | MOD1-7 CHK3-7 | none |
| moderationPreview | POST | /api/v1/moderation/resources/{id}/files/{fileId}/preview-url | Reviewer | path UUIDs | 201 {file_id:uuid,url:string,expires_at:timestamp} | MOD3 RES2 CHK7 | none |
| reviewResource | POST | /api/v1/moderation/resources/{id}/review | Reviewer | ReviewResourceInput | 200 {resource_id:uuid,status:ResourceStatus} | MOD3-7 ADM4 | notification-worker via resource.status_changed |
| resourceHistory | GET | /api/v1/moderation/resources/{id}/history | Reviewer | Page | 200 ListResponse<AuditLogEntry> | MOD6 ADM4 | none |
| escalated | GET | /api/v1/admin/moderation/escalated | Admin | Page | 200 ListResponse<ModerationQueueItem> | MOD7 | none |
| hiddenResources | GET | /api/v1/admin/resources/hidden | Admin | Page | 200 ListResponse<ContributionSummary> | ADM3 MOD5 | none |
| noResultQueries | GET | /api/v1/admin/no-result-queries | Admin | Page | 200 ListResponse<NoResultQuerySummary> | ADM5 SRCH9 | none |
| removeResource | DELETE | /api/v1/admin/resources/{id} | Admin | ReasonRequest | 204 | ADM3 MOD5 ADM4 | none |
| createAdminCampus | POST | /api/v1/admin/campuses | Admin | CreateCampusInput | 201 Campus | CAT1 ADM1 ADM4 | none |
| updateAdminCampus | PATCH | /api/v1/admin/campuses/{id} | Admin | UpdateCampusInput | 200 Campus | CAT1 ADM1 ADM4 | none |
| createAdminSchool | POST | /api/v1/admin/schools | Admin | CreateSchoolInput | 201 School | CAT1 ADM1 ADM4 | none |
| updateAdminSchool | PATCH | /api/v1/admin/schools/{id} | Admin | UpdateSchoolInput | 200 School | CAT1 ADM1 ADM4 | none |
| createAdminProgramme | POST | /api/v1/admin/programmes | Admin | CreateProgrammeInput | 201 Programme | CAT1-2 ADM1 ADM4 | none |
| updateAdminProgramme | PATCH | /api/v1/admin/programmes/{id} | Admin | UpdateProgrammeInput | 200 Programme | CAT1-2 ADM1 ADM4 | none |
| createAdminCourse | POST | /api/v1/admin/courses | Admin | CreateCourseInput | 201 Course | CAT2 CAT6 ADM1 ADM4 | none |
| updateAdminCourse | PATCH | /api/v1/admin/courses/{id} | Admin | UpdateCourseInput | 200 Course | CAT2 CAT6 ADM1 ADM4 | none |
| createAdminInstructor | POST | /api/v1/admin/instructors | Admin | CreateInstructorInput | 201 Instructor | CAT3 ADM1 ADM4 | none |
| updateAdminInstructor | PATCH | /api/v1/admin/instructors/{id} | Admin | UpdateInstructorInput | 200 Instructor | CAT3 ADM1 ADM4 | none |
| createAdminResourceType | POST | /api/v1/admin/resource-types | Admin | CreateResourceTypeInput | 201 ResourceType | ADM1 UPL1 ADM4 | none |
| updateAdminResourceType | PATCH | /api/v1/admin/resource-types/{id} | Admin | UpdateResourceTypeInput | 200 ResourceType | ADM1 UPL1 ADM4 | none |
| createAdminAllowedDomain | POST | /api/v1/admin/domains | Admin | CreateAllowedDomainInput | 201 AllowedEmailDomain | AUTH1 ADM1 ADM4 | none |
| updateAdminAllowedDomain | PATCH | /api/v1/admin/domains/{id} | Admin | UpdateAllowedDomainInput | 200 AllowedEmailDomain | AUTH1 ADM1 ADM4 | none |
| createAdminTag | POST | /api/v1/admin/tags | Admin | CreateTagInput | 201 Tag | UPL1 ADM1 ADM4 | none |
| updateAdminTag | PATCH | /api/v1/admin/tags/{id} | Admin | UpdateTagInput | 200 Tag | UPL1 ADM1 ADM4 | none |
| adminDomains | GET | /api/v1/admin/domains | Admin | Page | 200 ListResponse<AllowedEmailDomain> | AUTH1 ADM1 | none |
| listSettings | GET | /api/v1/admin/settings | Admin | none | 200 SettingsResponse | ADM4 | none |
| patchSetting | PATCH | /api/v1/admin/settings/{key} | Admin | PatchSettingInput | 200 AppSetting | ADM4 | none |
| updateTerm | PATCH | /api/v1/admin/terms/{id} | Admin | UpdateTermInput | 200 Term | CAT3 ADM1 ADM4 | none |
| updateOffering | PATCH | /api/v1/admin/offerings/{id} | Admin | UpdateOfferingInput | 200 CourseOffering | CAT3 ADM1 ADM4 | none |
| createTerm | POST | /api/v1/admin/terms | Admin | CreateTermInput | 201 Term | CAT3 ADM1 ADM4 | none |
| createOffering | POST | /api/v1/admin/offerings | Admin | CreateOfferingInput | 201 CourseOffering | CAT3 ADM1 ADM4 | none |
| mergeOfferings | POST | /api/v1/admin/offerings/merge | Admin | MergeOfferingsInput | 200 MergeOfferingsResponse | CAT3 ADM1 ADM4 | none |
| linkCoursesProgrammes | POST | /api/v1/admin/courses/{id}/programmes | Admin | LinkCourseProgrammeRequest | 204 | CAT2-3 CAT6 ADM1 ADM4 | none |
| unlinkCoursesProgrammes | DELETE | /api/v1/admin/courses/{id}/programmes/{programmeId} | Admin | ReasonRequest | 204 | CAT2-3 CAT6 ADM1 ADM4 | none |
| linkCoursesAliases | POST | /api/v1/admin/courses/{id}/aliases | Admin | AddCourseAliasRequest | 201 CourseAlias | CAT2-3 CAT6 ADM1 ADM4 | none |
| unlinkCoursesAliases | DELETE | /api/v1/admin/courses/{id}/aliases/{aliasId} | Admin | ReasonRequest | 204 | CAT2-3 CAT6 ADM1 ADM4 | none |
| linkInstructorsSchools | POST | /api/v1/admin/instructors/{id}/schools | Admin | LinkInstructorSchoolRequest | 204 | CAT2-3 CAT6 ADM1 ADM4 | none |
| unlinkInstructorsSchools | DELETE | /api/v1/admin/instructors/{id}/schools/{schoolId} | Admin | ReasonRequest | 204 | CAT2-3 CAT6 ADM1 ADM4 | none |
| adminUsers | GET | /api/v1/admin/users | Admin | AdminUserQuery | 200 ListResponse<AdminUserSummary> | ADM2 SEC7 | none |
| grantRole | POST | /api/v1/admin/users/{id}/roles | Admin | GrantRoleRequest (role_code: any existing code except student) | 200 AdminUserSummary | AUTH5 ADM2 ADM4 | none |
| revokeRole | DELETE | /api/v1/admin/users/{id}/roles/{role} | Admin | ReasonRequest; role: any existing code except student | 204 | AUTH5 ADM2 ADM4 | none |
| listRoles | GET | /api/v1/admin/roles | Admin | none | 200 {items:RoleSummary[]} | AUTH5 ADM2 | none |
| createRole | POST | /api/v1/admin/roles | Admin | CreateRoleInput | 201 RoleSummary | AUTH5 ADM2 ADM4 | none |
| updateRole | PATCH | /api/v1/admin/roles/{code} | Admin | UpdateRoleInput | 200 RoleSummary | AUTH5 ADM2 ADM4 | none |
| deleteRole | DELETE | /api/v1/admin/roles/{code} | Admin | ReasonRequest | 204 | AUTH5 ADM2 ADM4 | none |
| roleUsers | GET | /api/v1/admin/roles/{code}/users | Admin | path code; Page | 200 ListResponse<AdminUserSummary> | AUTH5 ADM2 | none |
| replaceScopes | PUT | /api/v1/admin/users/{id}/moderator-scopes | Admin | ReplaceModeratorScopesRequest | 200 AdminUserSummary | MOD1 ADM2 ADM4 | none |
| suspendUser | POST | /api/v1/admin/users/{id}/suspend | Admin | ReasonRequest | 200 AdminUserSummary | ADM2 ADM4 SEC3 | none |
| unsuspendUser | POST | /api/v1/admin/users/{id}/unsuspend | Admin | ReasonRequest | 200 AdminUserSummary | ADM2 ADM4 SEC3 | none |
| adminSupport | GET | /api/v1/admin/support-requests | Admin | AdminSupportRequestQuery | 200 ListResponse<SupportRequestAdminView> | PROF5 ADM2 | none |
| reviewSupport | POST | /api/v1/admin/support-requests/{id}/review | Admin | ReviewSupportRequestInput | 200 SupportRequest | PROF5 ADM2 ADM4 | none |
| listSuspensionRequests | GET | /api/v1/admin/suspension-requests | Admin | PaginationQuery, status? | 200 ListResponse<SuspensionRequest> | ADM2 | none |
| reviewSuspension | POST | /api/v1/admin/suspension-requests/{id}/review | Admin | approve:boolean; reason:string | 200 SuspensionRequest | ADM2 ADM4 SEC3 | none |
| auditLogs | GET | /api/v1/admin/audit-logs | Admin | AuditLogQuery | 200 ListResponse<AuditLogEntry> | ADM4 | none |
| stats | GET | /api/v1/admin/stats | Admin | none | 200 AdminStats | ADM5 | none |
| healthz | GET | /api/v1/healthz | Public | none | 200 {status:"ok"} | REL1 | none |
| readyz | GET | /api/v1/readyz | Internal | none | 200 {status:"ready"} or 503 {status:"unready"} | REL1 | none |
| openapi | GET | /api/v1/openapi.json | Public | none | 200 OpenAPI 3.1 JSON | MNT1-3 | none |
| swagger | GET | /api/v1/docs | Public | none | 200 text/html Swagger UI | MNT1-3 | none |

## Scope and schema reconciliation
- Added API auth/session routes because the backend now owns the browser's former Supabase calls.
- Public profile uploads and scoped clean-file moderation previews are required for PROF6 and MOD3;
  previously only UI/embedded detail contracts implied them. No quarantine access added.
- Retain existing admin catalogue create/update, link/alias, offering-merge, role/suspension, support,
  moderation, follow, notification and search analytics capabilities; no generic table CRUD endpoint.
- Terms and offerings remain create/merge as existing blueprints specified; corrections use offering merge,
  no arbitrary deletion of referenced catalogue history. Used entities retire through is_active where available.
- Search boosts in migration 007 are constants, despite SRCH configurability wording. Expose no imaginary
  settings endpoint/columns. A future approved forward migration is needed before configurable weights ship.
- Current migrations revoke backend access and define no runtime roles/grants. Agree and add a restricted
  grants migration before integration; this docs phase neither selects owner credentials nor changes SQL.
- Auth domain hook, 24h email expiry, HTTPS, Kong key rotation and restricted grants must be verified locally
  before release. No hosted or remote operation is authorized by this blueprint.

## Go operational exceptions
Application endpoints above belong to Next. Each retained Go worker also exposes only the following
private operational handlers, defined in services/pkg/telemetry siblings, never Kong-routed:

| Method | Worker-local path | Auth | Response | SRS | Job trigger |
| --- | --- | --- | --- | --- | --- |
| GET | /healthz | private probe network | 200 {status:"ok",service,version?,timestamp} | REL1 | none |
| GET | /readyz | private probe network | 200 HealthReport or 503 degraded/draining | REL1 | none |
| GET | /metrics | private scraper network | 200 text/plain Prometheus counters/gauges | MNT1-3 REL1 | none |

HEALTH_ADDR=:8080 inside each worker container; no host/public port. These operational exceptions are not
Next business route targets and do not add any public application method to the 137-method inventory.

## One account per student (owner decision 12 December 2026)
- A student address has the form `name.<programme letters><2-digit year><school abbreviation>` on an active domain mapped to that school, for example `aakbar.bese24seecs@seecs.edu.pk`. Register, login, resend, password reset and email change treat it as `<local>@student.nust.edu.pk`, the address Microsoft sign-in uses, so Auth links both methods on one verified email. Every other address is used as typed, including staff addresses, a suffix that does not match the domain and an abbreviation shared by two schools.
- `email` in the register, resend and password reset responses is the inbox to open. It comes from the typed address only.
- Register for an existing confirmed account returns the normal response and then mails a password reset link to that inbox. A matching prefix never grants access; only the inbox link or Microsoft sign-in does.
- Login tries the student address, then the typed address, so older accounts verified on a school address still work. Password reset mails each of the two addresses that has an account.

## Institutional school lock (owner decision 29 November 2026)
- A verified student-pattern address on student.nust.edu.pk locks to the school named by its suffix when exactly one school has that abbreviation and that school has a mapped email domain. Approved overrides work as for mapped domains and are bound to student.nust.edu.pk. The API enforces this rule; the database triggers cover mapped domains only.
- GET /api/v1/me/profile includes locked_school_id for the verified email domain and approved_school_ids for its audited overrides. Public profile responses do not expose these fields.
- PUT /api/v1/me/profile accepts programme_id, derives school and campus, and rejects a school outside that domain lock/its approved overrides with 422 school_locked_to_email_domain. Error details explain the support flow. NULL allowed_email_domains.school_id imposes no lock. Existing hierarchy/activity and batch rules still apply.
- POST /api/v1/me/support-requests accepts {category:"school_change",requested_school_id:uuid,reason:string}. Nonblank reason required; requested_year forbidden. Other categories forbid requested_school_id. One pending school request per requester; duplicates return 409 conflict. Existing Appeal guard requires a verified account with a profile (suspension allowed). A student can complete their domain school profile before requesting a transfer.
- Own/admin support GET responses include requested_school_id; admin category filtering accepts school_change.
- POST /api/v1/admin/support-requests/{id}/review keeps {approve:boolean,reason:string}. Approval records one immutable domain-bound school_change_overrides row and an audit entry atomically; rejection grants nothing. Approval authorizes only the requested school, then the student chooses its programme using PUT /me/profile. Repeated reviews return 409 invalid_state. Changed verified domain returns 409 school_change_domain_changed; reject the old request and submit a fresh one.
- The database also enforces the lock on direct profile changes, Auth email/confirmation updates, programme school reassignment and domain remapping. These academic statements share a transaction fence to avoid concurrent bypass. Approved grants remain historical and apply only to their recorded user/domain/school. Deactivating a domain stops signup but retains its mapped school lock.

## Content check extension

The moderator queue, escalated queue and reviewer detail include an optional current-revision `content_check` object with provider, available modality scores, thresholds, flag, hold action and check time. A held item remains in `pending_review` and requires approval or rejection. Published title or description edits enqueue a fresh content check.

## Profile avatars (owner decision 12 December 2026)

- POST /api/v1/me/avatar/upload-url accepts {content_type:image/jpeg|image/png|image/webp, byte_size:1..2097152}. It requires an existing profile (403 profile_incomplete otherwise) and returns a SigV4 PUT bound to the exact length and type, valid for at most 10 minutes, for quarantine key `<user id>/<uuid>`, plus `upload_key`. The operation uses the signing rate bucket.
- PUT /api/v1/me/avatar accepts {upload_key}. A key for another account returns 403 forbidden. A missing object, size over 2 MB, declared type outside the three images, or magic bytes that are not JPEG, PNG or WebP (or disagree with the declared type) return 422 invalid_upload. A copy changed during the check returns 409 upload_not_finalized. The API copies the checked bytes into the private avatar bucket under `<user id>/<uuid>`, verifies the copy, records it on the profile, then deletes the quarantine object and the previous avatar after commit. Returns 200 MyProfile.
- DELETE /api/v1/me/avatar clears the avatar and deletes the object after commit. It is idempotent and returns 200 MyProfile.
- MyProfile (GET/PUT /me/profile, POST /me/batch and the avatar operations) and PublicProfile (GET /users/{id}) include `avatar_url`: a signed inline GET of at most 300 seconds with the stored image type, or null. Resource lists and uploader fields do not include avatars.

## Custom roles (owner decision 12 December 2026)

- Migration `20261212000300_custom_roles` adds `roles.name`, `roles.is_system` and `public.role_permissions(role_code, module, can_view, can_edit, can_remove)`. Modules: browse, upload, review, catalogue, users, settings. The three system roles are read-only (409 role_locked on PATCH or DELETE).
- POST /api/v1/admin/roles derives the code from the name (lowercase slug, at most 40 characters). A taken code returns 409 conflict. DELETE returns 409 role_in_use while any user holds the role. Every write needs a reason and is audited as entity_type `role` with `details.role_code`.
- grantRole and revokeRole accept any existing role code except student. An unknown code returns 422.
- Central check (`frontend/src/lib/auth.ts`, `customRoleCheck`, called by `apiRoute` after the guard). Built-in administrators, plain students and scoped built-in moderators on review routes are unchanged. For a custom-role holder, Admin and Reviewer requests map to a module (catalogue: campuses, schools, programmes, courses, instructors, resource-types, tags, domains, terms, offerings, no-result-queries; users: users, roles, support-requests; settings: settings, audit-logs, stats; review: admin moderation, admin resources and every Reviewer route). Student routes map by operation to browse (search, suggestions, resource detail, related, signed download, bookmarks, helpful votes, reports, course pages and follows, public profiles) or upload (drafts, revisions, upload URLs and files, submit, metadata edits, draft deletion, own uploads, quota, catalogue requests). GET or HEAD is view (a signed download is also view), DELETE is remove, other methods are edit. A missing permission or an unmapped admin path returns 403 forbidden. Profile, notifications, settings, auth, catalogue reference lists, dashboard stats and permissions stay open. Role definition writes and grant or revoke of roles stay with built-in administrators.
- Effective permissions: built-in administrators have every flag. Plain students and built-in moderators keep full browse and upload. A student holding any custom role gets browse and upload only from the OR of the custom roles; the built-in student rows stop applying. GET /api/v1/me/permissions returns these flags plus is_admin, is_moderator and has_custom_role for client navigation.
- Moderator scopes can belong to the built-in moderator role or to a held custom role with review view or edit (`moderator_scopes.role_code` names the holding role; a trigger checks it). Such holders get the same scoped resource and catalogue queues as moderators.

