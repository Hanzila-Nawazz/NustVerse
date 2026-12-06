# `infra/tests/file_fixtures.py`

Pure standard-library synthetic bytes for local scanner acceptance. Export `archive(parts)`,
`pdf(marker, pages=55)`, `documents(marker)`, `infected_archive(marker)` and `marked_png(data, marker)`.
Generate a valid PDF xref/page tree, bounded OOXML parts with 55 pages/slides, a JPEG with a unique
comment, XLSX/ZIP containers and the harmless EICAR antivirus test string inside ZIP.
Markers make normal document hashes unique across repeat runs. The duplicate case deliberately reuses
the exact PDF bytes from the same run. `marked_png` inserts a valid text chunk after IHDR to give the
content-scoring image a new file hash while preserving its pixels. No student content or downloads.

The live SRS suite must verify all accepted formats, real ClamAV outcomes, SHA256 equality, exactly
50 extracted PDF/DOCX/PPTX pages, searchability of page50, and absence of page51 in stored extracted
text. Search has an intentional trigram fallback, so a fuzzy page51 match alone cannot prove an
extraction-boundary failure. Deterministic spoof/infection/
duplicate failures must reject and delete checked objects; they must never become publicly downloadable.
