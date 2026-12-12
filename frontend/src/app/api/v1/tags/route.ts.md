# `frontend/src/app/api/v1/tags/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/catalogue and the strict schema from
@/lib/validation. No JSX, ORM, Edge DB access or module-scope network calls.

## Exports and contracts

### POST /api/v1/tags (createTag)
- apiRoute operationId `createTag`, guard `Student`, schema `createTagSchema`.
- Input: `CreateStudentTagInput` (`name`, 2-24 chars of letters, digits, hyphen and single spaces). Output: `201 Tag`. SRS: UPL1.
- Domain call: `operations.createTag(ctx,input)` from `@/lib/domain/catalogue`.
- Logic: lowercase and collapse spaces, then create-or-return by `lower(name)` (unique index `tags_name_key`).
  New rows record `created_by` (migration 20261212000400). An existing inactive tag returns 409 `tag_inactive`.
- Rate limit: per student, 20 creations per hour (`tags:<actor id>` key through `deps.rateLimit`), in addition to the role bucket. Excess returns 429 `rate_limited` with Retry-After.
- Go job: none. Registered in the OpenAPI registry through the endpoint manifest.

## Error and test contract
Use ENDPOINTS.md shared errors and lib/http translation. Unsupported methods return 405 with Allow.
Tests: tests/student-tags.test.ts (normalisation, create, existing, inactive, rate limit) and routes.test.ts (every verb).
