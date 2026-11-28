# `frontend/src/lib/openapi.ts`

## Exports and dependencies
Import @asteasolutions/zod-to-openapi, validation and contracts. Export registry:OpenAPIRegistry,
getOpenApiDocument():OpenAPI3_1Document, getSwaggerHtml(nonce:string):Promise<string>.
Register every ENDPOINTS operationId verb/path, input schema, exact successful status/content type,
all relevant error schemas, bearerAuth security scheme and required platform-role/scope description.
Public/auth-bootstrap operations security:[], Hook uses webhook signature headers and private-server note;
internal probes not exposed at public Kong. SessionTokens example synthetic placeholders only.
Use relative servers /, paths /api/v1/..., source types and Zod outputs agree. No network on build or generation.
Swagger route HTML embeds local swagger-ui-dist assets from node_modules via traced server filesystem;
CSP nonce and escape closing script tags. No remote CDN, React page/layout, or external validation fetch.
Tests: every method/path/operationId exactly once, no dangling component refs, auth exceptions, schemas match
requests/responses, served doc parses and local Swagger works with no internet.
