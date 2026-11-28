# `file-check-worker/Dockerfile`

**Purpose**: Multi-stage build for the file-check worker.

## Important difference vs API services
- If using `unioffice` for DOCX/PPTX extraction, the runtime stage must be `debian:bookworm-slim` (not distroless) to have libc. Alternatively a pure-Go OOXML parser avoids this.
- ClamAV runs as a **separate container**—not embedded in this image.

## Exposed port
None—this is a background worker with no HTTP server.

## Scaling
KEDA scales this deployment based on pending `UPLOAD_EVENTS` JetStream messages (0 → 6 pods per Cloud Proposal). This Dockerfile produces the image KEDA launches.
