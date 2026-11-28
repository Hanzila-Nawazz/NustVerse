# `frontend/src/components/moderation/ReviewPanel.tsx`

## Purpose
Side panel / split-pane inspection and decision drawer rendered when a moderator or administrator selects a resource in the moderation queue (`MOD1-7`, `CHK3`, `CHK4`, `CHK7`, `SEC7`, `20261125000400`). Loads safe inspection details (`ModerationResourceDetail`) without ever requesting quarantine download URLs, displays extracted text previews, duplicate flags, user reports, and audit history, and enforces self-approval, 72-hour escalation, and required-reason rules before submitting a moderation decision.

**Architectural & Contradiction Reconciliation**:
- Fixes five contradictions from the earlier thin stub:
  1. **Canonical DTOs & detail loading (`ModerationResourceDetail` + `ModerationDecision`, NOT `QueueItem` + `string`)**: Replaces `item: QueueItem` (`frontend/src/lib/types/api.ts`) with `resourceId: string | null` (loading `api.moderation.getDetail(resourceId)` per `ModerationQueue.tsx.md`) plus optional `initialDetail` for SSR/testing, and types decisions strictly as **`ModerationDecision`** (`"published" | "changes_requested" | "rejected" | "hidden" | "archived"`).
  2. **Quarantine safety (`CHK7`, `PROJECT_CONTEXT.md`)**: Never calls `api.resources.createDownloadUrl` or renders download/storage links for files inside the moderation panel. Displays safe file inspection fields (`original_name`, `byte_size`, `detected_format`, `antivirus_result`, `check_status`, `storage_state`, `sha256`, `duplicate_of_file_id`, `extracted_pages`, and `extracted_preview` truncated to 2,000 chars), and validates `http:` / `https:` links via `safeExternalHref` when `content_kind === "link"`.
  3. **Self-approval & 72-hour escalation guards (`MOD4`, `MOD7`, `20261125000400`)**: Disables `"published"` (`Approve & Publish`) whenever `detail.is_own_upload === true`, and disables all review actions for non-admin moderators when `detail.status === "pending_review" && detail.is_escalated === true`.
  4. **Status-aware legal decisions & required reason (`MOD3`, `moderation_service.go`)**: Surfaces only transitions permitted by `app_private.review_resource` for the current `detail.status` (`pending_review`, `published`, `hidden`). Requires non-empty trimmed `reason` (`1..500` chars) for `"changes_requested"` and `"rejected"`, while permitting an optional `reason` audit note (never forcibly disabled) for `"published"`, `"hidden"`, and `"archived"`.
  5. **Surfaces duplicate flags, reports, and per-resource audit history (`CHK4`, `MOD5`, `MOD6`)**: Displays similarity warnings (`resource_duplicate_flags`), user reports (`resource_reports`), and immutable `audit_log` entries (`audit_history`) alongside `"Not sure"` support for optional `term_season` / `instructor_name` (`CAT3`).

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { AlertCircle, AlertTriangle, CheckCircle2, Clock, ExternalLink, FileText, Flag, History, Loader2, ShieldAlert, X, XCircle } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { ModerationDecision, ModerationResourceDetail, ReviewResourceInput } from "@/lib/api/types"`

## Exports
```tsx
export const MAX_REVIEW_REASON_LENGTH = 500;

export interface ReviewPanelProps {
  resourceId: string | null;
  initialDetail?: ModerationResourceDetail | null;
  isAdmin?: boolean;
  onClose: () => void;
  onReviewed?: (resourceId: string, decision: ModerationDecision) => void | Promise<void>;
  onReviewSubmit?: (resourceId: string, input: ReviewResourceInput) => Promise<void>;
}

export function getAvailableDecisions(
  detail: Pick<ModerationResourceDetail, "status" | "is_own_upload" | "is_escalated">,
  isAdmin: boolean
): ReadonlyArray<{
  decision: ModerationDecision;
  label: string;
  disabled: boolean;
  disabledReason?: string;
  requiresReason: boolean;
  requiresConfirmation: boolean;
  tone: "primary" | "warning" | "danger" | "neutral";
}>;

export function safeExternalHref(raw?: string): string | null;
export function formatBytes(bytes: number): string;

export function ReviewPanel({
  resourceId,
  initialDetail = null,
  isAdmin = false,
  onClose,
  onReviewed,
  onReviewSubmit,
}: ReviewPanelProps): React.JSX.Element | null;
```

## Connections to Other Files
- Consumes `ModerationResourceDetail`, `ModerationDecision`, and `ReviewResourceInput` from `frontend/src/lib/api/types.ts`.
- Calls `api.moderation.getDetail(resourceId)` and `api.moderation.reviewResource(resourceId, input)` from `frontend/src/lib/api/client.ts` (backed by `services/moderation-search/internal/handler/moderation.go`, `moderation_service.go`, and `moderation_repo.go`).
- Paired with `frontend/src/components/moderation/ModerationQueue.tsx` inside `frontend/src/app/moderator/page.tsx` (`frontend/src/app/(app)/moderator/page.tsx`) and `frontend/src/app/admin/page.tsx`.
- Links to `/users/${detail.uploader_id}` (`frontend/src/app/users/[id]/page.tsx`), `/resources/${flag.candidate_resource_id}` (`frontend/src/app/resources/[id]/page.tsx` when `candidate_status === "published"`), and `/admin` (when escalated `> 72h`).

## Endpoints / Logic Owned
- **Detail Hydration (`GET /api/v1/moderation/resources/{id}`)**:
  - When `resourceId` is non-null (and `initialDetail?.resource_id !== resourceId`), creates an `AbortController`, resets `decision`, `reason`, and confirmation state, and calls `api.moderation.getDetail(resourceId, { signal })`.
  - Displays loading skeleton while fetching and renders nothing (`null`) when `resourceId === null`.
- **Metadata & Quarantine-Safe File Inspection (`CHK7`, `CAT3`, `SEC7`)**:
  - Header: `detail.title`, status pill (`detail.status`), `resource_type_name`, `school_abbreviation`, `course_code` — `course_title`, offering (`term_season && term_year ? "${term_season} ${term_year}" : "Term: Not sure"`, `instructor_name ?? "Instructor: Not sure"`), `tags`, `description`, and uploader (`uploader_name`, `uploader_year_tag`) linking to `/users/${detail.uploader_id}` (never renders email).
  - Escalation banner: shows `pending_since` and `escalation_at` countdown; if `detail.is_escalated && !isAdmin`, renders a prominent `"Escalated (>72h) — Administrator review required"` lock banner.
  - Content section:
    - If `content_kind === "link"`: displays validated `safeExternalHref(detail.link_url)` (`http:`/`https:` only, `target="_blank" rel="noopener noreferrer"`).
    - If `content_kind === "files"`: renders each `ModerationFileDetail` card with `original_name`, `formatBytes(byte_size)`, `detected_format`, `antivirus_result`, `check_status`, `storage_state`, `sha256`, `duplicate_of_file_id` badge, `extracted_pages`, and a collapsible `<pre>` for `extracted_preview` (never requests signed download URLs).
  - Intelligence tabs/sections:
    - **Duplicate Flags (`CHK4`)**: lists `detail.duplicate_flags` with rounded similarity percentage (`Math.round(similarity * 100)%`), `candidate_status`, and link to `/resources/${candidate_resource_id}` when published.
    - **Reports (`MOD5`)**: lists `detail.reports` (`reporter_name`, `reason`, `created_at`).
    - **Audit History (`MOD6`)**: lists `detail.audit_history` (`action`, `actor_name ?? "System"`, `reason`, `created_at`).
- **Decision Form & Confirmation (`MOD3`, `MOD4`, `MOD7`)**:
  - `getAvailableDecisions(detail, isAdmin)`:
    - `"pending_review"`:
      - `"published"` (`Approve & Publish`): disabled if `detail.is_own_upload` (`"Cannot self-approve your own upload"`) or `detail.is_escalated && !isAdmin`.
      - `"changes_requested"` (`Request Changes`): `requiresReason: true`; disabled if `detail.is_escalated && !isAdmin`.
      - `"rejected"` (`Reject`): `requiresReason: true`, `requiresConfirmation: true`; disabled if `detail.is_escalated && !isAdmin`.
    - `"published"`:
      - `"hidden"` (`Hide Resource`): `requiresConfirmation: true`.
      - `"archived"` (`Archive Resource`): `requiresConfirmation: true`.
    - `"hidden"` (only when `isAdmin === true`):
      - `"published"` (`Restore & Publish`), `"archived"` (`Archive Resource`).
  - Reason textarea (`maxLength={500}`): marks label required when `requiresReason === true` (`changes_requested`, `rejected`) and blocks submission client-side with an inline validation error if `reason.trim().length === 0`.
  - Confirmation step: for `requiresConfirmation === true` (`rejected`, `hidden`, `archived`) or when clicked once, reveals inline `"Confirm decision"` / `"Cancel"` action (or confirmation checkbox) to prevent accidental rejection/hiding.
  - Submits via `onReviewSubmit ? onReviewSubmit(detail.resource_id, input) : api.moderation.reviewResource(detail.resource_id, input)`, then calls `await onReviewed?.(detail.resource_id, decision)` and closes or refreshes cleanly.

## DB Tables & Columns Touched
- None directly from browser; backed by `GET /api/v1/moderation/resources/{id}` and `POST /api/v1/moderation/resources/{id}/review` reading/writing:
  - `public.resources` (`id`, `title`, `description`, `status`, `uploader_id`, `offering_id`, `resource_type_id`, `current_revision_id`, `pending_since`, `published_at`, `updated_at`)
  - `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
  - `public.resource_revisions`, `public.resource_files` (`id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
  - `public.resource_duplicate_flags`, `public.resource_reports`, `public.audit_log`, `public.event_outbox`, `public.resource_search_documents`
  - `app_private.review_resource(uuid, uuid, text, text)`.

## Error Handling
- Silently ignores `AbortError` when switching rapidly between queue items.
- `ApiError` `403 forbidden` (e.g., item outside moderator scope, self-approval, or escalated past 72h mid-review) or `409 conflict` (already reviewed by another moderator) -> displays actionable inline error alert and triggers `onReviewed?.(...)` / queue reload.
- `ApiError` `422 validation_error` -> binds server error message to the reason field / inline alert.
- `ApiError` `404 not_found` -> shows `"Resource is no longer in the moderation queue"` with close button.
- Validates external links (`safeExternalHref`) to reject `javascript:` or `data:` URIs.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/components/moderation/ReviewPanel.test.tsx` via Vitest + `@testing-library/react` with mocked `api.moderation`):
  - Loads `api.moderation.getDetail(resourceId)` on selection, displays `extracted_preview`, `duplicate_flags`, `reports`, and `audit_history`, and never calls `createDownloadUrl` (`CHK7`).
  - Disables `"Approve & Publish"` (`"published"`) when `detail.is_own_upload === true` (`MOD4`).
  - Disables all decision buttons for non-admin moderators when `detail.is_escalated === true` (`MOD7`), while enabling them when `isAdmin === true`.
  - Rejects submitting `"changes_requested"` or `"rejected"` with empty/whitespace `reason` (`MOD3`), and calls `api.moderation.reviewResource(id, { decision: "changes_requested", reason })` once confirmed/submitted.
  - Rejects `javascript:alert(1)` in `link_url` via `safeExternalHref`.
