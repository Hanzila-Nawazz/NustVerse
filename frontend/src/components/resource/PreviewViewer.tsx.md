# `frontend/src/components/resource/PreviewViewer.tsx`

## Purpose
Secure clean-bucket file previewer, external link safety card, and signed-download controller for NustVerse (`RES1`, `RES2`, `RES3`, `CHK7`, `SEC5`, `SEC6`, `PER2`). Requests short-lived (`<= 5 min`) presigned clean-bucket URLs on demand from `POST /api/v1/resources/{id}/files/{fileId}/download-url`, renders native browser PDF (`<iframe>`) and image (`<img>`) previews without heavy client-side PDF workers (`package.json`), falls back to download-only cards for office/archive formats (`docx`, `pptx`, `xlsx`, `zip`), guards external links against unsafe URI schemes, prevents stale async preview races across rapid file switching, and tracks signed URL expiration cleanly.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useMemo, useRef, useState } from "react"`
- `import { AlertCircle, Download, ExternalLink, Eye, FileText, Image as ImageIcon, Loader2, Lock, RefreshCw } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { ContentKind, DownloadURLResponse, FileFormat, ResourceFileView } from "@/lib/api/types"`

## Exports
```tsx
export interface PreviewViewerProps {
  resourceId: string;
  contentKind: ContentKind;
  files: ResourceFileView[];
  linkUrl?: string;
  allowActions?: boolean;
  onDownloadIssued?: (res: DownloadURLResponse) => void;
}

export function isInlinePreviewable(format?: FileFormat): boolean;
export function isSafeHttpUrl(raw?: string): boolean;
export function formatFileBytes(bytes: number): string;

export function PreviewViewer({
  resourceId,
  contentKind,
  files,
  linkUrl,
  allowActions = true,
  onDownloadIssued,
}: PreviewViewerProps): React.JSX.Element;
```

Internal types & constants:
```ts
interface ActivePreviewState {
  fileId: string;
  url: string;
  expiresAt: string;
  format: FileFormat;
}

const EXPIRY_CHECK_INTERVAL_MS = 15_000;
const EXPIRY_SKEW_BUFFER_MS = 5_000;
```

## Connections to Other Files
- **API client & types**:
  - Uses `api.resources.createDownloadUrl` and `ApiError` from `frontend/src/lib/api/client.ts`.
  - Uses `ContentKind`, `DownloadURLResponse`, `FileFormat`, and `ResourceFileView` from `frontend/src/lib/api/types.ts`.
- **Parent page**:
  - Embedded by `frontend/src/app/resources/[id]/page.tsx` (`RES1`–`RES3`), which passes `allowActions={detail.status === "published" || detail.is_owner}` and optionally updates the displayed `download_count` via `onDownloadIssued`.
- **Next.js security & image policy**:
  - Relies on `frontend/next.config.ts` (`images.unoptimized: true` and CSP `frame-src` / `img-src` permitting `<storageOrigin>` and `*.blob.core.windows.net`).
- **Backend contract parity**:
  - Matches `services/resource/internal/handler/resource.go` (`CreateDownloadURL` -> `POST /api/v1/resources/{id}/files/{fileId}/download-url`, returning `201 Created`).
  - Matches `services/resource/internal/service/resource_service.go` (`CreateDownloadURL` -> `isInlinePreviewableFormat` allowing only `"pdf"`, `"jpg"`, `"png"` and signing `storage.BucketClean` with `TTL <= 5m`).
  - Matches `services/pkg/storage/minio.go` and `services/pkg/storage/azureblob.go` (`PresignDownload`).

## Endpoints / Logic Owned
- **API Endpoint Consumed**:
  | Method | Path | Request Body | Success Status & Response Shape |
  |---|---|---|---|
  | `POST` | `/api/v1/resources/{id}/files/{fileId}/download-url` | `{ "disposition": "inline" \| "attachment" }` | `201 Created` -> `DownloadURLResponse` (`{ download_id, file_id, url, expires_at, disposition }`) |
- **Pure Helpers**:
  - `isInlinePreviewable(format)`: returns `true` ONLY for `"pdf"`, `"jpg"`, and `"png"` (`RES3`, matching `isInlinePreviewableFormat` in `services/resource/internal/service/resource_service.go`). Returns `false` for `"docx"`, `"pptx"`, `"xlsx"`, `"zip"`, or `undefined`.
  - `isSafeHttpUrl(raw)`: parses `new URL(raw.trim())` inside `try/catch` and returns `true` ONLY when `(parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname)`, blocking `javascript:`, `data:`, `vbscript:`, or protocol-relative XSS payloads (`SEC6`, matching `resource_revisions` `link_url` check constraint).
  - `formatFileBytes(bytes)`: formats `<= 0` -> `"0 B"`, `< 1024` -> `` `${bytes} B` ``, `< 1024 * 1024` -> `` `${(bytes / 1024).toFixed(1)} KB` ``, else `` `${(bytes / (1024 * 1024)).toFixed(2)} MB` ``.
- **External Link Mode (`contentKind === "link"`)**:
  - Validates `isSafeHttpUrl(linkUrl)`.
  - If valid and `allowActions` is true: displays parsed hostname badge (`new URL(linkUrl).hostname`) and `<a href={linkUrl} target="_blank" rel="noopener noreferrer nofollow">Open External Resource</a>`.
  - If missing, invalid scheme, or `!allowActions`: renders a safe unavailable/blocked warning card without emitting an `href` attribute.
- **Clean File Filtering & Tab Selection (`contentKind === "files"`, `CHK7`, `SEC5`)**:
  - Filters `files` to clean/passed entries (`file.storage_state === "clean" && file.check_status === "passed"`), sorted by `file.slot` ascending (`1..5`).
  - Never exposes or requests URLs for `quarantine` or `deleted` files (`CHK7`, `SEC5`), and `ResourceFileView` contains no `storage_provider`, `storage_container`, or `object_key` fields.
  - If no clean files exist (e.g., pending check or deleted), renders an informative unavailable state.
  - Defaults `selectedFileId` to the first inline-previewable clean file, falling back to the first clean file.
- **On-Demand Signed Preview & Race-Safe Switching (`RES2`, `RES3`, `PER2`)**:
  - Maintains an `AbortController` ref (`previewAbortRef`) so switching files or refreshing aborts any previous in-flight `createDownloadUrl` request and prevents an older response from overwriting the newly selected file's preview.
  - Switching `selectedFileId` clears `activePreview`, `previewError`, and `isExpired` immediately before issuing a new request.
  - When `allowActions === false`, displays a locked notice (`"Preview and download are available once this resource is published."`) without invoking `createDownloadUrl`.
  - When `allowActions === true` and `isInlinePreviewable(selectedFile.detected_format)` is `true`:
    - Requests `api.resources.createDownloadUrl(resourceId, selectedFile.id, { disposition: "inline" }, { signal })`.
    - Stores `ActivePreviewState` (`{ fileId, url, expiresAt, format }`) in React component state ONLY (never `localStorage`/`sessionStorage`, `SEC5`).
  - Rendering by format:
    - `"pdf"`: renders `<iframe src={activePreview.url} title={selectedFile.original_name} className="h-[640px] w-full rounded border" referrerPolicy="no-referrer" />` (native browser PDF viewer, avoiding PDF.js bundle overhead per `PER2`).
    - `"jpg"` / `"png"`: renders standard `<img src={activePreview.url} alt={selectedFile.original_name} referrerPolicy="no-referrer" className="mx-auto max-h-[640px] w-auto object-contain" />` (not Next `<Image>`, so signed URLs are never routed through `/_next/image`).
    - `"docx"` / `"pptx"` / `"xlsx"` / `"zip"`: renders a file summary card (`original_name`, `detected_format`, `formatFileBytes(byte_size)`) explaining inline preview is unavailable for this format and highlighting the Download button.
- **Download Trigger (`RES2`)**:
  - `handleDownload(file)`: guarded by `downloadingFileId` lock; calls `api.resources.createDownloadUrl(resourceId, file.id, { disposition: "attachment" })`, notifies `onDownloadIssued?.(res)`, and triggers download via a transient `<a href={res.url} download={file.original_name} target="_blank" rel="noopener noreferrer">` click (cleaned up immediately).
- **Signed URL Expiry Guard (`RES2`)**:
  - While `activePreview` is set, an interval (`15s`) compares `Date.parse(activePreview.expiresAt) - EXPIRY_SKEW_BUFFER_MS <= Date.now()` (cleaned up on unmount or `activePreview` change).
  - When expired, hides the stale `<iframe>`/`<img>` and shows `"Preview link expired — click Refresh to generate a new 5-minute link"` with a one-click `Refresh Preview` button calling `loadPreview(selectedFile)`.

## DB Tables & Columns Touched
None directly from the browser; `POST /api/v1/resources/{id}/files/{fileId}/download-url` reads/writes:
- `public.resources` (`id`, `status`, `current_revision_id`)
- `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `check_status`)
- `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at` — enforced by `app_private.require_downloadable_file()` trigger in `20261125000500` requiring `r.status = 'published'`, `f.storage_state = 'clean'`, and `f.check_status = 'passed'`).

## Error Handling
- Ignores `AbortError` when rapid tab switching cancels an earlier `createDownloadUrl` request.
- `ApiError` `404 not_found` -> renders `"This file is no longer available for preview or download."` (e.g., hidden, deleted, or unpassed file).
- `ApiError` `429 rate_limited` -> renders `"Download limit reached. Try again in ${err.retryAfterSeconds ?? 60}s."` (matching backend `ActorOrIPPolicy("download_sign", 60, time.Minute)`).
- `ApiError` `403` -> renders concise authorization guidance (`email_not_verified`, `account_suspended`, `profile_incomplete`).
- `<img>` `onError` sets `isExpired = true` and exposes the `Refresh Preview` action so users recover smoothly if a 5-minute signed URL expires mid-session.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts` and `frontend/next.config.ts` CSP `frame-src` / `img-src` permitting `NEXT_PUBLIC_STORAGE_ORIGIN` / `*.blob.core.windows.net`).

## Test Notes
- Component tests (`src/components/resource/PreviewViewer.test.tsx` via Vitest + `@testing-library/react` with mocked `api.resources.createDownloadUrl`):
  - `isInlinePreviewable` returns `true` for `"pdf"`, `"jpg"`, `"png"` and `false` for `"docx"`, `"pptx"`, `"xlsx"`, `"zip"`, and `undefined`.
  - `isSafeHttpUrl` accepts `"https://nust.edu.pk/notes"` and `"http://example.com"` and rejects `"javascript:alert(1)"`, `"data:text/html,hi"`, and `"http://"`.
  - Selecting a clean PDF file requests `disposition: "inline"` and renders an `<iframe>` with the returned signed URL.
  - Rapidly switching from PDF File 1 to PNG File 2 aborts File 1's request and renders File 2's `<img>` without stale URL overwrite.
  - Selecting a `.docx` file does NOT request `"inline"` preview and renders the download-only card; clicking Download requests `disposition: "attachment"` and invokes `onDownloadIssued`.
  - Quarantined/non-clean files (`storage_state: "quarantine"` or `check_status: "pending"`) are filtered out and never trigger `createDownloadUrl`.
  - Link resources with `javascript:` URLs render a warning without a clickable `<a>` `href`; `allowActions={false}` blocks all `createDownloadUrl` calls.
  - Advancing fake timers past `expires_at` hides the `<iframe>` and displays the `Refresh Preview` prompt.
