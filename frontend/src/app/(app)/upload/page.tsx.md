# `frontend/src/app/(app)/upload/page.tsx`

## Purpose
Authenticated student contribution workspace under the `(app)` route group (`UPL1-8`, `CAT3`, `CAT5`, `CHK6`, `CHK7`, `MOD3`, `SEC5`, `SEC6`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`). Hosts the 3-step/multi-mode `<UploadForm />` authoring workflow (draft details + missing-option requests, direct presigned file uploads or HTTP(S) links, sharing-rights confirmation, and idempotent submission), daily upload quota tracking (`15/day` in `Asia/Karachi`), published metadata-only editing (`UPL7`), revision replacement, and `"My Contributions"` management.

**Architectural & Contradiction Reconciliation**:
- **Canonical route path (`/contribute` vs `/upload`)**:
  - In Next.js App Router, `(app)` is a route group omitted from URLs, so `frontend/src/app/(app)/upload/page.tsx` resolves to **`/upload`**, NOT `/contribute` (as `frontend/src/app/(app)/layout.tsx.md` earlier misstated). Meanwhile, `blueprint/CHECKLIST.md`, `AppShell.tsx`, `dashboard/page.tsx`, `resources/[id]/page.tsx`, `search/page.tsx`, and `frontend/src/app/contribute/page.tsx.md` establish **`/contribute` (`frontend/src/app/contribute/page.tsx`)** as the canonical contribution URL!
  - **Recommended resolution**: If the flat `frontend/src/app/contribute/page.tsx` structure is used, this `(app)/upload/page.tsx` route redirects `/upload` -> `/contribute` (preserving `?draft=` and `?action=` query params) so old links never 404; OR if the `(app)` route group owns the page instead of flat `app/contribute/page.tsx`, move/serve it at `/contribute`, omit any duplicate outer `<AppShell>` (provided by `frontend/src/app/(app)/layout.tsx`), and implement the exact contract below.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Replaces non-existent `identity-catalogue.requestContributionOption` & `resource.submitResource`**: Consumes `api.upload.*` and `api.catalogue.*` from `frontend/src/lib/api/client.ts` and DTOs from `frontend/src/lib/api/types.ts` (backing `POST /api/v1/resources/drafts`, `PATCH /api/v1/resources/{id}/draft`, `PATCH /api/v1/resources/{id}/metadata`, `POST /api/v1/resources/{id}/revisions`, `POST .../upload-urls`, `POST .../complete`, `POST .../submit`, and `POST /api/v1/catalogue/requests`).
  2. **Fixes catalogue cascade & `"Not sure"` support (`CAT2`, `CAT3`)**: Earlier stub showed a linear `School -> Programme -> Course -> Term -> Instructor` chain. Offerings are resolved per `Course` (`course_id` + `term_id?` + `instructor_id?`) supporting `NULL` (`"Not sure"`) for unknown term/instructor (`academic-catalogue.md`, `UploadForm.tsx.md`), and missing-option requests cover all 4 SQL kinds (`"course" | "instructor" | "term" | "resource_type"`, `20261125001100`) while blocking `Submit` if an open request (`pending_moderator` / `pending_admin`) remains unresolved on the draft.
  3. **Fixes provider-agnostic direct upload & URL rules (`UPL2`, `UPL4`, `AGENTS.md`)**: Replaces *"MinIO presigned URL"* with provider-agnostic `uploadFileToPresignedUrl(session.upload, file)` (`MinIO` locally or `Azure Blob SAS` in AKS, applying `session.upload.headers` without attaching the NustVerse JWT!), enforces `1..5` files `<= 25 MiB` (`26,214,400` bytes) across `.pdf`, `.docx`, `.pptx`, `.xlsx`, `.jpg`, `.jpeg`, `.png`, `.zip`, and allows `http://` or `https://` links (`^https?://[^/\s]+\S*$`).
  4. **Enforces Next.js 15 `<Suspense>` around `useSearchParams()`**: Reads `?draft=<uuid>` and `?action=metadata|replace` cleanly to resume drafts, edit published metadata without unpublishing (`UPL7`), or replace revisions.
  5. **Fixes redirect-on-submit behavior (`CHK7`)**: Submitting a new resource transitions it to **`processing`** (NOT `published`); instead of redirecting to a public `/resources/[id]` page that returns `404` to non-published viewers or lacks management context, refreshes `selectedContribution` / `quota` / `listMyContributions` and shows a confirmation banner with `submission_id` (and link to `/contribute?draft=<id>` or `/dashboard`).
  6. **Adds `15/day` (`Asia/Karachi`) quota & reviewer reason display (`UPL8`, `CHK6`, `MOD3`)**: Surfaces `used_today / daily_limit`, `last_review_reason` (`changes_requested` / `rejected`), `check_last_error` (`check_failed`), and `duplicate_flags`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, AlertTriangle, CheckCircle2, Clock, Edit3, ExternalLink, FilePlus2, FileWarning, Loader2, RefreshCw, Trash2 } from "lucide-react"`
- `import { UploadForm, type UploadFormMode } from "@/components/upload/UploadForm"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { CatalogueRequest, ContributionDetail, ContributionSummary, ResourceStatus, SubmitResult, UploadQuotaStatus } from "@/lib/api/types"`
*(Note: omit `<AppShell>` wrapper inside `(app)/upload/page.tsx` because `frontend/src/app/(app)/layout.tsx` wraps all `(app)` children in `<AppShell>`; if rendered standalone outside `(app)/layout.tsx`, wrap in `<AppShell>`.)*

## Exports
```tsx
export default function UploadPage(): React.JSX.Element;
```

Internal subcomponents, types & helpers:
```tsx
function UploadPageContent(): React.JSX.Element;
```
```ts
type ContributionFilter = "all" | ResourceStatus;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STATUS_BADGE_META: Record<ResourceStatus, { label: string; className: string }>;

function isValidUuid(value: unknown): value is string;
function resolveUploadFormMode(
  contribution: ContributionDetail | null,
  requestedAction: "metadata" | "replace"
): UploadFormMode;
function canEditOrReplace(status: ResourceStatus): boolean;
```

## Connections to Other Files
- Wrapped by `frontend/src/app/(app)/layout.tsx` (`Server Component` enforcing Supabase session, email verification, onboarding, and suspension redirects + `<AppShell>`).
- Edge-protected by `frontend/src/middleware.ts` (`AUTH4`, `PROF1`).
- Embeds `<UploadForm />` and `UploadFormMode` from `frontend/src/components/upload/UploadForm.tsx` (reconciled canonical path for `frontend/src/components/resource/UploadForm.tsx`).
- Canonical sibling equivalent: `frontend/src/app/contribute/page.tsx` (if redirecting `/upload` -> `/contribute`, preserves `?draft=` and `?action=` query parameters).
- Calls `frontend/src/lib/api/client.ts` (`api.upload.getMyQuota`, `api.upload.listMyContributions`, `api.upload.getMyContribution`, `api.upload.deleteDraft`, `api.catalogue.listMyRequests`) and consumes contracts from `frontend/src/lib/api/types.ts`.
- Links to `/resources/[id]` (for `published` items), `/contribute?draft=<id>` / `/upload?draft=<id>`, and `/dashboard`.

## Endpoints / Logic Owned
- **Query Param Hydration & Bootstrap (`UploadPageContent`)**:
  - Reads `?draft=<uuid>` and `?action=metadata|replace` via `useSearchParams()` inside `<Suspense>`.
  - Concurrently calls `Promise.allSettled`:
    1. `api.upload.getMyQuota()` -> `GET /api/v1/me/upload-quota` (`used_today`, `daily_limit: 15`, `remaining_today`, `timezone: "Asia/Karachi"`).
    2. `api.upload.listMyContributions({ page: myPage, per_page: 20, status })` -> `GET /api/v1/me/resources`.
    3. `api.catalogue.listMyRequests({ page: 1, per_page: 20 })` -> `GET /api/v1/me/catalogue-requests`.
  - When `?draft=<uuid>` passes `isValidUuid`, calls `api.upload.getMyContribution(draftId)` (`GET /api/v1/resources/{id}/manage`).
- **3-Step Authoring & Mode Switching (`<UploadForm />`)**:
  - **New / Draft (`mode="draft"`)**:
    - Step 1 (Details): Course -> Term (`"Not sure"` supported) & Instructor (`"Not sure"` supported) resolved to `offering_id`, `resource_type_id`, `title` (`5..120` chars on submit; optional on draft save), `description`, up to `5` `tag_ids`, and `"Request missing course / instructor / term / type"` modal (`POST /api/v1/catalogue/requests`, `20261125001100`).
    - Step 2 (Content): Toggle `"Upload files"` (`1..5` files, `<= 25 MiB`, allowed extensions, direct `PUT` to presigned quarantine URL + completion check) or `"Add a link"` (`http://`/`https://` URL).
    - Step 3 (Confirm & Submit): Summary + sharing rights checkbox (`UPL7`) + client-generated UUID `idempotency_key` (`UPL8`) -> `POST /api/v1/resources/{id}/submit` (`202 Accepted`).
  - **Published Resource (`status === "published"`)**:
    - Switches between `"Edit Metadata (Stays Published)"` (`mode="metadata_only"` -> `PATCH /api/v1/resources/{id}/metadata`) and `"Replace Files / Link (Requires Re-check)"` (`mode="replace_revision"` -> creates new revision and warns that submitting enters `processing` and hides listing until re-approval).
- **Feedback, Check Errors, Duplicate Flags & My Contributions List**:
  - Displays `last_review_reason` (`changes_requested` / `rejected`), `current_revision.check_last_error` (`check_failed`), `duplicate_flags` (`similarity >= 0.6`), and `catalogue_requests` status/decline `review_reason`.
  - Renders read-only status summary when `status` is `"processing"`, `"pending_review"`, `"hidden"`, or `"archived"`.
  - Supports deleting `"draft"` items via `api.upload.deleteDraft(id)` (`DELETE /api/v1/resources/{id}/draft`).

## DB Tables & Columns Touched
None directly from browser; consumes Kong-fronted APIs (`services/resource` and `services/identity-catalogue`) reading/writing:
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at`)
- `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`)
- `public.resource_tags` (`resource_id`, `tag_id`) and `public.tags` (`id`, `name`, `is_active`)
- `public.upload_sessions` (`id`, `file_id`, `requested_by`, `created_at`, `expires_at`, `completed_at`)
- `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`) and `public.platform_settings` (`daily_upload_limit`, `upload_timezone`)
- `public.resource_submissions` (`id`, `resource_id`, `revision_id`, `submitted_by`, `idempotency_key`)
- `public.file_check_jobs` (`id`, `revision_id`, `state`, `last_error`) and `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`)
- `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_at`, `review_reason`).

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/contribute")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`; `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- Malformed `?draft=` UUID or `404 not_found` from `getMyContribution` displays inline `"Draft not found or inaccessible"` alert with `"Start New Contribution"` action without crashing the page.
- `422 catalogue_request_pending`, `422 validation_error`, `422 upload_missing_object`, `422 upload_size_mismatch`, `429 quota_exceeded` (`15/day`), and `429 rate_limited` surface inline banners while preserving saved draft state.
- Presigned `PUT` expiration (`403` from storage after `10m`) triggers per-file retry without losing already-completed file slots.

## Config / Env Vars
- None directly (`NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_STORAGE_ORIGIN` are consumed via `frontend/src/lib/api/client.ts` and `frontend/next.config.ts`).

## Test Notes
- Component tests (`src/app/(app)/upload/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `UploadForm`, and `next/navigation`):
  - Renders `<UploadForm mode="draft" />` and daily quota (`used_today / 15`) without duplicating `<AppShell>` when nested under `(app)/layout.tsx`.
  - Rejects malformed `?draft=not-a-uuid` locally without calling `api.upload.getMyContribution`.
  - Loads `?draft=<uuid>` with `status === "changes_requested"` and renders `last_review_reason`.
  - Switches published resources between `mode="metadata_only"` and `mode="replace_revision"`.
  - Renders read-only status summary (no editable form) when `status` is `"processing"` or `"pending_review"`.
  - Deleting a `"draft"` row calls `api.upload.deleteDraft(id)` after confirmation and refreshes quota/list on `onSubmitted`.
