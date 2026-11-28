# `frontend/src/app/contribute/page.tsx`

## Purpose
Student resource authoring, draft management, published metadata editing, revision replacement, and upload-quota tracking workspace at `/contribute` (`UPL1-8`, `CAT5`, `CHK6`, `MOD3`, `SEC6`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`). Embeds `<UploadForm />` inside `<AppShell>`, loads optional `?draft=<uuid>` contributions for resuming or editing, provides a status-filterable `"My Contributions"` list with draft deletion, surfaces reviewer reasons (`changes_requested`, `rejected`, `check_failed`) and linked catalogue request statuses, and enforces Next.js 15 `<Suspense>` boundaries around `useSearchParams()`.

**Architectural & Contradiction Reconciliation**:
- **Archived-resource replacement alignment (`20261125000300`, `20261125000800`, `20261125001000`, `resource_repo.go.md`)**: Aligns `canEditOrReplace(status)` with PostgreSQL state-machine rules: `processing`, `pending_review`, and `hidden` are strictly read-only (`false`), `published` exposes dual-mode `"metadata_only"` / `"replace_revision"` tabs, `archived` permits `"replace_revision"` only (because `app_private.edit_contribution` excludes `'archived'` while `CreateRevision` and `app_private.submit_resource` permit `'archived' -> 'processing'`), and `draft` / `changes_requested` / `rejected` / `check_failed` render `"draft"` authoring/resubmission mode.
- **Filter query & account-gate parity (`client.ts.md`, `AppShell.tsx.md`)**: Maps `statusFilter === "all"` to `undefined` when calling `api.upload.listMyContributions`, and handles `403 email_not_verified` alongside `401`, `403 profile_incomplete`, and `403 account_suspended`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useMemo, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, AlertTriangle, CheckCircle2, Clock, Edit3, ExternalLink, FilePlus2, FileWarning, Loader2, RefreshCw, Trash2 } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { UploadForm, type UploadFormMode } from "@/components/upload/UploadForm"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { CatalogueRequest, ContributionDetail, ContributionSummary, ResourceStatus, SubmitResult, UploadQuotaStatus } from "@/lib/api/types"`

## Exports
```tsx
export default function ContributePage(): React.JSX.Element;
```

Internal subcomponents, types, constants & helpers:
```tsx
function ContributePageContent(): React.JSX.Element;
```
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ContributionFilter = "all" | ResourceStatus;

const STATUS_BADGE_META: Record<ResourceStatus, { label: string; className: string }>;

function isValidUuid(value: unknown): value is string;
function resolveFormMode(
  contribution: ContributionDetail | null,
  requestedAction: "metadata" | "replace"
): UploadFormMode;
function canEditOrReplace(status: ResourceStatus): boolean;
```

## Connections to Other Files
- Wrapped in `<AppShell>` (`frontend/src/components/layout/AppShell.tsx`).
- Embeds `<UploadForm />` and imports `UploadFormMode` (`frontend/src/components/upload/UploadForm.tsx`).
- Calls `frontend/src/lib/api/client.ts`:
  - `api.upload.getMyQuota()`, `api.upload.listMyContributions({ page, per_page: 20, status })`, `api.upload.getMyContribution(draftId)`, `api.upload.deleteDraft(id)` (`services/resource/internal/handler/upload.go`).
  - `api.catalogue.listMyRequests({ page: 1, per_page: 20 })` (`services/identity-catalogue/internal/handler/catalogue.go`).
- Consumes `ContributionSummary`, `ContributionDetail`, `UploadQuotaStatus`, `CatalogueRequest`, `SubmitResult`, and `ResourceStatus` from `frontend/src/lib/api/types.ts`.
- Navigated to from:
  - `frontend/src/components/layout/AppShell.tsx` (`"Contribute"` CTA -> `/contribute`)
  - `frontend/src/app/dashboard/page.tsx` (`contributionHref` -> `/contribute?draft=<id>`)
  - `frontend/src/app/resources/[id]/page.tsx` (`"Edit / Replace Resource"` -> `/contribute?draft=<id>`)
  - `frontend/src/app/search/page.tsx` empty state (`/contribute`)
  - `services/worker-notification/internal/mailer/smtp.go` email deep links (`/contribute?draft=<id>`).
- Navigates to `/resources/[id]` (`frontend/src/app/resources/[id]/page.tsx`) for published items or updates `?draft=<id>` via `router.replace`.

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Purpose | Success Status & Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/me/upload-quota` | Load daily submission count & limit (`Asia/Karachi`) | `200 OK` -> `UploadQuotaStatus` |
  | `GET` | `/api/v1/me/resources?page={p}&per_page=20&status={s}` | List caller's contributions (`status` omitted when `"all"`) | `200 OK` -> `ListResponse<ContributionSummary>` |
  | `GET` | `/api/v1/resources/{id}/manage` | Load owner contribution detail, revisions & linked requests | `200 OK` -> `ContributionDetail` |
  | `DELETE` | `/api/v1/resources/{id}/draft` | Delete an unsubmitted `"draft"` contribution | `204 No Content` |
  | `GET` | `/api/v1/me/catalogue-requests?page=1&per_page=20` | List caller's submitted missing-catalogue requests | `200 OK` -> `ListResponse<CatalogueRequest>` |
  - Plus draft/revision/upload/submit/catalogue-request endpoints delegated to `<UploadForm />` (`POST/PATCH /api/v1/resources/drafts`, `PATCH /api/v1/resources/{id}/draft`, `PATCH /api/v1/resources/{id}/metadata`, `POST /api/v1/resources/{id}/revisions`, `POST .../upload-urls`, `POST .../complete`, `DELETE .../files/{fileId}`, `POST /api/v1/resources/{id}/submit`, `POST /api/v1/catalogue/requests`).
- **Workspace Bootstrap & URL Synchronization**:
  - Reads `draft` (`?draft=<uuid>`) and optional `action` (`"metadata" | "replace"`) from `useSearchParams()`.
  - Concurrently (`Promise.allSettled`) loads `api.upload.getMyQuota()`, `api.upload.listMyContributions({ page: myPage, per_page: 20, status: statusFilter === "all" ? undefined : statusFilter })`, and `api.catalogue.listMyRequests({ page: 1, per_page: 20 })`.
  - When `draft` query param is present and passes `isValidUuid`, calls `api.upload.getMyContribution(draftId)` to hydrate `selectedContribution`.
  - Clicking `"New Contribution"` clears `?draft` (`router.replace("/contribute")`) and resets `selectedContribution = null` (`UploadForm` starts fresh in `"draft"` mode).
- **Published & Archived Contribution Form Modes (`UPL7`, `20261125000800`, `20261125001000`)**:
  - `canEditOrReplace(status)` returns `true` for `"draft"`, `"changes_requested"`, `"rejected"`, `"check_failed"`, `"published"`, and `"archived"`, and `false` for `"processing"`, `"pending_review"`, and `"hidden"`.
  - When `selectedContribution.status === "published"`:
    - `resolveFormMode` selects `"replace_revision"` if `requestedAction === "replace"`, else `"metadata_only"` (with tab switcher `"Edit Metadata (Stays Published)"` and `"Replace Files / Link (Requires Re-check)"`).
    - `"metadata_only"` edits `title`, `description`, and `tags` via `PATCH /api/v1/resources/{id}/metadata` without unpublishing.
    - `"replace_revision"` warns that submitting a new file/link revision transitions the resource to `processing` and temporarily removes the public listing until file checks and moderator re-approval complete.
  - When `selectedContribution.status === "archived"`:
    - `resolveFormMode` selects `"replace_revision"` (archived resources cannot edit metadata in place via `edit_contribution`, and submitting a replacement revision transitions `archived -> processing`).
- **Reviewer Feedback, Check Failure & Duplicate Flag Banners (`CHK6`, `MOD3`)**:
  - For `changes_requested` or `rejected` contributions, renders `selectedContribution.last_review_reason` prominently above `<UploadForm />`.
  - For `check_failed` contributions, renders `selectedContribution.current_revision?.check_last_error` and prompts replacing the failed revision.
  - When `(selectedContribution.duplicate_flags?.length ?? 0) > 0`, displays a non-blocking warning listing flagged same-course similar titles (`similarity >= 0.6`).
  - For `processing`, `pending_review`, or `hidden` items (`canEditOrReplace(status) === false`), displays a read-only status summary card (revision files/link, submission timestamps, `last_review_reason` if hidden, and `"View Public Listing"` or `"Refresh Status"` button) instead of an editable `<UploadForm />`.
- **My Contributions & Draft Deletion (`UPL5`)**:
  - Filterable by `ContributionFilter` (`"all"`, `"draft"`, `"processing"`, `"pending_review"`, `"changes_requested"`, `"check_failed"`, `"published"`, `"rejected"`, `"hidden"`, `"archived"`), paginated (`20`/page with `has_more`).
  - Allows deleting items in `"draft"` status via `api.upload.deleteDraft(id)` (after inline confirmation), refreshing the list and clearing `selectedContribution` if the deleted draft was open.
- **Submission & Save Callbacks**:
  - `onSaved(contribution)`: updates `selectedContribution`, refreshes `listMyContributions` and `listMyRequests`, and syncs URL to `/contribute?draft=${contribution.id}`.
  - `onSubmitted(result)`: updates `selectedContribution = result.resource`, refreshes `getMyQuota()` and `listMyContributions()`, and displays a confirmation banner showing `submission_id` and next step (`"Queued for security & duplicate checks"`).

## DB Tables & Columns Touched
- None directly from browser; consumes HTTP endpoints backed by:
  - `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`), `public.platform_settings` (`daily_upload_limit`, `upload_timezone`)
  - `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at`)
  - `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at`)
  - `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`)
  - `public.resource_tags` (`resource_id`, `tag_id`), `public.tags` (`id`, `name`, `is_active`), `public.upload_sessions` (`id`, `file_id`, `requested_by`, `expires_at`, `completed_at`)
  - `public.resource_submissions` (`id`, `resource_id`, `revision_id`, `submitted_by`, `idempotency_key`), `public.file_check_jobs` (`id`, `revision_id`, `state`, `last_error`), `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`)
  - `public.audit_log` (`entity_type`, `entity_id`, `action`, `reason`, `created_at`), `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`)
  - `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`).

## Error Handling
- `ApiError` account gates:
  - `401 unauthorized` -> `router.replace("/login?next=/contribute...")`
  - `403 email_not_verified` -> `router.replace("/login?verify=1")`
  - `403 profile_incomplete` -> `router.replace("/onboarding")`
  - `403 account_suspended` -> `router.replace("/profile?suspended=1")`
- Malformed `?draft=<bad>` UUID or `ApiError` `404 not_found` on `getMyContribution` -> displays inline `"Draft not found or inaccessible"` alert with a `"Start New Contribution"` button without issuing an invalid UUID request.
- `ApiError` `409 conflict` / `422 validation_error` on `deleteDraft` (e.g., draft already submitted in another tab) -> displays inline error and refreshes `listMyContributions()`.
- Quota exhaustion (`quota.remaining_today === 0`) renders an explicit warning banner explaining that drafts and replacement revisions on existing resources remain allowed (`resources.first_submitted_at IS NOT NULL`), while new first-time submissions wait until tomorrow (`Asia/Karachi`).

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts` and CSP `connect-src` storage origin in `frontend/next.config.ts`).

## Test Notes
- Component tests (`src/app/contribute/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `UploadForm`, and `next/navigation`):
  - Renders `<UploadForm mode="draft" />` by default and displays `quota.used_today / quota.daily_limit` (`Asia/Karachi`).
  - Loads `?draft=<uuid>` via `api.upload.getMyContribution`, renders `last_review_reason` when `status === "changes_requested"`, and blocks malformed `?draft=bad` without calling the API.
  - Passes `status: undefined` (not `"all"`) to `api.upload.listMyContributions` when filter is `"all"`.
  - For `status === "published"`, defaults to `mode="metadata_only"` and switches to `mode="replace_revision"` when `"Replace Files / Link"` tab is clicked; for `status === "archived"`, renders `mode="replace_revision"`.
  - For `status === "pending_review"` or `"processing"` or `"hidden"`, renders read-only status summary rather than an editable `<UploadForm />`.
  - Clicking Delete on a `"draft"` row calls `api.upload.deleteDraft(id)` after confirmation and removes it from the list.
  - `onSubmitted` callback refreshes `api.upload.getMyQuota` and `api.upload.listMyContributions`.
