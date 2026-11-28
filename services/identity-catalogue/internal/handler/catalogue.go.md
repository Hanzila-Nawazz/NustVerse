# `services/identity-catalogue/internal/handler/catalogue.go`

## Exports and dependencies
Import context, net/http, strconv, strings, uuid, internal/repository,
internal/service, pkg/db, pkg/httputil and pkg/middleware using canonical module paths.

```go
package handler

type CatalogueServicer = service.CatalogueServicer
type CatalogueHandler struct { svc CatalogueServicer }
func NewCatalogueHandler(svc CatalogueServicer) *CatalogueHandler
```

Every method below has signature `(w http.ResponseWriter, r *http.Request)`.
The complete route table lives in internal/router/router.go.md.

| Method | Route | Service operation |
| --- | --- | --- |
| ListAllowedDomains | GET /api/v1/auth/allowed-domains | ListAllowedDomains |
| ListCampuses | GET /api/v1/catalogue/campuses | ListCampuses |
| ListSchools | GET /api/v1/catalogue/schools | ListSchools |
| ListProgrammes | GET /api/v1/catalogue/programmes | ListProgrammes |
| ListCourses | GET /api/v1/catalogue/courses | ListCourses |
| GetCourse | GET /api/v1/catalogue/courses/{id} | GetCourse |
| ListInstructors | GET /api/v1/catalogue/instructors | ListInstructors |
| ListTerms | GET /api/v1/catalogue/terms | ListTerms |
| ListResourceTypes | GET /api/v1/catalogue/resource-types | ListResourceTypes |
| ListOfferings | GET /api/v1/catalogue/offerings | ListOfferings |
| ListTags | GET /api/v1/catalogue/tags | ListTags |
| CreateRequest | POST /api/v1/catalogue/requests | CreateRequest |
| ListMyRequests | GET /api/v1/me/catalogue-requests | ListMyRequests |
| ListRequestQueue | GET /api/v1/catalogue/requests/queue | ListRequestQueue |
| ReviewRequest | POST /api/v1/catalogue/requests/{id}/review | ReviewRequest |

Parse optional snake_case UUID filters into repository filter DTOs. Invalid UUIDs or
pagination are 400 bad_request. Page defaults to 1, per_page to 20, maximum 100;
convert to limit/offset and use httputil.ListResponse for paginated operations.
Other lists return non-null JSON arrays; allowed domains return {domains: string[]}.
Only administrators may set include_inactive=true. Use httputil.DecodeJSON for
service.CreateCatalogueRequestInput and service.ReviewCatalogueRequestInput.
Create returns 201; all successful reads/reviews return 200.
Use middleware.ActorFromContext and httputil.WriteAppError with db.AppError.
Catalogue request decisions are pending_admin, approved or rejected, with a reason
for rejection. Identity owns these requests throughout both review stages.
Campus/school/programme lookup requires verified authentication but permits incomplete
profiles so onboarding works. Other protected routes follow router role/profile guards.
No direct SQL, email-domain check endpoint or administrator CRUD in this handler.

## Test notes
Use httptest and a mock CatalogueServicer. Check each route dispatch, UUID and body
validation, empty arrays, page bounds, admin-only inactive entries, requester identity,
moderator/admin denial, reasoned rejection, and public allowed-domain hints.
