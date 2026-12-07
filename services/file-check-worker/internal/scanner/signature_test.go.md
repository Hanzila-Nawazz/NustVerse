# `services/file-check-worker/internal/scanner/signature_test.go`

## Test contract
Implement tests for sibling `signature.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Unit tests (`signature_test.go`):
  - Valid minimal fixtures for PDF (`%PDF-1.4` ... `%%EOF`), PNG (`89 50 4E 47 ... IHDR`), JPEG (`.jpg` and `.jpeg`), DOCX (`[Content_Types].xml` + `word/document.xml`), PPTX (`[Content_Types].xml` + `ppt/slides/slide1.xml`), XLSX (`[Content_Types].xml` + `xl/workbook.xml`), and plain ZIP pass, populate `Format`/`MIMEType`/`ZipEntryCount`, and rewind the reader offset back to `0`.
  - Unsupported extensions (`.exe`, `.sh`, `.html`, `.txt`, no extension) return `errors.Is(err, ErrUnsupportedFormat)`.
  - Spoofed contents (ELF/PE binary named `notes.pdf`, PNG named `slides.jpg`, plain ZIP named `report.docx`, `<svg>` payload named `diagram.png`, PDF preceded by leading bytes before `%PDF-`) return `errors.Is(err, ErrSpoofedType)`.
  - Empty file (`0` bytes), oversized stream (`> 25 MiB`), truncated PDF without `%%EOF`, ZIP with `../evil` path entry, and synthetic ZIP declaring `> 256 MiB` uncompressed size or `> 4096` entries return `errors.Is(err, ErrCorruptFile)`.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
