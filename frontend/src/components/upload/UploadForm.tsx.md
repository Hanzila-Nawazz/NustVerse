# `frontend/src/components/upload/UploadForm.tsx`

## Purpose
Comprehensive NustVerse contribution authoring, direct quarantine upload, owner metadata edit, revision replacement, and missing-catalogue-option request form (`UPL1-8`, `CAT3`, `CAT5`, `CHK7`, `SEC5`, `SEC6`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`). Handles creating and resuming drafts, resolving `(course, term, instructor)` selections to `course_offering_id` (supporting `"Not sure"` unknown term/instructor), uploading up to 5 files (`<= 25 MiB` each) directly to presigned storage URLs with per-slot progress, submitting idempotently, editing metadata without unpublishing, replacing content via new revisions, and requesting missing courses, instructors, terms, or resource types linked to the draft.

**Architectural & Contradiction Reconciliation**:
- **Single authoring host (`contribute/page.tsx.md`, `resources/[id]/page.tsx.md`)**: Embedded exclusively by `frontend/src/app/contribute/page.tsx` (`"draft"`, `"metadata_only"`, and `"replace_revision"` modes); `frontend/src/app/resources/[id]/page.tsx` routes editing owners to `/contribute?draft=${detail.id}` rather than duplicating `<UploadForm />` in drawers.
- **Exact DB & endpoint alignment (`upload.go.md`, `20261125000600`, `20261125001100`)**: Uses `PATCH /api/v1/resources/{id}/draft` (not `PATCH /resources/drafts`), references `public.event_outbox` (not `outbox_events`), restricts draft-linked `POST /api/v1/catalogue/requests` (`app_private.request_contribution_option`) to `draft` and `changes_requested` states, and allows replacement submissions on previously submitted resources even when `quota.remaining_today === 0` (`resources.first_submitted_at IS NOT NULL`).

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react"`
- `import { AlertCircle, CheckCircle2, Clock, FileUp, Link2, Loader2, Plus, Send, ShieldCheck, Trash2, UploadCloud, X } from "lucide-react"`
- `import { api, ApiError, uploadFileToPresignedUrl } from "@/lib/api/client"`
- `import { ALLOWED_FILE_EXTENSIONS, MAX_FILE_SIZE_BYTES, MAX_UPLOAD_FILES, type CatalogueRequestKind, type ContentKind, type ContributionDetail, type Course, type CourseOffering, type Instructor, type ResourceFileView, type ResourceRevisionView, type ResourceType, type SubmitResult, type Tag, type Term, type UploadQuotaStatus } from "@/lib/api/types"`

## Exports
```tsx
export type UploadFormMode = "draft" | "metadata_only" | "replace_revision";

export interface UploadFormProps {
  initialContribution?: ContributionDetail | null;
  mode?: UploadFormMode;
  quota?: UploadQuotaStatus | null;
  onSaved?: (contribution: ContributionDetail) => void;
  onSubmitted?: (result: SubmitResult) => void;
  onCancel?: () => void;
}

export function validateUploadFile(file: File): string | null;
export function isValidHttpUrl(raw: string): boolean;
export function matchOfferingId(
  offerings: CourseOffering[],
  courseId: string,
  termId: string,
  instructorId: string
): string | null;

export function UploadForm({
  initialContribution = null,
  mode,
  quota = null,
  onSaved,
  onSubmitted,
  onCancel,
}: UploadFormProps): React.JSX.Element;
```

Internal state types & helpers:
```ts
interface SlotUploadProgress {
  slot: number;
  fileName: string;
  byteSize: number;
  percent: number;
  status: "queued" | "signing" | "uploading" | "completing" | "done" | "error";
  error?: string;
}

interface MissingOptionModalState {
  open: boolean;
  kind: CatalogueRequestKind;
  proposedName: string;
  proposedCode: string;
  details: string;
}

function resolveEditableRevision(contribution: ContributionDetail | null, effectiveMode: UploadFormMode): ResourceRevisionView | null;
```

## Connections to Other Files
- Imports `api`, `ApiError`, and `uploadFileToPresignedUrl` from `frontend/src/lib/api/client.ts`.
- Imports DTOs and upload constants (`ALLOWED_FILE_EXTENSIONS`, `MAX_UPLOAD_FILES`, `MAX_FILE_SIZE_BYTES`) from `frontend/src/lib/api/types.ts`.
- Embedded by `frontend/src/app/contribute/page.tsx` (`"draft"`, `"metadata_only"`, and `"replace_revision"` modes); reached from `frontend/src/app/resources/[id]/page.tsx` via `/contribute?draft=${detail.id}`.
- Aligns with backend workflows in:
  - `services/resource/internal/handler/upload.go` and `services/resource/internal/service/upload_service.go` (field bounds, `1..5` slots, `25 MiB` cap, extension hints, quarantine byte verification, `catalogue_request_pending` gate, idempotent submission).
  - `services/identity-catalogue/internal/handler/catalogue.go` and `services/identity-catalogue/internal/service/catalogue_service.go` (`POST /api/v1/catalogue/requests` linked to `resource_id`).
- Aligns with CSP `connect-src` (`NEXT_PUBLIC_STORAGE_ORIGIN`) in `frontend/next.config.ts`.

## Endpoints / Logic Owned

### API Endpoints Consumed
| Method | Path | Purpose | Success Status & Response Shape |
|---|---|---|---|
| `GET` | `/api/v1/catalogue/{courses,terms,instructors,resource-types,tags,offerings}` | Load active catalogue dropdowns & offerings | `200 OK` -> `ListResponse` / `ItemsResponse` |
| `GET` | `/api/v1/me/upload-quota` | Hydrate daily quota when `quota` prop is null | `200 OK` -> `UploadQuotaStatus` |
| `POST` | `/api/v1/resources/drafts` | Create new draft (`CreateDraftInput`) | `201 Created` -> `ContributionDetail` |
| `PATCH` | `/api/v1/resources/{id}/draft` | Save draft or `changes_requested` fields (`UpdateDraftInput`) | `200 OK` -> `ContributionDetail` |
| `PATCH` | `/api/v1/resources/{id}/metadata` | Edit `title`, `description`, `tag_ids` without unpublishing | `200 OK` -> `ContributionDetail` |
| `POST` | `/api/v1/resources/{id}/revisions` | Create `"files"` or `"link"` revision (`CreateRevisionInput`) | `201 Created` -> `ResourceRevisionView` |
| `POST` | `/api/v1/resources/{id}/revisions/{revisionId}/upload-urls` | Request `<= 10m` presigned `PUT` URL for slot `1..5` | `201 Created` -> `UploadSessionResponse` |
| `PUT` | `<presigned.url>` (direct storage) | Stream file bytes to MinIO / Azure Blob quarantine | `200` / `201` (via `uploadFileToPresignedUrl`) |
| `POST` | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete` | Verify uploaded bytes in quarantine & mark completed | `200 OK` -> `ResourceFileView` |
| `DELETE` | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}` | Remove unsubmitted slot file & delete quarantine object | `204 No Content` |
| `POST` | `/api/v1/resources/{id}/submit` | Submit revision with stable `idempotency_key` (`SubmitInput`) | `202 Accepted` -> `SubmitResult` |
| `POST` | `/api/v1/catalogue/requests` | Submit draft-linked missing course/instructor/term/type request | `201 Created` -> `CatalogueRequest` |

### Component Logic & Workflows
- **Mode Resolution**:
  - Defaults `effectiveMode` when `mode` prop is omitted: `"metadata_only"` if `initialContribution?.status === "published"`, `"replace_revision"` if `initialContribution?.status === "archived"`, otherwise `"draft"`.
  - `"metadata_only"` (`UPL7`, `20261125001000`): displays only `title`, `description`, and `tags` (`<= 5`), calls `api.upload.editMetadata(resourceId, { title, description, tag_ids })`, and preserves `published` visibility and `current_revision_id`.
  - `"replace_revision"`: hides offering/metadata edits (metadata edits route separately), warns clearly that submitting a new file/link revision transitions `published` resources to `processing` and temporarily removes the public listing until checks and moderator re-approval complete (`docs/database/application-schema.md`).
- **Catalogue Loading, Draft Hydration & Offering Resolution (`CAT3`)**:
  - On mount (for `"draft"` / `"replace_revision"`), concurrently fetches `listCourses({ per_page: 100 })`, `listTerms()`, `listInstructors({ per_page: 100 })`, `listResourceTypes(false)`, `listTags(false)`, and `api.upload.getMyQuota()` (if `quota` prop is `null`).
  - When resuming `initialContribution` with an existing `offering_id`, resolves that offering via `api.catalogue.listOfferings({ per_page: 100 })` to pre-select `courseId`, `termId` (`""` if null), and `instructorId` (`""` if null).
  - Whenever `selectedCourseId` changes, fetches `api.catalogue.listOfferings({ course_id: selectedCourseId, per_page: 100 })`.
  - Term and Instructor selectors always include explicit `"Not sure"` (`""`) options (`CAT3`, `docs/database/academic-catalogue.md`).
  - `matchOfferingId` resolves `(courseId, termId || null, instructorId || null)` to an exact `CourseOffering.id`. When no exact offering exists for `(course, term, instructor)`, surfaces a clear hint offering `"Not sure"` fallback or `"Request missing term / instructor"` instead of silently picking a mismatched offering.
- **Metadata & Tag Validation (`UPL1`)**:
  - `title`: `maxLength={120}`, trimmed length `5..120` required before submission or `"metadata_only"` save (optional/partial when saving an incomplete `"draft"`).
  - `description`: optional trimmed text (`<= 2000` chars).
  - `tags`: multi-select chip picker capped at `5` tags (`tagIds.length <= 5`); disables unselected chips once 5 are selected.
- **File & Link Content Pipeline (`UPL2`, `UPL3`, `UPL4`, `CHK7`, `SEC5`)**:
  - `validateUploadFile(file)`: verifies `1 <= file.size <= MAX_FILE_SIZE_BYTES` (`26,214,400` bytes = 25 MiB) and lowercase extension in `ALLOWED_FILE_EXTENSIONS` (`[".pdf", ".docx", ".pptx", ".xlsx", ".jpg", ".jpeg", ".png", ".zip"]`).
  - `isValidHttpUrl(raw)`: validates `new URL(raw.trim())`, requiring `http:` or `https:`, non-empty hostname, no embedded whitespace, and length `<= 2048`.
  - Requires `confirmSharingRights === true` before creating a revision or submitting (`UPL4`).
  - **File Upload Sequence (`contentKind === "files"`)**:
    1. Ensures draft `resourceId` exists (`createDraft` if new; `updateDraft` if dirty in `"draft"`/`"changes_requested"`, or `editMetadata` for title/description/tags if resuming `"rejected"`/`"check_failed"`).
    2. Ensures an unsubmitted editable `"files"` revision exists (`resolveEditableRevision`, reusing an unsubmitted `"files"` revision or calling `createRevision(resourceId, { content_kind: "files", confirm_sharing_rights: true })`).
    3. Computes free slots from `[1, 2, 3, 4, 5]` excluding completed files on the active revision; blocks adding files if `existingCount + selectedCount > 5`.
    4. For each queued file (with `AbortController` cancellation support):
       - `"signing"`: `api.upload.createUploadSession(resourceId, revisionId, { slot, original_name: file.name, byte_size: file.size, content_type: file.type || undefined })`.
       - `"uploading"`: `uploadFileToPresignedUrl(session.upload, file, { onProgress, signal })` updating `SlotUploadProgress.percent`.
       - `"completing"`: `api.upload.completeFileUpload(resourceId, revisionId, session.file_id)`.
       - `"done"`: appends returned `ResourceFileView` to active revision state.
    5. Removing a file invokes `api.upload.removeDraftFile(resourceId, revisionId, fileId)` and frees the slot.
- **Missing Catalogue Option Requests (`CAT5`, `UPL6`, `20261125001100`)**:
  - Available in `"draft"` / `"changes_requested"` authoring (matching `app_private.request_contribution_option` state guard); opens `"Request missing course / instructor / term / resource type"` modal collecting `kind`, `proposed_name` (`2..200` chars), optional `proposed_code` (shown for `kind === "course"`), and optional `details` (`<= 1000` chars).
  - Auto-saves a draft via `api.upload.createDraft(...)` first if `resourceId` is unset so `catalogue_requests.resource_id` links to the draft.
  - Displays `contribution.catalogue_requests` status badges (`pending_moderator`, `pending_admin`, `approved`, `rejected`) and reviewer `review_reason` on declined requests.
  - Computes `hasOpenCatalogueRequest = catalogueRequests.some(r => r.status === "pending_moderator" || r.status === "pending_admin")`; disables Submit while `true` and displays `"Wait until your pending catalogue request is resolved and selected before submitting"`.
- **Idempotent Submission & Quota Awareness (`UPL5`, `UPL8`)**:
  - Generates `idempotencyKeyRef` (`crypto.randomUUID()`) once per pending submission and resets it only when revision/draft content changes, guaranteeing safe retries return the same `submission_id` (`app_private.submit_resource`).
  - Displays daily quota banner (`quota.used_today / quota.daily_limit`, `Asia/Karachi`), disabling new first-time submissions (`!initialContribution?.first_submitted_at`) when `quota.remaining_today <= 0`, while allowing draft saves and `"replace_revision"` submissions (`first_submitted_at != null`).
  - On submit: validates offering, resource type, title (`5..120`), sharing rights confirmation, and `1..5` completed files (or valid link URL); persists draft/link revision if needed; calls `api.upload.submit(resourceId, { idempotency_key, revision_id })`; invokes `onSubmitted(result)`.

## Data / DB Tables & Volumes Touched
None directly from browser; consumes HTTP endpoints backed by:
- `POST /api/v1/resources/drafts` & `PATCH /api/v1/resources/{id}/draft` (`public.resources`, `public.resource_tags`)
- `PATCH /api/v1/resources/{id}/metadata` (`app_private.edit_contribution`, `public.resources`, `public.resource_tags`, `public.resource_search_documents`)
- `POST /api/v1/resources/{id}/revisions` (`public.resource_revisions`)
- `POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls` & `.../complete` (`public.upload_sessions`, `public.resource_files`, quarantine object storage)
- `DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}` (`public.resource_files`, quarantine object storage cleanup)
- `POST /api/v1/resources/{id}/submit` (`app_private.submit_resource`, `public.resource_submissions`, `public.upload_daily_usage`, `public.file_check_jobs`, `public.event_outbox`)
- `POST /api/v1/catalogue/requests` (`app_private.request_contribution_option`, `public.catalogue_requests`).

## Error Handling / Failure Modes
- Maps `ApiError`:
  - `422 catalogue_request_pending` -> focuses the linked catalogue request status panel.
  - `422 validation_error` -> binds `err.details` keys (`title`, `offering_id`, `resource_type_id`, `link_url`, `tag_ids`) to inline field errors.
  - `422 upload_missing_object` / `422 upload_size_mismatch` -> marks the affected `SlotUploadProgress` as `"error"` with a retry action.
  - `429 quota_exceeded` -> displays daily upload limit banner (`15/day`, `Asia/Karachi`) while preserving the saved draft.
  - `409 conflict` on duplicate open catalogue request -> displays `"An open request of this kind already exists on this draft."`.
- Aborting an in-flight upload cancels the slot `AbortController` cleanly without corrupting already completed slots.

## Config / Env
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts` and CSP `connect-src` storage origin in `frontend/next.config.ts`).

## Test Notes
- Component tests (`src/components/upload/UploadForm.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `uploadFileToPresignedUrl`):
  - `validateUploadFile` rejects `.exe` files, `0`-byte files, and files `> 26_214_400` bytes; accepts `.pdf`, `.docx`, `.zip` under 25 MiB.
  - `matchOfferingId` resolves exact `(course, term, instructor)` and unknown `("", "")` `"Not sure"` offerings.
  - Link submission enforces `confirm_sharing_rights`, rejects `ftp://` URLs, creates draft + link revision, and calls `api.upload.submit` with a stable UUID `idempotency_key` across retries.
  - File upload pipeline executes `createUploadSession` -> `uploadFileToPresignedUrl` (progress events) -> `completeFileUpload` -> `submit`, and blocks adding a 6th file.
  - Linked `pending_moderator` catalogue request disables Submit while allowing draft save; `rejected` request renders `review_reason`.
  - `"metadata_only"` mode invokes `api.upload.editMetadata` and hides file/revision inputs; `"replace_revision"` remains submittable even when `quota.remaining_today === 0`.
