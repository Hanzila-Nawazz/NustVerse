# `services/file-check-worker/internal/scanner/signature.go`

## Purpose
Implements deterministic magic-byte, container-structure, and extension-consistency inspection for uploaded files (`CHK1`, `UPL2`, `20261125000300`). Executes inside `file-check-worker` prior to ClamAV scanning and text extraction so spoofed extensions, polyglot executables, script smuggling, corrupt headers, zip bombs, archive path-traversal entries, and unsupported formats are rejected immediately without trusting browser-supplied `Content-Type` headers or filenames.


## Imports
- `archive/zip`
- `bytes`
- `errors`
- `fmt`
- `io`
- `os`
- `path/filepath`
- `strings`

## Exports
```go
package scanner

type FileFormat string

const (
	FormatPDF  FileFormat = "pdf"
	FormatDOCX FileFormat = "docx"
	FormatPPTX FileFormat = "pptx"
	FormatXLSX FileFormat = "xlsx"
	FormatJPG  FileFormat = "jpg"
	FormatPNG  FileFormat = "png"
	FormatZIP  FileFormat = "zip"
)

type InspectionResult struct {
	Format        FileFormat
	MIMEType      string
	Extension     string
	ZipEntryCount int
}

type Inspector interface {
	Inspect(r io.ReadSeeker, originalName string) (InspectionResult, error)
}

type SignatureInspector struct {
	maxZipEntries           int
	maxZipUncompressedBytes int64
}

var (
	ErrUnsupportedFormat = errors.New("unsupported file format")
	ErrSpoofedType       = errors.New("file content does not match claimed extension")
	ErrCorruptFile       = errors.New("file header or container is empty or corrupt")
)

func NewSignatureInspector() *SignatureInspector
func (s *SignatureInspector) Inspect(r io.ReadSeeker, originalName string) (InspectionResult, error)
```

Internal helpers & constants:
```go
const (
	defaultMaxZipEntries           = 4096
	defaultMaxZipUncompressedBytes = 256 << 20 // 256 MiB total uncompressed cap
	maxInspectFileBytes            = 26214400  // 25 MiB matching storage.MaxFileBytes & resource_files.byte_size
)

func normalizeExtension(originalName string) string
func isAllowedExtension(ext string) bool
func matchesExecutableOrScriptSignature(header []byte) bool
func inspectPDF(r io.ReadSeeker, size int64, header []byte) error
func inspectJPEG(header []byte, size int64) error
func inspectPNG(header []byte, size int64) error
func (s *SignatureInspector) inspectZipOrOOXML(r io.ReadSeeker, size int64) (FileFormat, int, error)
func expectedMIMEType(format FileFormat) string
func extensionMatchesFormat(ext string, format FileFormat) bool
```

## Connections to Other Files
- Constructed in `services/file-check-worker/cmd/worker/main.go`.
- Called by `services/file-check-worker/internal/consumer/job_runner.go` (`r.inspector.Inspect(tmpFile, file.OriginalName)`) immediately after streaming a quarantine object into a bounded temporary file and computing SHA-256.
- Produces `InspectionResult.Format` matching `public.resource_files.detected_format` (`'pdf'`, `'docx'`, `'pptx'`, `'xlsx'`, `'jpg'`, `'png'`, `'zip'`), consumed downstream by:
  - `services/file-check-worker/internal/scanner/clamav.go` (after `Inspect` rewinds `r` to offset `0`)
  - `services/file-check-worker/internal/extractor/text.go` (`extractor.Extractor.Extract`)
  - `services/file-check-worker/internal/repository/check_repo.go` (`MarkRevisionPassed` / `RejectRevision`).
- Byte cap (`26214400`) matches `storage.MaxFileBytes` in `services/pkg/storage/storage.go` and `uploads.max_bytes=25` in `infra/.env.example`.

## Endpoints / Logic Owned
*(Internal worker package ; exposes no HTTP routes directly.)*

- **Boundary Validation & Stream Rewind (`Inspect`)**:
  1. Normalizes `ext := normalizeExtension(originalName)` (`strings.ToLower(strings.TrimPrefix(filepath.Ext(originalName), "."))`).
  2. Rejects disallowed or missing claimed extensions (anything other than `pdf`, `docx`, `pptx`, `xlsx`, `jpg`, `jpeg`, `png`, `zip`) immediately with `ErrUnsupportedFormat` (`UPL2`).
  3. Seeks to `io.SeekEnd` to measure exact `size`; rejects `size <= 0` or `size > maxInspectFileBytes` (`26,214,400` bytes) with `ErrCorruptFile`.
  4. Seeks to `io.SeekStart` and reads up to `512` header bytes (`io.ReadFull` / bounded `io.ReadAtLeast`).
  5. Rewinds `r.Seek(0, io.SeekStart)` on exit (so `ClamAVClient.ScanReader` reads from byte `0`); returns wrapped I/O error if rewind fails.
- **Executable / Script / Polyglot Blocking (`matchesExecutableOrScriptSignature`)**:
  - Scans leading trimmed/raw header bytes for PE/MZ (`4D 5A`), ELF (`7F 45 4C 46`), Mach-O (`FE ED FA CE`, `FE ED FA CF`, `CF FA ED FE`, `CA FE BA BE`), shebang scripts (`#!`), and HTML/SVG/XML/PHP smuggling (`<!DOCTYPE`, `<html`, `<svg`, `<?php`, `<script`).
  - Because `isAllowedExtension(ext)` already passed, any executable/script signature returns `ErrSpoofedType` (e.g., an ELF binary renamed to `.pdf`).
- **Format Detection (`CHK1`, `UPL2`)**:
  - **PDF (`FormatPDF`, `"application/pdf"`)**: requires `%PDF-1.` or `%PDF-2.` (`25 50 44 46 2D (31|32) 2E`) at exact offset `0` (`ErrCorruptFile` / `ErrSpoofedType`), and seeks to `max(0, size-2048)` to verify `%%EOF` appears in the trailing trailer (`ErrCorruptFile` if truncated).
  - **PNG (`FormatPNG`, `"image/png"`)**: requires `size >= 24`, exact 8-byte PNG signature (`89 50 4E 47 0D 0A 1A 0A`), and `"IHDR"` chunk tag at bytes `12..16` (`ErrCorruptFile` if malformed).
  - **JPEG (`FormatJPG`, `"image/jpeg"`)**: requires `size >= 4`, magic bytes `FF D8 FF`, and valid JPEG marker byte (`header[3] >= 0xC0`, e.g., `E0`/`E1`/`DB`/`C0`/`C2`/`FE`); accepts both `.jpg` and `.jpeg` extensions.
  - **ZIP & OOXML (`FormatDOCX`, `FormatPPTX`, `FormatXLSX`, `FormatZIP`)**:
    - Matches `PK\x03\x04` (`50 4B 03 04`) or empty-archive `PK\x05\x06` (`50 4B 05 06`).
    - Obtains `io.ReaderAt` (zero-copy via `*os.File` / `*bytes.Reader` type assertion, or bounded `io.ReadAll(io.LimitReader(r, maxInspectFileBytes+1))` into `bytes.NewReader`) and opens `zip.NewReader(ra, size)`.
    - Enforces archive safety bounds: `len(zr.File) <= s.maxZipEntries` (`4096`) and cumulative `f.UncompressedSize64 <= uint64(s.maxZipUncompressedBytes)` (`256 MiB`), rejecting zip bombs with `ErrCorruptFile`.
    - Rejects archive path-traversal or absolute paths (`strings.Contains(f.Name, "..")`, `strings.HasPrefix(f.Name, "/")`, or `strings.Contains(f.Name, "\\")`) with `ErrCorruptFile`.
    - Inspects entry names: when `[Content_Types].xml` is present alongside `word/` -> `FormatDOCX` (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`); `ppt/` -> `FormatPPTX` (`application/vnd.openxmlformats-officedocument.presentationml.presentation`); `xl/` -> `FormatXLSX` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`); otherwise `FormatZIP` (`application/zip`). Sets `ZipEntryCount = len(zr.File)`.
  - If magic bytes match none of the above families (e.g., plain text renamed to `.pdf`), returns `ErrSpoofedType`.
- **Extension Consistency (`extensionMatchesFormat`)**:
  - Requires detected `Format` to match claimed extension (`jpeg` and `jpg` both match `FormatJPG`); mismatches (e.g., PNG renamed to `slides.jpg`, plain ZIP renamed to `report.docx`, PDF renamed to `archive.zip`) return `ErrSpoofedType`.

## DB Tables & Functions Touched
- None directly; constrains output strictly to the `public.resource_files.detected_format` `CHECK` enum (`'pdf','docx','pptx','xlsx','jpg','png','zip'`) and `byte_size` (`1..26214400`) in `supabase/migrations/20261125000300_create_resource_uploads.sql`.

## Error Handling
- Returns deterministic sentinel errors (`ErrUnsupportedFormat`, `ErrSpoofedType`, `ErrCorruptFile`) so `JobRunner` immediately rejects invalid/spoofed uploads (`status = 'rejected'`, quarantine blob deleted, `audit_log` recorded) without consuming retry attempts (`CHK1`, `CHK6`).
- Underlying `io.ReadSeeker` read/seek I/O failures are wrapped (`fmt.Errorf("inspect %s: %w", ...)`) distinctly from sentinel classification errors so genuine local temp-file I/O issues are distinguishable.

## Config / Env Vars
- Uses package defaults (`defaultMaxZipEntries = 4096`, `defaultMaxZipUncompressedBytes = 256 << 20`, `maxInspectFileBytes = 26214400`) aligned with `storage.MaxFileBytes` (`services/pkg/storage/storage.go`) and `uploads.max_bytes=25` (`infra/.env.example`).

## Test Notes
- Unit tests (`signature_test.go`):
  - Valid minimal fixtures for PDF (`%PDF-1.4` ... `%%EOF`), PNG (`89 50 4E 47 ... IHDR`), JPEG (`.jpg` and `.jpeg`), DOCX (`[Content_Types].xml` + `word/document.xml`), PPTX (`[Content_Types].xml` + `ppt/slides/slide1.xml`), XLSX (`[Content_Types].xml` + `xl/workbook.xml`), and plain ZIP pass, populate `Format`/`MIMEType`/`ZipEntryCount`, and rewind the reader offset back to `0`.
  - Unsupported extensions (`.exe`, `.sh`, `.html`, `.txt`, no extension) return `errors.Is(err, ErrUnsupportedFormat)`.
  - Spoofed contents (ELF/PE binary named `notes.pdf`, PNG named `slides.jpg`, plain ZIP named `report.docx`, `<svg>` payload named `diagram.png`, PDF preceded by leading bytes before `%PDF-`) return `errors.Is(err, ErrSpoofedType)`.
  - Empty file (`0` bytes), oversized stream (`> 25 MiB`), truncated PDF without `%%EOF`, ZIP with `../evil` path entry, and synthetic ZIP declaring `> 256 MiB` uncompressed size or `> 4096` entries return `errors.Is(err, ErrCorruptFile)`.

## Merged streaming hash helpers
```go
func HashSHA256Reader(r io.Reader, dst io.Writer, maxBytes int64) (hexDigest string, written int64, err error)
func HashSHA256(path string) (string, error)
func DetectMIMEType(path string) (string, error)
```
HashSHA256Reader copies and hashes one bounded stream, rejects maxBytes+1 without
loading the full upload, and emits lowercase hex. Path wrappers open/close locally
and reuse inspection/hash logic; no weaker filename-only detection. Test exact
limit, oversized stream, reader/writer failures and known SHA-256 vectors.

## Archive validation refinements
Reject duplicate entry names, symlink entries, encrypted ZIP entries, colon paths and ambiguous OOXML families
in addition to the stated traversal/count/expanded-byte checks. A valid OOXML family requires its canonical
main document/workbook/presentation part (or a PPTX slide for the documented minimal fixtures), plus content types.
ZIP inspection uses a bounded ReaderAt fallback. No archive is extracted onto the filesystem.
