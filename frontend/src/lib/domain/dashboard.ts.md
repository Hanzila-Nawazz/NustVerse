# `frontend/src/lib/domain/dashboard.ts`

## Purpose and exports
Server-only `dashboard` module. Exports `operations.getDashboardStats(ctx, input)` and the pure helper
`streakDays(activeDates, today)`.

- `getDashboardStats` (GET /api/v1/me/dashboard-stats): read-only aggregates for the signed-in student's
  dashboard. Reads public.platform_settings, resources, course_offerings, course_follows, courses,
  resource_types, resource_downloads, bookmarks and helpful_votes. No new tables or migrations. Return
  200 DashboardStats. Jobs: none. See the route contract for the meaning of each field.

## Authorization and persistence
The actor id comes from the verified JWT and the guard is rechecked inside the transaction (actorTx,
Student, read only). Every query binds the actor id as a parameter, and weeks_ago (0 to 8, validated) is
bound too, never interpolated. Only published resources in courses
the student follows are counted as new files, so no private uploads of other students are exposed.
