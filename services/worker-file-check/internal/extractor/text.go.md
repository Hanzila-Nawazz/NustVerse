# `services/worker-file-check/internal/extractor/text.go`

## Purpose
Extracts plain UTF-8 text from the first 50 pages of clean `pdf`, `docx`, and `pptx` uploads without OCR (`CHK5`, `SRCH3`, `supabase/migrations/20261125000300_create_resource_uploads.sql`, `20261125000700_create_search.sql`). Populates `public.resource_files.extracted_text` and `extracted_pages` so PostgreSQL triggers (`resource_files_search`) index document body text at weight `'D'` while cleanly returning empty results (`"", 0, nil`) for `xlsx`, `jpg`, `png`, and `zip` files.

**Architectural & Contradiction Reconciliation**:
- **Canonical path (`services/worker-file-check/internal/extractor/text.go`, `package extractor`)**: Supersedes the earlier thin-draft path `services/file-check-worker/internal/worker/extractor.go` (`blueprint/CHECKLIST.md`, `services/worker-file-check/internal/consumer/job_runner.go.md`).
- **Pure-Go, zero-CGO execution**: Uses `github.com/ledongthuc/pdf` and stdlib `archive/zip` + `encoding/xml` with zero native OS binaries (matching `CGO_ENABLED=0` in `infra/docker/service.Dockerfile` and `readOnlyRootFilesystem: true` in `infra/k8s/keda-and-hpa.yml`).
- **Clear distinction between non-text formats (`"", 0, nil`) and unknown formats (`ErrUnsupportedExtractFormat`)**: Known non-document formats (`xlsx`, `jpg`, `png`, `zip`) return `"", 0, nil` (satisfying `CHECK (extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx'))`), while unrecognized format strings return `ErrUnsupportedExtractFormat`.

## Imports
- `archive/zip`
- `bytes`
- `encoding/xml`
- `errors`
- `fmt`
- `io`
- `regexp`
- `sort`
- `strconv`
- `strings`
- `unicode/utf8`
- `github.com/ledongthuc/pdf`

## Exports
```go
package extractor

const (
	DefaultMaxPages       = 50
	DefaultMaxOutputBytes = 100000   // ~100 KB cap; PostgreSQL FTS indexes left(extracted_text, 20000)
	MaxXMLPartBytes       = 10 << 20 // 10 MiB per XML entry to prevent zip-bomb expansion
	MaxInputBytes         = 26214400 // 25 MiB cap matching resource_files.byte_size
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
```

Internal helpers:
```go
var pptxSlidePattern = regexp.MustCompile(`^ppt/slides/slide([0-9]+)\.xml$`)

func (e *TextExtractor) extractPDF(ra io.ReaderAt, size int64, maxPages int) (string, int, error)
func (e *TextExtractor) extractDOCX(ra io.ReaderAt, size int64, maxPages int) (string, int, error)
func (e *TextExtractor) extractPPTX(ra io.ReaderAt, size int64, maxPages int) (string, int, error)
func extractXMLText(r io.Reader, textLocalName string, breakElements map[string]bool, pageBreakFunc func(xml.StartElement) bool, maxPages int, maxBytes int) (string, int, error)
func readerAtAndSize(r io.ReadSeeker) (io.ReaderAt, int64, error)
func sanitizeExtractedText(raw string, maxBytes int) string
```

## Connections to Other Files
- Constructed in `services/worker-file-check/cmd/worker/main.go`.
- Called by `services/worker-file-check/internal/consumer/job_runner.go` (`r.extractor.Extract(tmpFile, string(inspectRes.Format), r.cfg.MaxExtractPages)`) only **after** `SignatureInspector.Inspect` (`scanner/signature.go`) and `ClamAVClient.ScanReader` (`scanner/clamav.go`) confirm the file is valid and clean (`CHK1`, `CHK2`, `CHK5`).
- `github.com/ledongthuc/pdf` lives exclusively in `services/worker-file-check/go.mod` (explicitly kept out of `services/pkg/go.mod` per `services/pkg/go.mod.md`).
- Returned `(extractedText, extractedPages)` is persisted by `services/worker-file-check/internal/repository/check_repo.go` (`MarkRevisionPassed`), triggering `app_private.refresh_affected_search()` (`20261125000700_create_search.sql`) upon publication.

## Endpoints / Logic Owned
*(Internal worker package — exposes no HTTP routes directly.)*
- **Format Dispatch & Bounds (`Extract`)**:
  - Normalizes `format = strings.ToLower(strings.TrimSpace(format))`.
  - If `format` is `"xlsx"`, `"jpg"`, `"png"`, or `"zip"`: immediately returns `"", 0, nil` (enforcing `CHECK (extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx'))`).
  - If `format` is not `"pdf"`, `"docx"`, or `"pptx"`: returns `"", 0, fmt.Errorf("%w: %q", ErrUnsupportedExtractFormat, format)`.
  - Clamps `maxPages` to `[1, DefaultMaxPages]` (`50` per `CHK5` and `CHECK (extracted_pages BETWEEN 0 AND 50)`).
  - Rewinds `r.Seek(0, io.SeekStart)` and obtains `(io.ReaderAt, size)` via `readerAtAndSize`: uses zero-copy `io.ReaderAt` type assertion for `*os.File` / `*bytes.Reader`, or buffers bounded by `io.LimitReader(r, MaxInputBytes+1)` (rejecting streams exceeding `25 MiB`).
- **PDF Extraction (`extractPDF`, no OCR)**:
  - Opens `pdf.NewReader(ra, size)` wrapped in `defer recover()` so panics in `ledongthuc/pdf` on malformed PDFs become returned errors.
  - Iterates `page := 1; page <= min(reader.NumPage(), maxPages); page++`, calling `p.GetPlainText(nil)` until `maxOutputBytes` (`100000`) is reached.
  - Performs zero OCR (`CHK5`): image-only/scanned PDFs return `""` and `0` (when text is empty) or `pagesVisited` (`1..50`) with `nil` error.
- **DOCX Extraction (`extractDOCX`)**:
  - Opens `zip.NewReader(ra, size)` and reads `word/document.xml` wrapped in `io.LimitReader(rc, e.maxXMLPartBytes)` (`10 MiB`).
  - Streams XML tokens via `encoding/xml.NewDecoder`:
    - Appends text inside `<w:t>` elements.
    - Inserts spaces/newlines on `<w:tab>`, `<w:br>`, and closing `</w:p>` / `</w:tr>` boundaries so words and table cells stay separated.
    - Tracks explicit page breaks (`<w:br w:type="page"/>`, `<w:lastRenderedPageBreak/>`) and stops once `pageCount >= maxPages`. Returns `0` pages when sanitized text is empty, or `clamp(pageCount, 1, maxPages)` when non-empty.
- **PPTX Extraction (`extractPPTX`)**:
  - Opens `zip.NewReader(ra, size)`, collects entries matching `^ppt/slides/slide([0-9]+)\.xml$`, and sorts numerically by slide index (`1, 2, ..., 10`, not lexicographically).
  - Processes at most `min(len(slides), maxPages)` slides (1 slide = 1 page per `CHK5`), extracting `<a:t>` text runs from each bounded entry (`io.LimitReader(rc, e.maxXMLPartBytes)`). Returns `(sanitized, slidesProcessed, nil)` (`0` if zero slides).
- **UTF-8 & PostgreSQL Sanitization (`sanitizeExtractedText`)**:
  - Strips `\x00` NUL bytes (PostgreSQL rejects NUL inside `text` columns with SQLSTATE `22021`).
  - Strips invalid UTF-8 sequences via `strings.ToValidUTF8(..., "")` and collapses excessive whitespace/blank lines.
  - Truncates cleanly on a valid UTF-8 rune boundary (`utf8.RuneStart`) within `maxOutputBytes` (`100000` bytes).

## DB Tables & Functions Touched
- None directly; constrains output to satisfy `public.resource_files` (`extracted_text`, `extracted_pages BETWEEN 0 AND 50`, `extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx')`) and feeds `public.resource_search_documents.document` weight `'D'` (`left(f.extracted_text, 20000)`).

## Error Handling
- Corrupt PDF/XML parse errors are wrapped with context (`fmt.Errorf("extract %s: %w", format, err)`). Per `job_runner.go`, non-fatal extraction errors on clean files log a structured `slog.Warn` (`file_id`, `format`, `error`) and degrade gracefully to `"", 0` instead of rejecting a valid upload.
- Third-party PDF parser panics are caught with `defer recover()` so one malformed PDF never crashes the worker process.
- Unknown format strings return `ErrUnsupportedExtractFormat`.

## Config / Env Vars
- Receives `maxPages` (`50`) from `RunnerConfig.MaxExtractPages` (`MAX_EXTRACT_PAGES`, default `50` in `services/worker-file-check/cmd/worker/main.go` and `infra/.env.example`).

## Test Notes
- **Unit tests (`text_test.go`)**:
  - Non-text formats (`xlsx`, `jpg`, `png`, `zip`) return `"", 0, nil`; unknown format `"exe"` returns `errors.Is(err, ErrUnsupportedExtractFormat)`.
  - Multi-page PDF (`> 50` pages) extracts strictly pages `1..50` (`pages == 50`).
  - Scanned/image-only PDF returns `""` without attempting OCR (`CHK5`).
  - Synthetic DOCX with `<w:t>`, `<w:p>`, and `<w:br w:type="page"/>` extracts separated text and respects `maxPages`.
  - Synthetic PPTX with `slide1.xml..slide60.xml` extracts slides `1..50` in numeric order (`slide2` before `slide10`).
  - `sanitizeExtractedText` removes `\x00` bytes, cleans invalid UTF-8, and truncates on valid UTF-8 rune boundaries at `maxOutputBytes`.
