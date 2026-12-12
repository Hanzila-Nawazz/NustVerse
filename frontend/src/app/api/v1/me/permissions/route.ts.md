# `frontend/src/app/api/v1/me/permissions/route.ts`

## Exports and contracts

### GET /api/v1/me/permissions (getMyPermissions)
- apiRoute operationId `getMyPermissions`, guard `Verified`, schema `getMyPermissionsSchema`.
- Input: none. Output: `200 MyPermissions`. SRS: AUTH5 ADM2.
- Domain call: `operations.getMyPermissions(ctx)` from `@/lib/domain/profiles`, which returns `effectivePermissions(actor)` from `@/lib/auth`.
- Logic: read-only. Built-in administrators get every flag. Plain students and built-in moderators keep full browse and upload; a student holding any custom role gets browse and upload only from the OR of the custom roles. Staff modules come from custom roles, plus review view and edit for scoped built-in moderators. The client uses it for navigation only; `customRoleCheck` enforces the same rules.
- Go job: none.

## Error, environment and test contract
Standard translation through lib/http; no new env keys. Covered by tests/routes.test.ts and tests/custom-roles.test.ts.
