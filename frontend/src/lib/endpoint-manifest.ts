// Edge-safe inventory of implemented operations. No runtime server imports.
import type { Guard } from './auth';
export interface Endpoint { operationId: string; method: string; path: string; guard: Guard; status: number; srs: string }
export const endpoints = [
  {
    "operationId": "allowedDomains",
    "method": "GET",
    "path": "/api/v1/auth/allowed-domains",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH1"
  },
  {
    "operationId": "register",
    "method": "POST",
    "path": "/api/v1/auth/register",
    "guard": "Public",
    "status": 202,
    "srs": "AUTH1-5"
  },
  {
    "operationId": "login",
    "method": "POST",
    "path": "/api/v1/auth/login",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH2-4"
  },
  {
    "operationId": "startAzureOAuth",
    "method": "POST",
    "path": "/api/v1/auth/oauth/azure/start",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH1,AUTH3-5"
  },
  {
    "operationId": "finishAzureOAuth",
    "method": "POST",
    "path": "/api/v1/auth/oauth/callback",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH1,AUTH3-5"
  },
  {
    "operationId": "refreshSession",
    "method": "POST",
    "path": "/api/v1/auth/refresh",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "logout",
    "method": "POST",
    "path": "/api/v1/auth/logout",
    "guard": "Token",
    "status": 204,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "verifyEmail",
    "method": "POST",
    "path": "/api/v1/auth/verify",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "resendVerification",
    "method": "POST",
    "path": "/api/v1/auth/resend",
    "guard": "Public",
    "status": 202,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "requestPasswordReset",
    "method": "POST",
    "path": "/api/v1/auth/password-reset",
    "guard": "Public",
    "status": 202,
    "srs": "AUTH2-4"
  },
  {
    "operationId": "requestEmailChange",
    "method": "POST",
    "path": "/api/v1/auth/email-change",
    "guard": "Verified",
    "status": 202,
    "srs": "AUTH1 AUTH3-4"
  },
  {
    "operationId": "requestReauthentication",
    "method": "POST",
    "path": "/api/v1/auth/reauthenticate",
    "guard": "Verified",
    "status": 202,
    "srs": "AUTH2 SEC2"
  },
  {
    "operationId": "changePassword",
    "method": "PATCH",
    "path": "/api/v1/auth/password",
    "guard": "Verified",
    "status": 204,
    "srs": "AUTH2 SEC2"
  },
  {
    "operationId": "beforeUserCreated",
    "method": "POST",
    "path": "/api/v1/auth/hooks/before-user-created",
    "guard": "Hook",
    "status": 200,
    "srs": "AUTH1 SEC6-8"
  },
  {
    "operationId": "getMyProfile",
    "method": "GET",
    "path": "/api/v1/me/profile",
    "guard": "Token",
    "status": 200,
    "srs": "PROF1-6 AUTH5"
  },
  {
    "operationId": "upsertMyProfile",
    "method": "PUT",
    "path": "/api/v1/me/profile",
    "guard": "Verified",
    "status": 200,
    "srs": "PROF1-6 AUTH5"
  },
  {
    "operationId": "createAvatarUploadURL",
    "method": "POST",
    "path": "/api/v1/me/avatar/upload-url",
    "guard": "Verified",
    "status": 201,
    "srs": "PROF3 SEC5 SEC7"
  },
  {
    "operationId": "setAvatar",
    "method": "PUT",
    "path": "/api/v1/me/avatar",
    "guard": "Verified",
    "status": 200,
    "srs": "PROF3 SEC5 SEC7"
  },
  {
    "operationId": "removeAvatar",
    "method": "DELETE",
    "path": "/api/v1/me/avatar",
    "guard": "Verified",
    "status": 200,
    "srs": "PROF3 SEC5"
  },
  {
    "operationId": "changeOwnBatch",
    "method": "POST",
    "path": "/api/v1/me/batch",
    "guard": "Student",
    "status": 200,
    "srs": "PROF5"
  },
  {
    "operationId": "getPublicProfile",
    "method": "GET",
    "path": "/api/v1/users/{id}",
    "guard": "Student",
    "status": 200,
    "srs": "PROF3-6 SEC7"
  },
  {
    "operationId": "listUserResources",
    "method": "GET",
    "path": "/api/v1/users/{id}/resources",
    "guard": "Student",
    "status": 200,
    "srs": "PROF6 RES1 PER4"
  },
  {
    "operationId": "createSupport",
    "method": "POST",
    "path": "/api/v1/me/support-requests",
    "guard": "Appeal",
    "status": 201,
    "srs": "PROF5 ADM2"
  },
  {
    "operationId": "listMySupport",
    "method": "GET",
    "path": "/api/v1/me/support-requests",
    "guard": "Appeal",
    "status": 200,
    "srs": "PROF5 ADM2"
  },
  {
    "operationId": "listCampuses",
    "method": "GET",
    "path": "/api/v1/catalogue/campuses",
    "guard": "Verified",
    "status": 200,
    "srs": "CAT1 PROF1"
  },
  {
    "operationId": "listSchools",
    "method": "GET",
    "path": "/api/v1/catalogue/schools",
    "guard": "Verified",
    "status": 200,
    "srs": "CAT1 PROF1"
  },
  {
    "operationId": "listProgrammes",
    "method": "GET",
    "path": "/api/v1/catalogue/programmes",
    "guard": "Verified",
    "status": 200,
    "srs": "CAT1-2 PROF1"
  },
  {
    "operationId": "listCourses",
    "method": "GET",
    "path": "/api/v1/catalogue/courses",
    "guard": "Student",
    "status": 200,
    "srs": "CAT2-4 SRCH1-2"
  },
  {
    "operationId": "listInstructors",
    "method": "GET",
    "path": "/api/v1/catalogue/instructors",
    "guard": "Student",
    "status": 200,
    "srs": "CAT3"
  },
  {
    "operationId": "listTerms",
    "method": "GET",
    "path": "/api/v1/catalogue/terms",
    "guard": "Student",
    "status": 200,
    "srs": "CAT3"
  },
  {
    "operationId": "listResourceTypes",
    "method": "GET",
    "path": "/api/v1/catalogue/resource-types",
    "guard": "Student",
    "status": 200,
    "srs": "UPL1 ADM1"
  },
  {
    "operationId": "listOfferings",
    "method": "GET",
    "path": "/api/v1/catalogue/offerings",
    "guard": "Student",
    "status": 200,
    "srs": "CAT3-4 UPL1"
  },
  {
    "operationId": "listTags",
    "method": "GET",
    "path": "/api/v1/catalogue/tags",
    "guard": "Student",
    "status": 200,
    "srs": "UPL1 ADM1"
  },
  {
    "operationId": "createTag",
    "method": "POST",
    "path": "/api/v1/tags",
    "guard": "Student",
    "status": 201,
    "srs": "UPL1"
  },
  {
    "operationId": "getCourse",
    "method": "GET",
    "path": "/api/v1/catalogue/courses/{id}",
    "guard": "Student",
    "status": 200,
    "srs": "CAT2-4"
  },
  {
    "operationId": "createCatalogueRequest",
    "method": "POST",
    "path": "/api/v1/catalogue/requests",
    "guard": "Student",
    "status": 201,
    "srs": "CAT5 UPL6"
  },
  {
    "operationId": "listMyCatalogueRequests",
    "method": "GET",
    "path": "/api/v1/me/catalogue-requests",
    "guard": "Student",
    "status": 200,
    "srs": "CAT5 UPL6"
  },
  {
    "operationId": "catalogueQueue",
    "method": "GET",
    "path": "/api/v1/catalogue/requests/queue",
    "guard": "Reviewer",
    "status": 200,
    "srs": "CAT5 MOD1 ADM2"
  },
  {
    "operationId": "reviewCatalogueRequest",
    "method": "POST",
    "path": "/api/v1/catalogue/requests/{id}/review",
    "guard": "Reviewer",
    "status": 200,
    "srs": "CAT5 ADM2 ADM4"
  },
  {
    "operationId": "getQuota",
    "method": "GET",
    "path": "/api/v1/me/upload-quota",
    "guard": "Student",
    "status": 200,
    "srs": "UPL8"
  },
  {
    "operationId": "getDashboardStats",
    "method": "GET",
    "path": "/api/v1/me/dashboard-stats",
    "guard": "Student",
    "status": 200,
    "srs": "UPL5-7 RES3-6 NOTF4"
  },
  {
    "operationId": "getMyPermissions",
    "method": "GET",
    "path": "/api/v1/me/permissions",
    "guard": "Verified",
    "status": 200,
    "srs": "AUTH5 ADM2"
  },
  {
    "operationId": "listMyResources",
    "method": "GET",
    "path": "/api/v1/me/resources",
    "guard": "Student",
    "status": 200,
    "srs": "UPL5-7 PER4"
  },
  {
    "operationId": "createDraft",
    "method": "POST",
    "path": "/api/v1/resources/drafts",
    "guard": "Student",
    "status": 201,
    "srs": "UPL1 UPL5-6"
  },
  {
    "operationId": "manageContribution",
    "method": "GET",
    "path": "/api/v1/resources/{id}/manage",
    "guard": "Owner",
    "status": 200,
    "srs": "UPL5-7 CHK3-6"
  },
  {
    "operationId": "updateDraft",
    "method": "PATCH",
    "path": "/api/v1/resources/{id}/draft",
    "guard": "Owner",
    "status": 200,
    "srs": "UPL5-6"
  },
  {
    "operationId": "deleteDraft",
    "method": "DELETE",
    "path": "/api/v1/resources/{id}/draft",
    "guard": "Owner",
    "status": 204,
    "srs": "UPL5"
  },
  {
    "operationId": "editMetadata",
    "method": "PATCH",
    "path": "/api/v1/resources/{id}/metadata",
    "guard": "Owner",
    "status": 200,
    "srs": "UPL7"
  },
  {
    "operationId": "createRevision",
    "method": "POST",
    "path": "/api/v1/resources/{id}/revisions",
    "guard": "Owner",
    "status": 201,
    "srs": "UPL2-3 UPL7"
  },
  {
    "operationId": "uploadURL",
    "method": "POST",
    "path": "/api/v1/resources/{id}/revisions/{revisionId}/upload-urls",
    "guard": "Owner",
    "status": 201,
    "srs": "UPL2 UPL4"
  },
  {
    "operationId": "completeUpload",
    "method": "POST",
    "path": "/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete",
    "guard": "Owner",
    "status": 200,
    "srs": "UPL4 CHK7"
  },
  {
    "operationId": "removeDraftFile",
    "method": "DELETE",
    "path": "/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}",
    "guard": "Owner",
    "status": 204,
    "srs": "UPL2 UPL5"
  },
  {
    "operationId": "submitResource",
    "method": "POST",
    "path": "/api/v1/resources/{id}/submit",
    "guard": "Owner",
    "status": 202,
    "srs": "UPL1-8 CHK1-7"
  },
  {
    "operationId": "getResource",
    "method": "GET",
    "path": "/api/v1/resources/{id}",
    "guard": "Student",
    "status": 200,
    "srs": "RES1-3 CHK7"
  },
  {
    "operationId": "relatedResources",
    "method": "GET",
    "path": "/api/v1/resources/{id}/related",
    "guard": "Student",
    "status": 200,
    "srs": "RES7 PER4"
  },
  {
    "operationId": "downloadURL",
    "method": "POST",
    "path": "/api/v1/resources/{id}/files/{fileId}/download-url",
    "guard": "Student",
    "status": 201,
    "srs": "RES2-3 CHK7"
  },
  {
    "operationId": "listBookmarks",
    "method": "GET",
    "path": "/api/v1/me/bookmarks",
    "guard": "Student",
    "status": 200,
    "srs": "RES4 PER4"
  },
  {
    "operationId": "addBookmark",
    "method": "PUT",
    "path": "/api/v1/resources/{id}/bookmark",
    "guard": "Student",
    "status": 200,
    "srs": "RES4"
  },
  {
    "operationId": "removeBookmark",
    "method": "DELETE",
    "path": "/api/v1/resources/{id}/bookmark",
    "guard": "Student",
    "status": 200,
    "srs": "RES4"
  },
  {
    "operationId": "addHelpful",
    "method": "PUT",
    "path": "/api/v1/resources/{id}/helpful",
    "guard": "Student",
    "status": 200,
    "srs": "RES5"
  },
  {
    "operationId": "removeHelpful",
    "method": "DELETE",
    "path": "/api/v1/resources/{id}/helpful",
    "guard": "Student",
    "status": 200,
    "srs": "RES5"
  },
  {
    "operationId": "reportResource",
    "method": "POST",
    "path": "/api/v1/resources/{id}/reports",
    "guard": "Student",
    "status": 201,
    "srs": "RES6 MOD5"
  },
  {
    "operationId": "search",
    "method": "GET",
    "path": "/api/v1/search",
    "guard": "Student",
    "status": 200,
    "srs": "SRCH1-9 PER1 PER4"
  },
  {
    "operationId": "suggestions",
    "method": "GET",
    "path": "/api/v1/search/suggestions",
    "guard": "Student",
    "status": 200,
    "srs": "SRCH7"
  },
  {
    "operationId": "notifications",
    "method": "GET",
    "path": "/api/v1/me/notifications",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF1-5"
  },
  {
    "operationId": "unreadCount",
    "method": "GET",
    "path": "/api/v1/me/notifications/unread-count",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF5"
  },
  {
    "operationId": "readNotification",
    "method": "POST",
    "path": "/api/v1/me/notifications/{id}/read",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF5"
  },
  {
    "operationId": "readAllNotifications",
    "method": "POST",
    "path": "/api/v1/me/notifications/read-all",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF5"
  },
  {
    "operationId": "getPreferences",
    "method": "GET",
    "path": "/api/v1/me/notification-preferences",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF6"
  },
  {
    "operationId": "putPreferences",
    "method": "PUT",
    "path": "/api/v1/me/notification-preferences",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF6"
  },
  {
    "operationId": "listFollows",
    "method": "GET",
    "path": "/api/v1/me/course-follows",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF4"
  },
  {
    "operationId": "follow",
    "method": "PUT",
    "path": "/api/v1/courses/{id}/follow",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF4"
  },
  {
    "operationId": "unfollow",
    "method": "DELETE",
    "path": "/api/v1/courses/{id}/follow",
    "guard": "Student",
    "status": 200,
    "srs": "NOTF4"
  },
  {
    "operationId": "moderationQueue",
    "method": "GET",
    "path": "/api/v1/moderation/queue",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD1-2 MOD7"
  },
  {
    "operationId": "listReports",
    "method": "GET",
    "path": "/api/v1/moderation/reports",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD5 RES6"
  },
  {
    "operationId": "dismissReports",
    "method": "POST",
    "path": "/api/v1/moderation/reports/{resourceId}/dismiss",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD5 MOD6"
  },
  {
    "operationId": "flaggedAccounts",
    "method": "GET",
    "path": "/api/v1/moderation/flagged-accounts",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD5 MOD6"
  },
  {
    "operationId": "requestSuspension",
    "method": "POST",
    "path": "/api/v1/moderation/flagged-accounts/{id}/suspension-requests",
    "guard": "Reviewer",
    "status": 201,
    "srs": "MOD5 ADM2"
  },
  {
    "operationId": "moderationDetail",
    "method": "GET",
    "path": "/api/v1/moderation/resources/{id}",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD1-7 CHK3-7"
  },
  {
    "operationId": "moderationPreview",
    "method": "POST",
    "path": "/api/v1/moderation/resources/{id}/files/{fileId}/preview-url",
    "guard": "Reviewer",
    "status": 201,
    "srs": "MOD3 RES2 CHK7"
  },
  {
    "operationId": "reviewResource",
    "method": "POST",
    "path": "/api/v1/moderation/resources/{id}/review",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD3-7 ADM4"
  },
  {
    "operationId": "resourceHistory",
    "method": "GET",
    "path": "/api/v1/moderation/resources/{id}/history",
    "guard": "Reviewer",
    "status": 200,
    "srs": "MOD6 ADM4"
  },
  {
    "operationId": "escalated",
    "method": "GET",
    "path": "/api/v1/admin/moderation/escalated",
    "guard": "Admin",
    "status": 200,
    "srs": "MOD7"
  },
  {
    "operationId": "hiddenResources",
    "method": "GET",
    "path": "/api/v1/admin/resources/hidden",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM3 MOD5"
  },
  {
    "operationId": "noResultQueries",
    "method": "GET",
    "path": "/api/v1/admin/no-result-queries",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM5 SRCH9"
  },
  {
    "operationId": "removeResource",
    "method": "DELETE",
    "path": "/api/v1/admin/resources/{id}",
    "guard": "Admin",
    "status": 204,
    "srs": "ADM3 MOD5 ADM4"
  },
  {
    "operationId": "createAdminCampus",
    "method": "POST",
    "path": "/api/v1/admin/campuses",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT1 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminCampus",
    "method": "PATCH",
    "path": "/api/v1/admin/campuses/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "CAT1 ADM1 ADM4"
  },
  {
    "operationId": "createAdminSchool",
    "method": "POST",
    "path": "/api/v1/admin/schools",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT1 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminSchool",
    "method": "PATCH",
    "path": "/api/v1/admin/schools/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "CAT1 ADM1 ADM4"
  },
  {
    "operationId": "createAdminProgramme",
    "method": "POST",
    "path": "/api/v1/admin/programmes",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT1-2 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminProgramme",
    "method": "PATCH",
    "path": "/api/v1/admin/programmes/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "CAT1-2 ADM1 ADM4"
  },
  {
    "operationId": "createAdminCourse",
    "method": "POST",
    "path": "/api/v1/admin/courses",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT2 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminCourse",
    "method": "PATCH",
    "path": "/api/v1/admin/courses/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "CAT2 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "createAdminInstructor",
    "method": "POST",
    "path": "/api/v1/admin/instructors",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT3 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminInstructor",
    "method": "PATCH",
    "path": "/api/v1/admin/instructors/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "CAT3 ADM1 ADM4"
  },
  {
    "operationId": "createAdminResourceType",
    "method": "POST",
    "path": "/api/v1/admin/resource-types",
    "guard": "Admin",
    "status": 201,
    "srs": "ADM1 UPL1 ADM4"
  },
  {
    "operationId": "updateAdminResourceType",
    "method": "PATCH",
    "path": "/api/v1/admin/resource-types/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM1 UPL1 ADM4"
  },
  {
    "operationId": "createAdminAllowedDomain",
    "method": "POST",
    "path": "/api/v1/admin/domains",
    "guard": "Admin",
    "status": 201,
    "srs": "AUTH1 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminAllowedDomain",
    "method": "PATCH",
    "path": "/api/v1/admin/domains/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "AUTH1 ADM1 ADM4"
  },
  {
    "operationId": "createAdminTag",
    "method": "POST",
    "path": "/api/v1/admin/tags",
    "guard": "Admin",
    "status": 201,
    "srs": "UPL1 ADM1 ADM4"
  },
  {
    "operationId": "updateAdminTag",
    "method": "PATCH",
    "path": "/api/v1/admin/tags/{id}",
    "guard": "Admin",
    "status": 200,
    "srs": "UPL1 ADM1 ADM4"
  },
  {
    "operationId": "adminDomains",
    "method": "GET",
    "path": "/api/v1/admin/domains",
    "guard": "Admin",
    "status": 200,
    "srs": "AUTH1 ADM1"
  },
  {"operationId": "listSettings", "method": "GET", "path": "/api/v1/admin/settings", "guard": "Admin", "status": 200, "srs": "ADM4"},
  {"operationId": "patchSetting", "method": "PATCH", "path": "/api/v1/admin/settings/{key}", "guard": "Admin", "status": 200, "srs": "ADM4"},
  {"operationId": "updateTerm", "method": "PATCH", "path": "/api/v1/admin/terms/{id}", "guard": "Admin", "status": 200, "srs": "CAT3 ADM1 ADM4"},
  {"operationId": "updateOffering", "method": "PATCH", "path": "/api/v1/admin/offerings/{id}", "guard": "Admin", "status": 200, "srs": "CAT3 ADM1 ADM4"},
  {
    "operationId": "createTerm",
    "method": "POST",
    "path": "/api/v1/admin/terms",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT3 ADM1 ADM4"
  },
  {
    "operationId": "createOffering",
    "method": "POST",
    "path": "/api/v1/admin/offerings",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT3 ADM1 ADM4"
  },
  {
    "operationId": "mergeOfferings",
    "method": "POST",
    "path": "/api/v1/admin/offerings/merge",
    "guard": "Admin",
    "status": 200,
    "srs": "CAT3 ADM1 ADM4"
  },
  {
    "operationId": "linkCoursesProgrammes",
    "method": "POST",
    "path": "/api/v1/admin/courses/{id}/programmes",
    "guard": "Admin",
    "status": 204,
    "srs": "CAT2-3 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "unlinkCoursesProgrammes",
    "method": "DELETE",
    "path": "/api/v1/admin/courses/{id}/programmes/{programmeId}",
    "guard": "Admin",
    "status": 204,
    "srs": "CAT2-3 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "linkCoursesAliases",
    "method": "POST",
    "path": "/api/v1/admin/courses/{id}/aliases",
    "guard": "Admin",
    "status": 201,
    "srs": "CAT2-3 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "unlinkCoursesAliases",
    "method": "DELETE",
    "path": "/api/v1/admin/courses/{id}/aliases/{aliasId}",
    "guard": "Admin",
    "status": 204,
    "srs": "CAT2-3 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "linkInstructorsSchools",
    "method": "POST",
    "path": "/api/v1/admin/instructors/{id}/schools",
    "guard": "Admin",
    "status": 204,
    "srs": "CAT2-3 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "unlinkInstructorsSchools",
    "method": "DELETE",
    "path": "/api/v1/admin/instructors/{id}/schools/{schoolId}",
    "guard": "Admin",
    "status": 204,
    "srs": "CAT2-3 CAT6 ADM1 ADM4"
  },
  {
    "operationId": "adminUsers",
    "method": "GET",
    "path": "/api/v1/admin/users",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM2 SEC7"
  },
  {
    "operationId": "grantRole",
    "method": "POST",
    "path": "/api/v1/admin/users/{id}/roles",
    "guard": "Admin",
    "status": 200,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "revokeRole",
    "method": "DELETE",
    "path": "/api/v1/admin/users/{id}/roles/{role}",
    "guard": "Admin",
    "status": 204,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "listRoles",
    "method": "GET",
    "path": "/api/v1/admin/roles",
    "guard": "Admin",
    "status": 200,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "createRole",
    "method": "POST",
    "path": "/api/v1/admin/roles",
    "guard": "Admin",
    "status": 201,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "updateRole",
    "method": "PATCH",
    "path": "/api/v1/admin/roles/{code}",
    "guard": "Admin",
    "status": 200,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "deleteRole",
    "method": "DELETE",
    "path": "/api/v1/admin/roles/{code}",
    "guard": "Admin",
    "status": 204,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "roleUsers",
    "method": "GET",
    "path": "/api/v1/admin/roles/{code}/users",
    "guard": "Admin",
    "status": 200,
    "srs": "AUTH5 ADM2 ADM4"
  },
  {
    "operationId": "replaceScopes",
    "method": "PUT",
    "path": "/api/v1/admin/users/{id}/moderator-scopes",
    "guard": "Admin",
    "status": 200,
    "srs": "MOD1 ADM2 ADM4"
  },
  {
    "operationId": "suspendUser",
    "method": "POST",
    "path": "/api/v1/admin/users/{id}/suspend",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM2 ADM4 SEC3"
  },
  {
    "operationId": "unsuspendUser",
    "method": "POST",
    "path": "/api/v1/admin/users/{id}/unsuspend",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM2 ADM4 SEC3"
  },
  {
    "operationId": "adminSupport",
    "method": "GET",
    "path": "/api/v1/admin/support-requests",
    "guard": "Admin",
    "status": 200,
    "srs": "PROF5 ADM2"
  },
  {
    "operationId": "reviewSupport",
    "method": "POST",
    "path": "/api/v1/admin/support-requests/{id}/review",
    "guard": "Admin",
    "status": 200,
    "srs": "PROF5 ADM2 ADM4"
  },
  {
    "operationId": "listSuspensionRequests",
    "method": "GET",
    "path": "/api/v1/admin/suspension-requests",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM2"
  },
  {
    "operationId": "reviewSuspension",
    "method": "POST",
    "path": "/api/v1/admin/suspension-requests/{id}/review",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM2 ADM4 SEC3"
  },
  {
    "operationId": "auditLogs",
    "method": "GET",
    "path": "/api/v1/admin/audit-logs",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM4"
  },
  {
    "operationId": "stats",
    "method": "GET",
    "path": "/api/v1/admin/stats",
    "guard": "Admin",
    "status": 200,
    "srs": "ADM5"
  },
  {
    "operationId": "healthz",
    "method": "GET",
    "path": "/api/v1/healthz",
    "guard": "Public",
    "status": 200,
    "srs": "REL1"
  },
  {
    "operationId": "readyz",
    "method": "GET",
    "path": "/api/v1/readyz",
    "guard": "Internal",
    "status": 200,
    "srs": "REL1"
  },
  {
    "operationId": "openapi",
    "method": "GET",
    "path": "/api/v1/openapi.json",
    "guard": "Public",
    "status": 200,
    "srs": "MNT1-3"
  },
  {
    "operationId": "swagger",
    "method": "GET",
    "path": "/api/v1/docs",
    "guard": "Public",
    "status": 200,
    "srs": "MNT1-3"
  }
] as const satisfies readonly Endpoint[];
export function matchEndpoint(path: string) {
  return [...endpoints].sort((a,b) => Number(a.path.includes('{')) - Number(b.path.includes('{'))).find(e => {
    const parts = e.path.split('/'); const actual = path.split('/');
    return parts.length === actual.length && parts.every((s,i) => s.startsWith('{') ? actual[i].length > 0 : s === actual[i]);
  });
}
export function allowedMethods(path: string): string[] {
  const matched = matchEndpoint(path);
  return matched ? endpoints.filter(e => e.path === matched.path).map(e => e.method) : [];
}
