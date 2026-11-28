# `frontend/src/lib/endpoint-manifest.ts`

## Exports and generation
Export const endpoints: readonly {operationId:string;method:string;path:string;guard:string}[]
for exactly the 110 operations in blueprint/ENDPOINTS.md. No runtime server imports or secrets; Edge-safe.
Static route priority before dynamic segments, path comparison retains segment boundaries and rejects malformed
encoding. Middleware uses it only for404/405/CORS, never authorizes users. Registry/contract tests compare
all entries with actual route handlers. Implement as explicit generated literals from ENDPOINTS at code phase;
commit generated target with its spec, do not parse Markdown at production runtime.

## API core phase clarification
The current Edge-safe inventory contains only the 33 implemented phase operations. Deferred blueprint paths return standardized 404 until their handlers exist. Static routes outrank parameter routes; methods come from this same phase inventory.
