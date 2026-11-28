# `frontend/src/components/resource/UploadForm.tsx`

## Purpose
Multi-step upload wizard component used by `frontend/src/app/(app)/upload/page.tsx` (served at `/contribute`) to implement `UPL1`–`UPL8`, `CAT5`, `CHK1`–`CHK3`, `SEC3`. Guides the student through three steps: (1) metadata and catalogue details, (2) file upload or link input, and (3) confirmation and submission. Creates and manages a draft resource, handles up to 5 direct-to-object-storage file uploads via presigned PUT URLs, and submits the resource for moderation.

**Canonical path note**: `blueprint/CHECKLIST.md` section 8 lists `frontend/src/components/upload/UploadForm.tsx` as the checklist entry (under `upload/`), while REVIEW.md lists this file as `frontend/src/components/resource/UploadForm.tsx`. Both paths appear in the actual repo. This blueprint documents `frontend/src/components/resource/UploadForm.tsx`; `frontend/src/components/upload/UploadForm.tsx` is likely the canonical canonical path per CHECKLIST. They should be the same component; ensure only one file exists in the actual build.

## Imports
```ts
"use client"
import {
  useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent
} from "react"
import {
  AlertCircle, CheckCircle2, ChevronRight, ExternalLink, FileText, Loader2,
  Paperclip, Plus, Tag, Trash2, UploadCloud, X
} from "lucide-react"
import { api, ApiError, uploadFileToPresignedUrl } from "@/lib/api/client"
import type {
  Campus, ContributionDetail, Course, CourseOffering, CreateCatalogueRequestInput,
  CreateDraftInput, Instructor, PresignedPut, Programme, ResourceFileView,
  ResourceRevisionView, ResourceType, School, SubmitInput, Term, UpdateDraftInput,
} from "@/lib/api/types"
```

## Exports
```tsx
export type UploadStep = 1 | 2 | 3;

export type ContentKind = "files" | "link";

export interface UploadFormProps {
  /** Existing draft ID to resume; null starts a new draft after Step 1 completes. */
  draftId?: string | null;
  /** Called when the entire wizard completes and the resource is submitted. */
  onSubmitted?: (resourceId: string) => void;
  /** Called when the user explicitly discards/cancels the draft. */
  onCancel?: () => void;
}

export function UploadForm({
  draftId = null,
  onSubmitted,
  onCancel,
}: UploadFormProps): React.JSX.Element;
```

Internal sub-components and helpers (not exported):
```tsx
function Step1Details(...): React.JSX.Element;   // metadata fields
function Step2Content(...): React.JSX.Element;   // files or link
function Step3Confirm(...): React.JSX.Element;   // summary + sharing confirmation

function OfferingSelector(...): React.JSX.Element;
// Cascading: Campus → School → Programme → Course → Term → Instructor
// Loads catalogues via api.catalogue.listCampuses, listSchools, listProgrammes,
// listCourses, listTerms, listInstructors.

function FileDropzone(...): React.JSX.Element;
// Drag-and-drop zone; calls onFiles(files: File[]) when files are dropped or selected.

function TagInput(...): React.JSX.Element;
// Chip-style tag input; loads existing tags via api.catalogue.listTags();
// allows free-text entry up to 5 tags.
```

```ts
const ACCEPTED_FORMATS = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/jpeg", "image/png", "application/zip"] as const;
// Corresponds to UPL2: pdf, docx, pptx, xlsx, jpg, png, zip

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;  // 25 MB per file (UPL2)
const MAX_FILES = 5;                             // UPL2
const MAX_TITLE_LEN = 120;
const MIN_TITLE_LEN = 5;
const MAX_TAGS = 5;

function formatBytes(bytes: number): string;
function validateLinkUrl(raw: string): boolean;  // must match ^https?:// (UPL2 link requirement)
function generateIdempotencyKey(): string;        // crypto.randomUUID() with Math.random() fallback
```

## Connections to Other Files
- Used by `frontend/src/app/(app)/upload/page.tsx` (or `frontend/src/app/contribute/page.tsx`).
- Calls `frontend/src/lib/api/client.ts`:
  - `api.upload.createDraft(input)` → `POST /api/v1/resources` (`services/resource/internal/handler/upload.go`)
  - `api.upload.updateDraft(resourceId, input)` → `PUT /api/v1/resources/{id}/draft` (save Step 1 metadata)
  - `api.upload.createRevision(resourceId, input)` → `POST /api/v1/resources/{id}/revisions`
  - `api.upload.createUploadSession(resourceId, revisionId, input)` → `POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls` (gets `PresignedPut` per file) (`UPL4`, 10-min expiry)
  - `uploadFileToPresignedUrl(presigned, file, { onProgress, signal })` → direct PUT to MinIO/Azure Blob quarantine bucket (`UPL4`, `SEC3`)
  - `api.upload.completeFileUpload(resourceId, revisionId, fileId)` → `POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete`
  - `api.upload.removeDraftFile(resourceId, revisionId, fileId)` → `DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}`
  - `api.upload.submit(resourceId, input)` → `POST /api/v1/resources/{id}/submit` (`app_private.submit_resource`, `UPL3`, `UPL8`)
  - `api.catalogue.createRequest(input)` → `POST /api/v1/catalogue/requests` (missing course/instructor/term request, `CAT5`, `20261125001100`)
- Reads catalogue data from `api.catalogue.listCampuses`, `.listSchools`, `.listProgrammes`, `.listCourses`, `.listTerms`, `.listInstructors`, `.listResourceTypes`, `.listTags`.
- After `submit`, calls `onSubmitted(resourceId)` so the parent page (upload/contribute) navigates to the resource page.

## Endpoints / Logic Owned

### Step 1 — Metadata (`UPL1`)
Fields:
| Field | Validation |
|---|---|
| `title` | 5–120 chars, trimmed (`UPL1`) |
| `offering_id` (from `OfferingSelector`) | required UUID from `course_offerings`, or null for drafts only |
| `resource_type_id` | required UUID from `resource_types` where `is_active = true` |
| `description` | optional free text |
| `tags` | 0–5 tag UUIDs (`TagInput`); new tag text submitted via `api.catalogue.createRequest` as `kind: "resource_type"` or matched to existing |

On completing Step 1:
1. If `draftId` is null: `api.upload.createDraft({ offering_id, resource_type_id, title, description })` → stores `draftId` in component state.
2. If `draftId` exists: `api.upload.updateDraft(draftId, { title, description, offering_id, resource_type_id, tag_ids })`.
3. Advance to Step 2.

**Missing catalogue options**: `OfferingSelector` includes a `"Request missing course / instructor / term"` link that opens a modal; on submission calls `api.catalogue.createRequest({ kind, proposed_name, proposed_code, details, programme_id, resource_id: draftId })` and shows a pending confirmation (`UPL6`, `CAT5`, `20261125001100`).

### Step 2 — Content (`UPL2`, `UPL4`, `CHK1`–`CHK3`)
Toggle between `"Upload files"` and `"Add a link"` (`content_kind: "files" | "link"`).

**File upload flow**:
1. `api.upload.createRevision(draftId, { content_kind: "files" })` → `revisionId`.
2. For each file (up to 5, each ≤ 25 MB, accepted MIME type):
   a. Validate client-side: MIME type against `ACCEPTED_FORMATS`, size ≤ `MAX_FILE_SIZE_BYTES`.
   b. `api.upload.createUploadSession(draftId, revisionId, { slot, original_name, byte_size, content_type })` → `PresignedPut { url, method: "PUT", headers, file_id }` (URL valid 10 min; `UPL4`).
   c. `uploadFileToPresignedUrl(presigned, file, { onProgress: (loaded, total) => setProgress(slot, loaded/total), signal: abortController.signal })` → direct PUT to quarantine storage without sending NustVerse JWT (`SEC3`).
   d. `api.upload.completeFileUpload(draftId, revisionId, file_id)` → marks `upload_completed_at` in `resource_files`.
3. Per-file progress bars shown; individual file retry on upload error.
4. Files can be removed before submission: `api.upload.removeDraftFile(draftId, revisionId, fileId)` then remove from local state.

**Link input flow**:
1. `api.upload.createRevision(draftId, { content_kind: "link" })` → `revisionId`.
2. Single HTTPS URL input; `validateLinkUrl` enforces `^https?://[^/\s]+` (`UPL2`).
3. `api.upload.updateDraft(draftId, { link_url })` saves the link.

Presigned URL expiry warning: if 8+ minutes elapse since `createUploadSession`, display `"Upload session may have expired — please retry"`.

### Step 3 — Confirm & Submit (`UPL7`, `UPL8`)
- Summary of all metadata (title, offering, type, tags, files/link).
- `"I confirm I have the right to share this material"` checkbox — required; maps to `sharing_rights_confirmed_at` written server-side by `api.upload.submit`.
- Idempotency key (`request_key`) generated once at the start of Step 3 via `generateIdempotencyKey()` and held in component state; re-sent on retry so `app_private.submit_resource` deduplicates concurrent or retry submissions (`UPL8`).
- On submit: `api.upload.submit(draftId, { revision_id: revisionId, idempotency_key: requestKey })`.
- On success: resource status transitions to `"processing"` → `onSubmitted(draftId)`.

### Draft Persistence
- `draftId` and `revisionId` are stored in component state.
- If the user navigates away mid-upload, the draft persists in `public.resources` with `status = "draft"` and can be resumed by passing `draftId` as a prop.

## DB Tables / Columns Touched
None directly from the browser. API calls touch (server-side):
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `created_at`, `updated_at`)
- `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`)
- `public.resource_tags` (`resource_id`, `tag_id`)
- `public.tags` (`id`, `name`, `is_active`)
- `public.upload_sessions` (`id`, `resource_id`, `revision_id`, `file_slot`, `presigned_expires_at`)
- `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`) — quota enforced by `app_private.submit_resource`
- `public.resource_submissions` (`id`, `resource_id`, `revision_id`, `submitted_by`, `idempotency_key`) — idempotency
- `public.file_check_jobs` (`revision_id`) — enqueued on submit
- `public.catalogue_requests` (`id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `resource_id`, `status`)

## Error Handling
- Client-side file validation (wrong MIME type, size > 25 MB) → inline per-file error; no presigned URL call.
- `api.upload.createUploadSession` returning `422 quota_exceeded` (> 15 uploads/day) → banner `"Daily upload limit reached (15). Try again tomorrow."` (`UPL3`).
- `uploadFileToPresignedUrl` returning non-2xx (e.g. `403` expired presigned URL, `413` size mismatch from storage) → per-file retry button with error message.
- `api.upload.submit` returning `422` with `details` → maps field-level errors inline.
- `api.upload.submit` returning `409 conflict` (duplicate idempotency key from a concurrent tab) → refreshes to the existing submission.
- `ApiError` `429 rate_limited` → banner with `retryAfterSeconds`.
- `ApiError` `401 unauthorized` → clears draft state and redirects to `/login?next=/contribute`.
- Abort signal cancels in-flight uploads gracefully when the component unmounts or the user navigates away.

## Config / Env Vars
- None directly. Relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`.

## Test Notes
Component tests (`src/components/resource/UploadForm.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `uploadFileToPresignedUrl`):
- Step 1: Title shorter than 5 chars or longer than 120 → inline error without calling `api.upload.createDraft`.
- Step 1: Missing `offering_id` or `resource_type_id` → inline error.
- Step 2 (files): File > 25 MB → per-file error without calling `createUploadSession`. Accepted file triggers presigned URL fetch, XHR PUT, then `completeFileUpload`.
- Step 2 (files): Non-accepted MIME type → per-file error.
- Step 2 (link): Non-HTTPS URL → inline error without calling API.
- Step 3: Unchecked sharing confirmation → submit button disabled.
- Step 3: `submit` returns `409 conflict` → resolves to same resource without duplicate draft.
- Quota `422` on submit → "Daily upload limit reached" banner.
- Expired presigned URL (`403` from storage) → per-file retry button appears.
