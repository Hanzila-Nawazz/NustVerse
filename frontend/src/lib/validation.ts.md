# `frontend/src/lib/validation.ts`

## Exports and dependencies
Import zod and contracts. Export schemas (read-only map operationId=>OperationSchema), every
<operationId>Schema named export from ENDPOINTS, responseSchemas, type OperationInput<K>.
OperationSchema is {params:ZodType;query:ZodType;body:ZodType;responses:Record<number,ZodType>}.
Enumerate every operation explicitly, no permissive catch-all or schema based solely on field name.
Derive schemas from contract DTOs and the request column of ENDPOINTS; add strict scalar input validators
for inline shapes. Empty body rejects unexpected content; query parser rejects duplicate scalar keys.
UUID path fields validated before SQL, role path enum moderator/administrator. No actor/status/role writes.
ResourceFileView lacks object_key/container; output schema stripping is explicit, never hides wrong types.
Enforce shared string/JSON/file limits, profile hierarchy, tag uniqueness, finite ints, report category/details,
files/link exclusivity, HTTP(S) URL (no server fetch), reason on admin writes and reject/change reviews,
resolved_id on approved catalogue decisions; forbidden requested_year for non-batch support; schema validates
conditional sharing and currently editable revision rules in domain module after row lock.
Zod schemas drive OpenAPI and runtime response validation in tests; no separately handwritten JSON Schema.
Create tests for every operation, valid and invalid samples, SQL enum parity, changed metadata limits,
headers/body idempotency mismatch, nullable patch semantics and pagination.

## API core phase clarification
The implementation explicitly enumerates all 110 operations, without permissive runtime schemas. OpenAPI and the Edge inventory expose the same complete operation set. Output projections run in production as well as tests. Terms and offerings reject include_inactive because those tables have no is_active column; offerings filter active parent entities.

## API features completion
All 110 operations now have explicit schemas. Core and feature output projections satisfy the wire DTOs.
Submission documents its optional Idempotency-Key header and rejects any supplied mismatch, including empty.
Permanent administrative resource removal requires ReasonRequest for its immutable audit tombstone.

## School change validation
Use the school_change category in intake/response/admin filter schemas. Enforce requested_school_id exactly for school_change and requested_year exactly for batch_correction. Strict bodies reject actor, status and override mass assignment. Own profile output includes locked_school_id and approved_school_ids.

## Runtime settings

Settings PATCH accepts exactly value and reason. SQL validates the value type, bounds and choices against the registered key. Settings list returns item metadata and current/default values.

## Reported resources

`dismissReports` takes path `resourceId` and a strict body `{reason}` trimmed to 3..500 characters; it returns resource_id and dismissed_count (at least 1). Moderation detail report items may carry `resolved_at` and `resolution_reason`.

`listReports` accepts page, per_page and optional programme_id. Each item has status published or hidden, report_count of at least 1, programme_names, first/last report timestamps and at most 3 `latest_reasons` of `{category?, details? (max 200 chars), created_at}`.

## Content checks

Reviewer queue, escalated queue and detail optionally serialize `content_check`. Validate normalized scores and thresholds, provider, hold action and check timestamp.

Auth uses the same password policy for signup, recovery and changes. Require the new password only for a recovery callback or password change. Check the optional reauthentication nonce as 6 to 10 digits and preserve leading zeros.

## Custom roles - 12 December 2026
`roleCode` (slug, max 40) replaces the three-value role enum in profile, admin user and query schemas. grantRole/revokeRole refuse student. New `listRolesSchema`, `createRoleSchema`, `updateRoleSchema`, `deleteRoleSchema` and `roleUsersSchema`; permission arrays allow each module once.

`getMyPermissionsSchema` validates the GET /me/permissions response.

## Student tags

`createTagSchema` (POST /tags) accepts exactly `name`: trimmed, 2-24 characters, letters, digits, hyphen and single spaces (`tagName`). The domain lowercases and collapses spaces before create-or-return, so case variants map to one row.
