# `frontend/src/lib/endpoint-manifest.ts`

## Exports and generation
Export const endpoints: readonly {operationId:string;method:string;path:string;guard:string}[]
for exactly the 110 operations in blueprint/ENDPOINTS.md. No runtime server imports or secrets; Edge-safe.
Static route priority before dynamic segments, path comparison retains segment boundaries and rejects malformed
encoding. Middleware uses it only for404/405/CORS, never authorizes users. Registry/contract tests compare
all entries with actual route handlers. Implement as explicit generated literals from ENDPOINTS at code phase;
commit generated target with its spec, do not parse Markdown at production runtime.

## API core phase clarification
The API features phase completes all 110 operations and 102 route files. Static routes outrank parameter routes; middleware, runtime schemas and OpenAPI share this complete inventory.

## Runtime settings

Include both settings operations and PATCH operations for term and offering corrections. Settings keys use a dotted slug in the path.

The email flows add four methods and route files. Password reset request is public. Email change, password change and reauthentication require a verified bearer session.
