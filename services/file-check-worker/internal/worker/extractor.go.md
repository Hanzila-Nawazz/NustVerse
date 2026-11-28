# `services/file-check-worker/internal/worker/extractor.go`

## Purpose
Extracts plain UTF-8 text from the first 50 pages/slides of clean `pdf`, `docx`, and `pptx` uploads without OCR (`CHK5`, `SRCH3`, `20261125000300`, `20261125000700`). Produces sanitized `(extracted_text, extracted_pages)` values persisted on `public.resource_files` so PostgreSQL triggers populate `public.resource_search_documents` at weight `'D'` upon publication, while safely returning empty text and `0` pages for `xlsx`, `jpg`, `png`, and `zip` files.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory & interface (`services/worker-file-check/internal/extractor/text.go`)**: Per `blueprint/CHECKLIST.md`, `services/worker-file-check/cmd/worker/main.go.md`, `services/worker-file-check/internal/consumer/job_runner.go.md`, and `services/worker-file-check/internal/extractor/text.go.md`, the canonical package path is `services/worker-file-check/internal/extractor/text.go` (`package extractor`, `Extractor` interface + `TextExtractor`). `services/file-check-worker/internal/worker/extractor.go` is the earlier thin-draft path (`package worker`); both must implement the exact pure-Go parsing rules, bounds, and PostgreSQL constraints below until worker directories are consolidated.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Replaces `pdfcpu` & commercial `unioffice` with pure-Go `ledongthuc/pdf` + Go stdlib `archive/zip` / `encoding/xml` (`services/file-check-worker/go.mod.md`, `infra/docker/service.Dockerfile.md`)**: Removes `pdfcpu` and `unidoc/unioffice` (eliminating commercial licensing conflicts, CGO, and LibreOffice/Debian image bloat) in favor of `github.com/ledongthuc/pdf` for PDFs and stdlib XML token streaming (`word/document.xml`, `ppt/slides/slide*.xml`) for DOCX/PPTX so the worker compiles as a static `CGO_ENABLED=0` binary on `alpine:3.21`.
  2. **Returns `(string, int, error)` with `extracted_pages` (`CHK5`, `20261125000300`)**: Replaces `ExtractText(ctx, path, mimeType, maxPages) (string, error)` with canonical `TextExtractor.Extract(r io.ReadSeeker, format string, maxPages int) (string, int, error)` (plus compatibility wrapper `ExtractText`), supplying `extracted_pages` (`0..50`, strictly `0` for `xlsx`, `jpg`, `png`, `zip`) to satisfy `public.resource_files` `CHECK (extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx'))`.
  3. **Fixes target table (`public.resource_files`, NOT `resource_search_documents`, `20261125000700`)**: The earlier stub claimed extracted text is written to `resource_search_documents`. In PostgreSQL (`20261125000700_create_search.sql`), the worker writes `extracted_text` and `extracted_pages` into **`public.resource_files`** via `MarkRevisionPassed`, and triggers (`resource_files_search`, `resources_search` -> `app_private.refresh_resource_search`) index `left(f.extracted_text, 20000)` into `public.resource_search_documents` **only when `resources.status = 'published'`**.
  4. **Adds PostgreSQL UTF-8 / NUL-byte sanitization & XML zip-bomb bounds**: Strips `\x00` NUL bytes (preventing SQLSTATE `22021`), normalizes invalid UTF-8 (`strings.ToValidUTF8`), truncates on a rune boundary (`DefaultMaxOutputBytes = 100000`), bounds XML entry decompression (`MaxXMLPartBytes = 10 MiB`), and recovers third-party PDF parser panics cleanly.
  5. **Clarifies execution deadline (`FILE_CHECK_JOB_LEASE=3m`, `CHK5`)**: Replaces the hardcoded `110s` note with `ctx` cancellation bounded by the worker's `3m` job lease (`cmd/main.go.md`), keeping normal 25 MiB checks within `<= 2 min` (`CHK5`).

## Imports
- `archive/zip`
- `bytes`
- `context`
- `encoding/xml`
- `errors`
- `fmt`
- `io`
- `os`
- `regexp`
- `sort`
- `strconv`
- `strings`
- `github.com/ledongthuc/pdf`

## Exports
```go
package worker // canonical: package extractor in services/worker-file-check/internal/extractor/text.go

const (
	DefaultMaxPages       = 50
	DefaultMaxOutputBytes = 100000   // ~100 KB cap; search indexes left(extracted_text, 20000)
	MaxXMLPartBytes       = 10 << 20 // 10 MiB per XML entry to bound OOXML expansion
)

type Extractor interface {
	Extract(r io.ReadSeeker, format string, maxPages int) (string, int, error)
}

type TextExtractor struct {
	maxPages        int
	maxOutputBytes  int
	maxXMLPartBytes int64
}

var ErrUnsupportedExtractFormat = errors.New("format does not support text extraction")

func NewTextExtractor() *TextExtractor
func (e *TextExtractor) Extract(r io.ReadSeeker, format string, maxPages int) (string, int, error)

// Compatibility helper for path/MIME callers during worker consolidation (honors ctx cancellation).
func ExtractText(ctx context.Context, path string, formatOrMIME string, maxPages int) (string, int, error)
```

Internal helpers:
```go
func normalizeExtractFormat(formatOrMIME string) string
func (e *TextExtractor) extractPDF(ra io.ReaderAt, size int64, maxPages int) (string, int, error)
func (e *TextExtractor) extractDOCX(ra io.ReaderAt, size int64, maxPages int) (string, int, error)
func (e *TextExtractor) extractPPTX(ra io.ReaderAt, size int64, maxPages int) (string, int, error)
func extractXMLText(r io.Reader, textLocalName string, breakElements map[string]bool, pageBreakFunc func(xml.StartElement) bool, maxPages int, maxBytes int) (string, int, error)
func readerAtAndSize(r io.ReadSeeker) (io.ReaderAt, int64, error)
func sanitizeExtractedText(raw string, maxBytes int) string
```

## Connections to Other Files
- Mirrors canonical `services/worker-file-check/internal/extractor/text.go`.
- Constructed in `services/file-check-worker/cmd/main.go` (canonical: `services/worker-file-check/cmd/worker/main.go`).
- Invoked by `services/worker-file-check/internal/consumer/job_runner.go` (`JobRunner.checkSingleFile`) and legacy `services/file-check-worker/internal/worker/consumer.go` strictly **after** `SignatureInspector.Inspect` (`checker.go`) and `ClamAVClient.ScanReader` (`clamav.go`) confirm a valid, malware-free file (`CHK1`, `CHK2`, `CHK5`).
- Output `(extractedText, extractedPages)` is persisted by `services/file-check-worker/internal/repository/job.go` / `services/worker-file-check/internal/repository/check_repo.go` (`MarkRevisionPassed`) into `public.resource_files`.
- Depends on `github.com/ledongthuc/pdf` declared in `services/file-check-worker/go.mod`.

## Endpoints / Logic Owned
*(Pure worker library module — owns no HTTP or NATS endpoints.)*
- **Format Normalization & Bounds (`Extract`, `ExtractText`)**:
  - `normalizeExtractFormat`: accepts canonical formats (`"pdf"`, `"docx"`, `"pptx"`, `"xlsx"`, `"jpg"`, `"png"`, `"zip"`) as well as MIME types (`"application/pdf"`, `"application/vnd.openxmlformats-officedocument.wordprocessingml.document"`, `"application/vnd.openxmlformats-officedocument.presentationml.presentation"`, etc.).
  - Non-text formats (`"xlsx"`, `"jpg"`, `"png"`, `"zip"`, or empty/unrecognized): immediately return `"", 0, nil` (satisfying `public.resource_files` `CHECK (extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx'))`).
  - Clamps `maxPages`: defaults to `DefaultMaxPages` (`50`) if `<= 0`, caps at `50` if `> 50` (`CHK5`, matching `CHECK (extracted_pages BETWEEN 0 AND 50)`).
  - Rewinds `r.Seek(0, io.SeekStart)` and obtains `(io.ReaderAt, size)` (zero-copy when `r` implements `io.ReaderAt` such as `*os.File`; bounded `<= 25 MiB` read fallback otherwise).
  - `ExtractText(ctx, path, formatOrMIME, maxPages)`: checks `ctx.Err()` upfront, opens `path`, calls `NewTextExtractor().Extract(f, formatOrMIME, maxPages)`, closes `f`, and re-checks `ctx.Err()`.
- **PDF Extraction (`extractPDF`, no OCR, `CHK5`)**:
  - Opens via `pdf.NewReader(ra, size)` inside a `defer recover()` guard so malformed PDF structures never panic the worker goroutine.
  - Iterates `page := 1; page <= min(reader.NumPage(), maxPages); page++`, extracts plain text via `p.GetPlainText(nil)`, and stops early once accumulated bytes reach `e.maxOutputBytes`.
  - Performs zero OCR (`CHK5`): image-only/scanned PDFs return `"", pagesVisited, nil` (or `0` when `NumPage() == 0`) with no error.
- **DOCX Extraction (`extractDOCX`)**:
  - Opens OOXML container via `zip.NewReader(ra, size)` and reads `word/document.xml` wrapped in `io.LimitReader(rc, e.maxXMLPartBytes)`.
  - Streams tokens via `encoding/xml.NewDecoder`: captures `<w:t>` character data, inserts spaces/newlines on `<w:tab>`, `<w:br>`, `</w:p>`, and `</w:tr>`, counts explicit page breaks (`<w:br w:type="page"/>`, `<w:lastRenderedPageBreak/>`), stops at `maxPages`, and returns `(text, clampedPages, nil)`.
- **PPTX Extraction (`extractPPTX`)**:
  - Opens OOXML container via `zip.NewReader(ra, size)`, selects entries matching `^ppt/slides/slide([0-9]+)\.xml$`, and sorts numerically by slide number (`1, 2, ..., 10`, avoiding lexicographic `"slide10"` before `"slide2"`).
  - Streams up to `min(len(slides), maxPages)` slides (1 slide = 1 page per `CHK5`), extracting `<a:t>` runs bounded by `io.LimitReader(rc, e.maxXMLPartBytes)`.
- **Sanitization (`sanitizeExtractedText`)**:
  - Removes `\x00` bytes (`strings.ReplaceAll(raw, "\x00", "")`), coerces malformed UTF-8 via `strings.ToValidUTF8(..., "")`, collapses excessive whitespace/newlines, and truncates cleanly at a UTF-8 rune boundary `<= maxBytes` (`100000`).

## DB Tables & Columns Touched
- None directly; constrains `(extracted_text, extracted_pages)` written by `CheckRepo.MarkRevisionPassed` to satisfy `public.resource_files` (`20261125000300_create_resource_uploads.sql`):
  - `extracted_text text` (indexed as `left(f.extracted_text, 20000)` at weight `'D'` by `app_private.refresh_resource_search` in `20261125000700_create_search.sql` once `resources.status = 'published'`)
  - `extracted_pages smallint NOT NULL DEFAULT 0 CHECK (extracted_pages BETWEEN 0 AND 50)`
  - `CHECK (extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx'))`

## Error Handling
- Unsupported/non-text formats (`xlsx`, `jpg`, `png`, `zip`) return `"", 0, nil` — never treated as check failures.
- Corrupt PDF/DOCX/PPTX streams, missing `word/document.xml`, or recovered third-party PDF panics return wrapped errors (`fmt.Errorf("extract %s: %w", format, err)`). Per `job_runner.go.md`, callers treat extraction errors on already signature-validated and ClamAV-clean files as non-fatal (logging a warning and persisting `"", 0` rather than failing a valid student upload).
- `ExtractText` returns `ctx.Err()` if cancelled before/after extraction.

## Config / Env Vars
- None read directly; receives `maxPages` from `WorkerConfig.MaxExtractPages` (`MAX_EXTRACT_PAGES`, default `50`, clamped `1..50`) configured in `services/file-check-worker/internal/config/config.go` (`services/worker-file-check/cmd/worker/main.go`).

## Test Notes
- Unit tests (`extractor_test.go`):
  - `xlsx`, `jpg`, `png`, and `zip` formats return `"", 0, nil` (even when `maxPages == 50`).
  - Multi-page PDF (`60` pages) stops at page `50` and returns `pages == 50`.
  - Scanned/empty PDF returns `""` without attempting OCR or returning an error.
  - Malformed PDF bytes triggering internal parser errors/panics return a normal Go `error` without crashing the test process.
  - Synthetic DOCX with `<w:t>`, `<w:p>`, and `<w:br w:type="page"/>` separates paragraphs and stops at `maxPages`; synthetic PPTX with `slide1.xml..slide55.xml` extracts slides `1..50` in numeric order.
  - `sanitizeExtractedText` strips `\x00` NUL bytes and invalid UTF-8 sequences and truncates on valid UTF-8 rune boundaries `<= DefaultMaxOutputBytes`.
