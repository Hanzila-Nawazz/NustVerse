# `frontend/src/lib/api/moderation.ts`

## Purpose
Typed frontend API module for resource moderation, two-stage catalogue request review, administrator escalated/hidden-resource management, and administrator audit-log queries (`MOD1-7`, `CAT5`, `CHK7`, `ADM3`, `ADM4`, `PER4`, `20261125000400`, `20261125001100`). Standardizes query parameter serialization, client-side validation guards (required reasons on rejections/change requests/deletions and `resolved_id` on approvals), `AbortSignal` support, and `ApiError` propagation on top of `frontend/src/lib/api/client.ts`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `frontend/src/lib/api/client.ts` (`CHECKLIST.md`, `client.ts.md`, `ModerationQueue.tsx.md`, `ReviewPanel.tsx.md`, `moderator/page.tsx.md`)**:
  - In the consolidated frontend architecture, `frontend/src/lib/api/client.ts` exposes `api.moderation.*`, `api.catalogue.*`, and `api.admin.*` directly. If `frontend/src/lib/api/moderation.ts` is kept as a domain facade module (paralleling `frontend/src/lib/api/search.ts.md`), it MUST delegate through `apiRequest` in `client.ts` and import canonical types from `frontend/src/lib/api/types.ts` rather than duplicating `fetch` logic or stale DTOs.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical DTOs & pagination (`frontend/src/lib/api/types.ts`, NOT `types/api.ts`)**: Replaces deprecated `PaginatedResponse`, `QueueItem`, `CatalogueRequest` (`state`/`request_type`), and `AuditEntry` (`target_type`/`target_id`) with **`ListResponse<ModerationQueueItem>`**, **`ModerationResourceDetail`**, **`ModerationDecision`**, **`ReviewResourceInput`**, **`CatalogueRequest`**, **`ReviewCatalogueRequestInput`**, **`HiddenResourceSummary`**, **`AuditLogEntry`**, and **`AuditLogQuery`**.
  2. **Automatic Bearer auth & optional `RequestOptions` (no required `jwt: string`)**: Accepts optional `opts?: RequestOptions` (`accessToken`, `signal`, `cache`, `headers`), matching `frontend/src/lib/api/client.ts` and `frontend/src/lib/api/search.ts`.
  3. **Canonical `/api/v1` endpoints & cross-service routing**:
     - Moderation queue, detail, review, escalated queue, hidden resources, and permanent delete hit `services/moderation-search` (`GET /api/v1/moderation/queue`, `GET /api/v1/moderation/resources/{id}`, `POST /api/v1/moderation/resources/{id}/review`, `GET /api/v1/admin/moderation/escalated`, `GET /api/v1/admin/resources/hidden`, `DELETE /api/v1/admin/resources/{id}`).
     - Two-stage catalogue request queue and review hit `services/identity-catalogue` (`GET /api/v1/catalogue/requests/queue`, `POST /api/v1/catalogue/requests/{id}/review`).
     - Global admin audit log hits `services/identity-catalogue` (`GET /api/v1/admin/audit-logs`, `admin.go.md` / `audit.go.md`), using `actor_id`, `entity_type`, `entity_id`, and `action` (NOT `target_type`/`target_id`).
  4. **Fixes `reviewCatalogueRequest` contract (`20261125001100`, `catalogue_service.go.md`)**: Replaces `approve: boolean` with `ReviewCatalogueRequestInput` (`decision: "pending_admin" | "approved" | "rejected"`, `reason: string`, optional `resolved_id?: string`) because moderators escalate (`"pending_admin"`) or decline (`"rejected"`), while administrators resolve (`"approved"` + `resolved_id`) or decline (`"rejected"`).
  5. **Fixes `reviewResource` decision enum (`20261125000400`, `moderation_service.go.md`)**: Types decisions strictly as `ModerationDecision` (`"published" | "changes_requested" | "rejected" | "hidden" | "archived"`).
  6. **Quarantine safety (`CHK7`)**: Contains zero download URL helpers; moderation file inspection relies strictly on `ModerationResourceDetail.files` metadata and `extracted_preview`.

## Imports
- `import { apiRequest, ApiError, type RequestOptions } from "@/lib/api/client"`
- `import type { AuditLogEntry, AuditLogQuery, CatalogueRequest, CatalogueRequestQueueQuery, HiddenResourceSummary, ListResponse, ModerationQueueItem, ModerationQueueQuery, ModerationResourceDetail, PaginationQuery, ReviewCatalogueRequestInput, ReviewResourceInput } from "@/lib/api/types"`

## Exports
```ts
import type { RequestOptions } from "@/lib/api/client";
import type {
  AuditLogEntry,
  AuditLogQuery,
  CatalogueRequest,
  CatalogueRequestQueueQuery,
  HiddenResourceSummary,
  ListResponse,
  ModerationQueueItem,
  ModerationQueueQuery,
  ModerationResourceDetail,
  PaginationQuery,
  ReviewCatalogueRequestInput,
  ReviewResourceInput,
} from "@/lib/api/types";

export const MAX_MODERATION_REASON_LENGTH = 500;
export const MAX_CATALOGUE_REASON_LENGTH = 1000;

export async function getModerationQueue(
  params?: ModerationQueueQuery,
  opts?: RequestOptions
): Promise<ListResponse<ModerationQueueItem>>;

export async function getModerationResourceDetail(
  resourceId: string,
  opts?: RequestOptions
): Promise<ModerationResourceDetail>;

export async function reviewResource(
  resourceId: string,
  input: ReviewResourceInput,
  opts?: RequestOptions
): Promise<void>;

export async function listEscalatedQueue(
  params?: PaginationQuery,
  opts?: RequestOptions
): Promise<ListResponse<ModerationQueueItem>>;

export async function listHiddenResources(
  params?: PaginationQuery,
  opts?: RequestOptions
): Promise<ListResponse<HiddenResourceSummary>>;

export async function permanentlyDeleteResource(
  resourceId: string,
  reason: string,
  opts?: RequestOptions
): Promise<void>;

export async function getCatalogueRequestsQueue(
  params?: CatalogueRequestQueueQuery,
  opts?: RequestOptions
): Promise<ListResponse<CatalogueRequest>>;

export async function reviewCatalogueRequest(
  requestId: string,
  input: ReviewCatalogueRequestInput,
  opts?: RequestOptions
): Promise<CatalogueRequest>;

export async function getAuditLog(
  params?: AuditLogQuery,
  opts?: RequestOptions
): Promise<ListResponse<AuditLogEntry>>;
```

## Connections to Other Files
- Delegates HTTP transport, `Authorization: Bearer` injection, `X-Request-Id` generation, base URL resolution (`NEXT_PUBLIC_API_URL` / `INTERNAL_API_URL`), and `ErrorResponse` -> `ApiError` parsing to `frontend/src/lib/api/client.ts`.
- Imports canonical TypeScript DTOs from `frontend/src/lib/api/types.ts`.
- Consumed (directly or equivalently via `api.moderation`, `api.catalogue`, `api.admin` on `client.ts`) by:
  - `frontend/src/components/moderation/ModerationQueue.tsx`
  - `frontend/src/components/moderation/ReviewPanel.tsx`
  - `frontend/src/app/moderator/page.tsx` (`frontend/src/app/(app)/moderator/page.tsx`, `frontend/src/app/(app)/moderator/queue/page.tsx`)
  - `frontend/src/app/admin/page.tsx` (`frontend/src/app/(app)/admin/page.tsx`).
- Routes through Kong (`infra/kong/kong.yml`) to:
  - `services/moderation-search/internal/handler/moderation.go` (`/api/v1/moderation/*`, `/api/v1/admin/moderation/escalated`, `/api/v1/admin/resources/hidden`, `/api/v1/admin/resources/{id}`)
  - `services/identity-catalogue/internal/handler/catalogue.go` (`/api/v1/catalogue/requests/queue`, `/api/v1/catalogue/requests/{id}/review`)
  - `services/identity-catalogue/internal/handler/admin.go` (`/api/v1/admin/audit-logs`).

## Endpoints / Logic Owned

| Function | Method & Path | Upstream Service | Payload / Query | Response |
|---|---|---|---|---|
| `getModerationQueue` | `GET /api/v1/moderation/queue` | `moderation-search` | `?course_id=&school_id=&page=&per_page=` | `ListResponse<ModerationQueueItem>` |
| `getModerationResourceDetail` | `GET /api/v1/moderation/resources/{id}` | `moderation-search` | — | `ModerationResourceDetail` |
| `reviewResource` | `POST /api/v1/moderation/resources/{id}/review` | `moderation-search` | `{ decision, reason? }` | `void` (`204 No Content`) |
| `listEscalatedQueue` | `GET /api/v1/admin/moderation/escalated` | `moderation-search` | `?page=&per_page=` | `ListResponse<ModerationQueueItem>` |
| `listHiddenResources` | `GET /api/v1/admin/resources/hidden` | `moderation-search` | `?page=&per_page=` | `ListResponse<HiddenResourceSummary>` |
| `permanentlyDeleteResource` | `DELETE /api/v1/admin/resources/{id}` | `moderation-search` | `?reason=...` + `{ reason }` | `void` (`204 No Content`) |
| `getCatalogueRequestsQueue` | `GET /api/v1/catalogue/requests/queue` | `identity-catalogue` | `?status=&programme_id=&kind=&page=&per_page=` | `ListResponse<CatalogueRequest>` |
| `reviewCatalogueRequest` | `POST /api/v1/catalogue/requests/{id}/review` | `identity-catalogue` | `{ decision, reason, resolved_id? }` | `CatalogueRequest` (`200 OK`) |
| `getAuditLog` | `GET /api/v1/admin/audit-logs` | `identity-catalogue` | `?actor_id=&entity_type=&entity_id=&action=&page=&per_page=` | `ListResponse<AuditLogEntry>` |

- **Client-Side Pre-Flight Validation (`MOD3`, `ADM3`, `20261125001100`)**:
  - `reviewResource`: trims `input.reason`; if `(input.decision === "changes_requested" || input.decision === "rejected")` and trimmed reason is empty (or exceeds `MAX_MODERATION_REASON_LENGTH`), throws `ApiError({ status: 422, code: "validation_error", message: "..." })` before dispatching network traffic.
  - `reviewCatalogueRequest`: trims `input.reason`; requires non-empty `reason` when `decision === "rejected"` (`<= 1000` chars) and non-empty `resolved_id` when `decision === "approved"`.
  - `permanentlyDeleteResource`: trims `reason`, rejects blank strings (`422`), and forwards both `query: { reason: trimmed }` and `body: { reason: trimmed }` matching `parseReasonFromDelete` in `services/moderation-search/internal/handler/moderation.go`.

## DB Tables & Columns Touched
- None directly from browser; endpoints operate on:
  - `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
  - `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_duplicate_flags`, `public.resource_reports`, `public.moderator_scopes`, `public.programme_courses`, `public.event_outbox`, `public.resource_search_documents`
  - `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_*_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`)
  - `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
  - SQL helpers `app_private.can_moderate_course`, `app_private.review_resource`, `app_private.review_catalogue_request`.

## Error Handling
- Preserves `AbortError` from `opts?.signal` cleanly during rapid queue switching or filter changes.
- Client-side validation errors throw structured `ApiError` (`422 validation_error`) matching backend envelopes.
- Backend `ApiError` responses propagate directly:
  - `401 unauthorized` -> session expired
  - `403 forbidden` -> missing `moderator`/`administrator` role, out-of-scope course/programme, self-approval attempt (`MOD4`), or `>72h` escalated item reviewed by non-admin (`MOD7`)
  - `404 not_found` -> resource or request already removed
  - `409 conflict` -> item already reviewed concurrently
  - `422 validation_error` -> missing reason, invalid decision, or missing `resolved_id`.

## Config / Env Vars
- None directly; inherits `NEXT_PUBLIC_API_URL` (browser) and `INTERNAL_API_URL` (SSR) via `frontend/src/lib/api/client.ts`.

## Test Notes
- Unit tests (`src/lib/api/moderation.test.ts` via Vitest with mocked `apiRequest` / `fetch`):
  - `getModerationQueue` calls `GET /api/v1/moderation/queue` with `course_id`, `school_id`, `page`, `per_page`, omitting `undefined` filters.
  - `reviewResource` rejects `"changes_requested"` or `"rejected"` with blank `reason` (`ApiError 422`) without calling `fetch`, and submits `POST /api/v1/moderation/resources/{id}/review` when valid.
  - `reviewCatalogueRequest` sends `POST /api/v1/catalogue/requests/{id}/review` with `{ decision: "approved", resolved_id, reason }` and rejects `"approved"` missing `resolved_id`.
  - `getAuditLog` serializes `entity_type`, `entity_id`, `actor_id`, and `action` query parameters against `GET /api/v1/admin/audit-logs`.
  - `permanentlyDeleteResource` sends both `?reason=` query param and JSON `{ reason }` body on `DELETE /api/v1/admin/resources/{id}`.
