# API handoff generator and validation

Use the local runtime OpenAPI registry and endpoint inventory to generate docs/api/openapi.yaml,
docs/api/NustVerse.postman_collection.json and the marked endpoint/SRS table in API_GUIDE.md.
Run with WRITE_API_DOCS=1 to write; ordinary execution rejects drift without changing files.
Use pinned dev-only Swagger Parser with external resolution disabled and YAML for local validation.
Validate synthetic body examples and enabled query examples against every operation's runtime Zod
schema. Preserve explicit overrides for conditional constraints; no network or service credentials.
Postman has all canonical operations, /api/docs and direct binary PUT, blank credentials/tokens,
noauth for public/private server examples, bearer for protected calls and token-saving scripts after
successful verification, password login, refresh or OAuth exchange. Private hook headers remain invalid placeholders. Include all optional
query fields disabled initially. Explain ownership/state/UUID preconditions in the guide; do not run the
collection as a destructive automated suite. Generate endpoint method/path/guard/SRS rows from source.

Refresh: createSupport Postman defaults to school_change with requested_school_id={{schoolId}}.
Validate every named Swagger body example against the runtime schema; do not emit example alongside
examples on a media object. Preserve the canonical requests and validate the served school contract
in standalone smoke, including private profile fields and the shared live OpenAPI URL in Swagger.

The current inventory has 126 collection requests (120 canonical operations, four additional Auth callbacks, Swagger alias and
direct PUT). Use the OpenAPI daily quota example for the Postman PATCH, and save named successful
settings and queue responses in Postman. Validate those responses with the runtime output schemas.
