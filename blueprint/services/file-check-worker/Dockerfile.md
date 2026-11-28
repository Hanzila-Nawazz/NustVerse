# Blueprint: `services/file-check-worker/Dockerfile`

## Purpose
Multi-stage Docker image for the **file-check worker** (`services/file-check-worker`). The worker pulls file-check jobs from NATS JetStream, downloads files from quarantine object storage, runs ClamAV virus scanning, validates file signatures (magic bytes), computes SHA-256, extracts text from PDFs/DOCX/PPTX (up to 50 pages), and updates `resource_files` and `file_check_jobs` in PostgreSQL. The image must include the ClamAV daemon and databases as well as the compiled Go binary.

---

## File location

```
services/file-check-worker/Dockerfile
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/file-check-worker/cmd/main.go` | Binary entry-point compiled in this image |
| `services/file-check-worker/go.mod` | Module: `github.com/nustverse/file-check-worker` |
| `services/go.work` | Go workspace; builder stage uses workspace context |
| `services/file-check-worker/internal/worker/clamav.go` | Uses `clamd` socket inside the container |
| `services/file-check-worker/internal/worker/extractor.go` | Uses `pdftotext` / `docx2txt` system tools |
| `infra/docker-compose.yml` | References this image as `file-check-worker` service |
| `infra/.env.example` | Documents env vars injected at runtime |

---

## Dockerfile

```dockerfile
# ── Stage 1: Go build ──────────────────────────────────────────────────────
FROM golang:1.23-alpine AS builder

# Install git for private module fetching if needed; keep image minimal.
RUN apk add --no-cache git

WORKDIR /workspace

# Copy Go workspace and all service modules so the build can resolve the
# shared `services/pkg` module via go.work.
COPY services/go.work services/go.work.sum ./
COPY services/pkg/ ./pkg/
COPY services/file-check-worker/ ./file-check-worker/

WORKDIR /workspace/file-check-worker

# Download dependencies (cached layer when go.sum is unchanged).
RUN go mod download

# Build a statically linked binary (CGO disabled; ClamAV is called via TCP/Unix socket).
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
    go build -trimpath -ldflags="-s -w" \
    -o /bin/file-check-worker ./cmd/main.go

# ── Stage 2: Runtime ───────────────────────────────────────────────────────
# Use the official ClamAV image as the base so ClamAV daemon and virus
# databases are pre-installed and updated.
FROM clamav/clamav:1.3

# Switch to root briefly to install extra extraction tools.
USER root

RUN apk add --no-cache \
    poppler-utils \
    antiword \
    unzip \
    ca-certificates

# Create non-root runtime user.
RUN addgroup -S worker && adduser -S worker -G worker

# Copy compiled binary.
COPY --from=builder /bin/file-check-worker /usr/local/bin/file-check-worker

# ClamAV config: listen on Unix socket at /tmp/clamd.sock so the worker
# can connect without a network port. freshclam runs at startup via the
# official image's ENTRYPOINT.
# Override clamd.conf to use LocalSocket.
COPY services/file-check-worker/clamd.conf /etc/clamav/clamd.conf

# Virus DB lives at /var/lib/clamav (pre-populated by the base image).
# freshclam will update on first run if FRESHCLAM_CHECKS > 0.
ENV FRESHCLAM_CHECKS=1

# App configuration (populated by docker-compose or k8s secrets at runtime).
ENV NATS_URL=""
ENV DATABASE_URL=""
ENV STORAGE_PROVIDER=""
ENV MINIO_ENDPOINT=""
ENV MINIO_ACCESS_KEY=""
ENV MINIO_SECRET_KEY=""
ENV AZURE_STORAGE_ACCOUNT=""
ENV AZURE_STORAGE_KEY=""
ENV QUARANTINE_BUCKET=""
ENV CLAMD_SOCKET="/tmp/clamd.sock"
ENV LOG_LEVEL="info"
ENV WORKER_CONCURRENCY="4"

# The base image ENTRYPOINT starts clamd + freshclam.
# We override CMD to also start the Go worker after clamd is ready.
# A small init script waits for the socket before exec-ing the worker.
COPY services/file-check-worker/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

USER worker

EXPOSE 9091
# 9091: Prometheus metrics endpoint exposed by the worker (optional).

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["file-check-worker"]
```

---

## `docker-entrypoint.sh` (pseudo-code, lives alongside Dockerfile)

```sh
#!/bin/sh
set -e
# Start clamd in background (base image provides /usr/sbin/clamd).
/usr/sbin/clamd --config-file=/etc/clamav/clamd.conf &
# Wait for Unix socket.
until [ -S "$CLAMD_SOCKET" ]; do sleep 1; done
echo "clamd ready"
exec /usr/local/bin/file-check-worker "$@"
```

---

## `clamd.conf` (key settings)

```
LocalSocket /tmp/clamd.sock
LocalSocketMode 660
MaxFileSize 26214400         # 25 MB – matches UPL1 limit
MaxScanSize 26214400
ScanPDF yes
ScanOLE2 yes                 # for DOCX/PPTX/XLSX
ScanArchive yes
ArchiveBlockEncrypted no
StreamMaxLength 26214400
```

---

## Build stages and rationale

| Stage | Base | Purpose |
|---|---|---|
| `builder` | `golang:1.23-alpine` | Compiles statically-linked Go binary; no C libs |
| runtime | `clamav/clamav:1.3` | Provides clamd, freshclam, virus DB (≈ 300 MB) + extra extraction tools |

> [!NOTE]
> `CGO_ENABLED=0` keeps the Go binary fully static so it runs in the ClamAV Alpine-based image without Go runtime dependencies.

---

## Ports

| Port | Protocol | Purpose |
|---|---|---|
| 9091 | TCP | Prometheus `/metrics` (optional; not exposed externally) |

The worker has **no inbound HTTP port** for processing; it pulls from NATS JetStream.

---

## Config / env vars (runtime injection)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL DSN (service-role) |
| `NATS_URL` | ✅ | NATS JetStream URL, e.g. `nats://nats:4222` |
| `STORAGE_PROVIDER` | ✅ | `minio` or `azureblob` |
| `MINIO_ENDPOINT` | ✗ | Required when `STORAGE_PROVIDER=minio` |
| `MINIO_ACCESS_KEY` | ✗ | MinIO access key |
| `MINIO_SECRET_KEY` | ✗ | MinIO secret key |
| `AZURE_STORAGE_ACCOUNT` | ✗ | Required when `STORAGE_PROVIDER=azureblob` |
| `AZURE_STORAGE_KEY` | ✗ | Azure storage key |
| `QUARANTINE_BUCKET` | ✅ | Bucket for uploaded (unscanned) files |
| `CLEAN_BUCKET` | ✅ | Bucket for files that passed all checks |
| `CLAMD_SOCKET` | ✗ | `/tmp/clamd.sock` (default) |
| `WORKER_CONCURRENCY` | ✗ | Parallel job goroutines (default `4`) |
| `LOG_LEVEL` | ✗ | `info` (default) |

---

## Error handling

- `docker-entrypoint.sh` exits non-zero if clamd socket does not appear within 60 s → Docker restarts the container.
- Go binary calls `os.Exit(1)` on fatal startup errors (bad DSN, NATS unreachable) so Docker/k8s restarts immediately.
- ClamAV database absent at startup → `freshclam` runs and exits; clamd waits; entrypoint loops; container stays healthy once DB arrives.

---

## Test notes

- Build: `docker build -f services/file-check-worker/Dockerfile -t nustverse/file-check-worker:local .` from repo root; assert exit 0.
- Verify binary in image: `docker run --rm nustverse/file-check-worker:local file-check-worker --version`.
- Smoke: `docker run --rm -e NATS_URL=nats://... -e DATABASE_URL=... nustverse/file-check-worker:local` → logs "clamd ready" then "worker starting".
- CHK2 (ClamAV): pass EICAR test file; assert `antivirus_result = 'infected'` in DB, file deleted from storage.
- Image size: target ≤ 450 MB (ClamAV DB dominates; acceptable per project scope).
