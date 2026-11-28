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
This bounded phase explicitly enumerates its 33 implemented operations. Future operations stay blueprinted, without permissive runtime schemas. The full planned inventory remains 110. The generated OpenAPI and Edge inventory expose only implemented operations. Output projections run in production as well as tests. Terms and offerings reject include_inactive because those tables have no is_active column; offerings filter active parent entities.
