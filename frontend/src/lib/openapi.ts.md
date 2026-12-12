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

## API core phase clarification
The current document contains exactly the 33 implemented phase operations, including provider HookError envelopes/signature headers and readiness 503. Later endpoints enter the registry when implemented; no undocumented stub handlers are exposed. Swagger assets resolve from the standalone process working directory and are traced explicitly.

For standalone packaging, assets use explicit node_modules/swagger-ui-dist filesystem paths beneath process.cwd(); dynamic createRequire paths produced a webpack warning and were removed.

Live GoTrue correction: a signature-validated domain policy denial returns HTTP200 with HookError.error.
http_code403; GoTrue converts it to a rejected signup. Transport403 produced unexpected_failure500.
Signature/configuration failures retain their non-2xx status. OpenAPI200 documents both {} and HookError.

## Developer handoff phase
All 110 canonical operations now exist. Generate docs/api/openapi.yaml and Postman examples from
this registry; validate OpenAPI 3.1 locally with external resolution disabled and reject artifact drift.
Document precise guard semantics, gateway {message} errors alongside Next error envelopes, and tags.
The canonical swagger operation includes x-aliases: [/api/docs], served by a Next rewrite with the same
middleware and Kong public docs rate limit. The alias adds no business operation or new environment key.

## School lock documentation
Generated profile and support operation descriptions explain school_locked_to_email_domain, school_change intake, domain-bound approval and the follow-up programme selection. Generated schemas include requested_school_id, the new category and private onboarding constraint fields. Regenerate docs/api/openapi.yaml and Postman descriptions with npm run docs:generate.

## Handoff refresh
Document private/omitted school constraints, NULL/inactive mappings, existing-profile support intake,
admin filtering, exact-domain grants, follow-up profile selection and duplicate/stale review errors.
Expose named synthetic school_change/batch_correction/feedback and approve/reject body examples
in the live document so offline Swagger and generated YAML present the same alternatives.

## Content checks

Document private reviewer scores, metadata rechecks and approve/reject behavior for held content. Regenerate the static OpenAPI and Postman handoff.

## Runtime settings and reviewer handoff

Document all 120 canonical operations. Publish named settings PATCH examples for the daily quota,
text threshold and hold action, plus moderation approval and rejection. Include synthetic successful
responses for the settings update and both queues. Explain oldest-first ordering, live scope and
escalation, score visibility, and the state error for requesting changes on a hold. Swagger uses
the live registry so these descriptions and examples are shared with the YAML.

Publish callback examples for signup, recovery, email change, invite, and magiclink. Document the accepted public email requests, verified account changes, and the email change pending response.
