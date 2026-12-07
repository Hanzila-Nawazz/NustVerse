# `services/file-check-worker/internal/extractor/text_test.go`

## Test contract
Implement tests for sibling `text.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- **Unit tests (`text_test.go`)**:
  - Non-text formats (`xlsx`, `jpg`, `png`, `zip`) return `"", 0, nil`; unknown format `"exe"` returns `errors.Is(err, ErrUnsupportedExtractFormat)`.
  - Multi-page PDF (`> 50` pages) extracts strictly pages `1..50` (`pages == 50`).
  - Scanned/image-only PDF returns `""` without attempting OCR (`CHK5`).
  - Synthetic DOCX with `<w:t>`, `<w:p>`, and `<w:br w:type="page"/>` extracts separated text and respects `maxPages`.
  - Synthetic PPTX with `slide1.xml..slide60.xml` extracts slides `1..50` in numeric order (`slide2` before `slide10`).
  - `sanitizeExtractedText` removes `\x00` bytes, cleans invalid UTF-8, and truncates on valid UTF-8 rune boundaries at `maxOutputBytes`.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
