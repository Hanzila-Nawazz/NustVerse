# `services/file-check-worker/internal/worker/checker.go`

## Purpose
Deterministic file validation and cryptographic hashing helpers for the asynchronous file-check pipeline (`CHK1`, `CHK3`, `UPL2`, `20261125000300`). Inspects magic bytes, container structure, archive safety limits, and extension consistency to produce canonical `detected_format` values (`pdf`, `docx`, `pptx`, `xlsx`, `jpg`, `png`, `zip`) without trusting client-supplied `Content-Type` headers, and computes lowercase hex SHA-256 digests via bounded streaming reads.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory & interface (`services/worker-file-check/internal/scanner/signature.go`)**: Per `blueprint/CHECKLIST.md`, `services/worker-file-check/cmd/worker/main.go.md`, `services/worker-file-check/internal/consumer/job_runner.go.md`, and `services/worker-file-check/internal/scanner/signature.go.md`, signature inspection lives at `services/worker-file-check/internal/scanner/signature.go` (`SignatureInspector` / `Inspector`), while streaming SHA-256 calculation runs concurrently during quarantine download inside `JobRunner` (or via the `HashSHA256Reader` / `HashSHA256` helpers here). `services/file-check-worker/internal/worker/checker.go` is the earlier thin-draft path; both must share the exact validation rules and constants below until worker directories are consolidated.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Replaces `net/http.DetectContentType` with structural inspection (`CHK1`)**: `http.DetectContentType` only inspects 512 bytes, misidentifies every OOXML file (`docx`/`pptx`/`xlsx`) as generic `application/zip`, fails to verify PDF `%%EOF` trailers or PNG `IHDR` headers, cannot block zip bombs (`> 4096` entries or `> 256 MiB` uncompressed) or archive `..` traversal paths, and misses polyglot executable prefixes (`MZ`, `ELF`, `Mach-O`, `#!`, `<html`, `<svg`). `SignatureInspector.Inspect(r io.ReadSeeker, originalName)` inspects full container structure and checks extension match (`ErrSpoofedType`).
  2. **Returns canonical `FileFormat` (`'pdf'|'docx'|'pptx'|'xlsx'|'jpg'|'png'|'zip'`)**: Matches `public.resource_files.detected_format` `CHECK` constraint (`20261125000300`), rather than MIME strings alone.
  3. **Removes broken `os.Stat` pre-download size check (`UPL2`, `CHK1`, `AGENTS.md`)**: `os.Stat` only works on local files — it cannot check remote MinIO or Azure Blob object sizes before download. Size (`1 <= byte_size <= 26214400`) is enforced against `storage.ObjectStat.SizeBytes`, bounded `io.LimitReader(rc, maxBytes+1)` during streaming (`HashSHA256Reader`), and `io.SeekEnd` inside `Inspect`.
  4. **Clarifies `CHK3` duplicate lookup placement**: Fixes `worker/consumer.go.md` referring to `checker.CheckDuplicate` — hash duplicate lookup/arbitration belongs in the repository (`CheckRepo.LookupHashClaim` + `public.file_hash_claims` trigger in `job.go` / `check_repo.go`), NOT in this pure file-inspection helper.
  5. **Always rewinds `io.ReadSeeker`**: `Inspect` seeks back to offset `0` before returning so `ClamAVClient.ScanReader` and `TextExtractor.Extract` immediately read from byte `0`.

## Imports
- `archive/zip`
- `bytes`
- `crypto/sha256`
- `encoding/hex`
- `errors`
- `fmt`
- `io`
- `os`
- `path/filepath`
- `strings`

## Exports
```go
package worker // canonical: package scanner in services/worker-file-check/internal/scanner/signature.go

const (
	MaxFileBytes            int64 = 26214400   // 25 MiB (UPL2/CHK1, matches resource_files.byte_size CHECK)
	MaxZipEntries                 = 4096
	MaxZipUncompressedBytes int64 = 256 << 20  // 256 MiB zip-bomb ceiling
)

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
	maxFileBytes            int64
	maxZipEntries           int
	maxZipUncompressedBytes int64
}

var (
	ErrUnsupportedFormat = errors.New("unsupported file format")
	ErrSpoofedType       = errors.New("file content does not match claimed extension")
	ErrCorruptFile       = errors.New("file header or container is empty or corrupt")
	ErrFileTooLarge      = errors.New("file exceeds 25 MiB limit")
)

func NewSignatureInspector() *SignatureInspector
func (s *SignatureInspector) Inspect(r io.ReadSeeker, originalName string) (InspectionResult, error)

// Streaming & file hashing helpers (CHK3)
func HashSHA256Reader(r io.Reader, dst io.Writer, maxBytes int64) (hexDigest string, written int64, err error)
func HashSHA256(path string) (string, error)

// Legacy compatibility wrapper delegating to SignatureInspector + os.Open (never uses http.DetectContentType alone)
func DetectMIMEType(path string) (string, error)
```

Internal helpers:
```go
func normalizeExtension(originalName string) string
func matchesExecutableOrScriptSignature(header []byte) bool
func inspectPDF(r io.ReadSeeker, size int64, header []byte) error
func inspectJPEG(header []byte, size int64) error
func inspectPNG(header []byte, size int64) error
func (s *SignatureInspector) inspectZipOrOOXML(r io.ReadSeeker, size int64) (FileFormat, int, error)
func expectedMIMEType(format FileFormat) string
func extensionMatchesFormat(ext string, format FileFormat) bool
```

## Connections to Other Files
- Constructed in `services/file-check-worker/cmd/main.go` (canonical: `services/worker-file-check/cmd/worker/main.go`).
- Invoked by `services/worker-file-check/internal/consumer/job_runner.go` (`JobRunner.checkSingleFile`) and legacy `services/file-check-worker/internal/worker/consumer.go` right after streaming quarantine bytes from `storage.Client.OpenObject` (`services/pkg/storage/storage.go`).
- Output `InspectionResult.Format` is passed to `TextExtractor.Extract` (`services/file-check-worker/internal/worker/extractor.go` / `services/worker-file-check/internal/extractor/text.go`) and persisted as `public.resource_files.detected_format`, while `hexDigest` populates `public.resource_files.sha256` via `job.go` / `check_repo.go`.
- Mirrors `services/worker-file-check/internal/scanner/signature.go`.

## Endpoints / Logic Owned
- **Bounded Streaming Copy & SHA-256 Digest (`HashSHA256Reader`, `HashSHA256`, `CHK3`, `UPL2`)**:
  - `HashSHA256Reader(r, dst, maxBytes)`: streams `r` through `io.MultiWriter(dst, sha256.New())` using a 32 KiB buffer wrapped in `io.LimitReader(r, maxBytes+1)`. If `written == 0`, returns `ErrCorruptFile`; if `written > maxBytes`, aborts immediately with `ErrFileTooLarge`; otherwise returns lowercase 64-char hex (`hex.EncodeToString(sum[:])`) matching PostgreSQL `CHECK (sha256 ~ '^[0-9a-f]{64}$')`.
  - `HashSHA256(path)`: opens `path`, enforces `<= MaxFileBytes`, delegates to `HashSHA256Reader` with `io.Discard`, and closes the file.
- **Magic-Byte, Container & Extension Validation (`Inspect`, `CHK1`)**:
  - Measures `size` via `r.Seek(0, io.SeekEnd)`: rejects `size <= 0` (`ErrCorruptFile`) and `size > s.maxFileBytes` (`ErrFileTooLarge`), then reads the leading `512` bytes and ensures `defer r.Seek(0, io.SeekStart)` on success.
  - **Executable / Script Smuggling Guard**: rejects `MZ`/`PE` (`4D 5A`), `ELF` (`7F 45 4C 46`), `Mach-O` (`FE ED FA CE/CF`, `CF FA ED FE`, `CA FE BA BE`), shebangs (`#!`), and HTML/SVG/PHP payloads (`<!DOCTYPE`, `<html`, `<svg`, `<?php`) with `ErrSpoofedType` / `ErrUnsupportedFormat`.
  - **Format Rules**:
    - **PDF (`FormatPDF`, `application/pdf`)**: starts with `%PDF-` (`25 50 44 46 2D`) at offset `0` and contains `%%EOF` within the trailing `2048` bytes.
    - **PNG (`FormatPNG`, `image/png`)**: matches 8-byte PNG signature (`89 50 4E 47 0D 0A 1A 0A`) and `IHDR` chunk at bytes `12..16`.
    - **JPEG (`FormatJPG`, `image/jpeg`)**: matches `FF D8 FF` magic prefix and `size >= 4` (accepts `.jpg` and `.jpeg` extensions).
    - **ZIP & OOXML (`FormatDOCX`, `FormatPPTX`, `FormatXLSX`, `FormatZIP`)**: matches `PK\x03\x04` or `PK\x05\x06`, opens `zip.NewReader` over `*os.File` (`io.ReaderAt`) or bounded buffer, enforces `len(zr.File) <= 4096`, cumulative `UncompressedSize64 <= 256 MiB`, and zero `..` / leading-`/` archive traversal paths, then classifies OOXML when `[Content_Types].xml` coexists with `word/` (`FormatDOCX`), `ppt/` (`FormatPPTX`), or `xl/` (`FormatXLSX`), falling back to `FormatZIP` otherwise.
  - **Extension Consistency**: verifies `extensionMatchesFormat(normalizeExtension(originalName), detected)` (`ErrSpoofedType` if mismatched, e.g., a `.zip` renamed to `.docx` or an ELF renamed to `.pdf`).
  - `DetectMIMEType(path)`: legacy compatibility helper opening `path`, running `NewSignatureInspector().Inspect(f, filepath.Base(path))`, and returning `res.MIMEType`.

## DB Tables & Columns Touched
- None directly; guarantees output values satisfy `public.resource_files` constraints (`20261125000300`):
  - `detected_format IN ('pdf','docx','pptx','xlsx','jpg','png','zip')`
  - `sha256 ~ '^[0-9a-f]{64}$'`
  - `byte_size BETWEEN 1 AND 26214400`

## Error Handling
- Sentinel errors (`ErrUnsupportedFormat`, `ErrSpoofedType`, `ErrCorruptFile`, `ErrFileTooLarge`) signal deterministic permanent client/file failures -> `JobRunner` immediately rejects the revision, cleans up quarantine objects, and does NOT consume `CHK6` retry attempts.
- Unexpected `io.Reader` / `io.Seeker` / `os.Open` I/O errors return wrapped errors so genuine storage/temp-disk read failures can retry cleanly.
- Never executes external binaries or parses XML entity expansion (`Archive` inspection reads central-directory metadata headers only).

## Config / Env Vars
- Default `maxFileBytes` (`26214400`, `MAX_FILE_SIZE_MB=25` in `services/file-check-worker/internal/config/config.go`) and zip safety constants (`4096` entries, `256 MiB` uncompressed).

## Test Notes
- Unit tests (`checker_test.go`):
  - Valid minimal PDF (`%PDF-...%%EOF`), PNG, JPEG (`.jpg`/`.jpeg`), DOCX, PPTX, XLSX, and plain ZIP pass `Inspect` and reset seek offset to `0`.
  - Spoofed files (ELF named `exam.pdf`, plain ZIP named `notes.docx`, PNG named `photo.jpg`) return `ErrSpoofedType`.
  - Unsupported files (`.exe`, `.sh`, `.html`, `.txt`) return `ErrUnsupportedFormat`.
  - Empty files, truncated PDFs missing `%%EOF`, ZIPs with `../evil` paths, and synthetic zip bombs (`UncompressedSize64 > 256 MiB`) return `ErrCorruptFile`.
  - `HashSHA256Reader` rejects streams exceeding `MaxFileBytes` with `ErrFileTooLarge` and returns exact 64-char lowercase SHA-256 hex matching `crypto/sha256` on valid payloads.
