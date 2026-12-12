# `frontend/src/app/api/v1/me/dashboard-stats/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/dashboard, and its strict schema from
@/lib/validation. The DTO is DashboardStats in @/lib/contracts.
No JSX, React rendering, ORM, Edge DB access or module-scope network calls.

## Exports and contracts

### GET /api/v1/me/dashboard-stats (getDashboardStats)
- Export GET built with apiRoute: operationId `getDashboardStats`, guard `Student`, schema `getDashboardStatsSchema`.
- Input: `none`. Output: `200 DashboardStats`. SRS: UPL5-7 RES3-6 NOTF4.
- Domain call: `operations.getDashboardStats(ctx)` from `@/lib/domain/dashboard`.
- Logic: one read-only transaction for the signed-in student. Days are bucketed in
  platform_settings.upload_timezone and the week runs Monday to Sunday.
  - `days`: seven entries for the current week. `new_files` counts published resources in courses the
    student follows. `downloads` counts download links the student requested (public.resource_downloads rows).
    `bookmarks` counts the student's current bookmarks by the day they were saved. `actions` is downloads plus
    bookmarks plus helpful votes plus the student's own first submissions (resources.first_submitted_at).
  - `previous_week`: the same four totals for the week before.
  - `new_files_by_hour`: 7 x 24 counts of new files in followed courses by local day and hour.
  - `new_files`: up to 8 newest of those files this week (id, title, course code, type, published time).
  - `uploads`: the student's resources by status. `in_review` is processing plus pending_review; `total`
    excludes drafts.
  - `followed_courses`: number of followed courses. `streak_days`: consecutive active days ending today,
    or ending yesterday when today has no activity yet, looking back at most 120 days.
- Go job: none. Registered in the OpenAPI registry through the endpoint manifest.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys. Unsupported methods return 405 with Allow and the JSON envelope.
Tests: tests/dashboard-stats.test.ts covers the guard, parameter binding, the series shape and the
streak rule; tests/routes.test.ts covers status, schema, no-store and method guards.
