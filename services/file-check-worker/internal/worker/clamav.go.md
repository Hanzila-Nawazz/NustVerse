# `services/file-check-worker/internal/worker/clamav.go`

## Purpose
ClamAV `clamd` TCP antivirus scanner client for the asynchronous file-check worker (`CHK2`, `CHK6`, `20261125000300`). Streams uploaded quarantine file bytes over TCP using the `clamd` `zINSTREAM\0` chunked protocol so malware scanning operates reliably across containerized/Kubernetes network boundaries without shared host mounts or spawning external `clamscan` processes.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory & package (`services/worker-file-check/internal/scanner/clamav.go`)**: In `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile`, `services/worker-file-check/cmd/worker/main.go`, and `services/worker-file-check/internal/consumer/job_runner.go`, this client lives at `services/worker-file-check/internal/scanner/clamav.go` (`package scanner`). `services/file-check-worker/internal/worker/clamav.go` is the earlier thin-draft path; both must implement the exact `zINSTREAM\0` TCP protocol and return semantics below until directories are consolidated.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Replaces `SCAN <path>` with `zINSTREAM\0` TCP streaming (`infra/docker-compose.yml`, `infra/k8s/keda-and-hpa.yml`)**: `clamav` runs in a **separate container** (`clamav:3310` in Compose or sidecar/service in AKS with `readOnlyRootFilesystem: true`) that does not share the worker's `/tmp` scan directory. Sending `SCAN /tmp/...` would fail with `No such file or directory`. Streaming bytes via `zINSTREAM\0` (`uint32` big-endian chunk lengths + `0x00000000` terminator) works over TCP across containers.
  2. **Canonical `Scanner` / `ClamAVClient` API (`worker-file-check/internal/scanner/clamav.go.md`)**: Replaces `NewClamAVScanner(address)` (which errored immediately if `clamd` was warming up) + `(clean bool, virusName string, err error)` with `NewClamAVClient(cfg config.ClamAVConfig, logger *slog.Logger) *ClamAVClient`, `Ping(ctx) error`, and `ScanReader(ctx, r io.Reader, sizeHint int64) (ScanResult, error)` using typed `AVStatus` (`"clean" | "infected" | "error"` matching `public.resource_files.antivirus_result` CHECK constraint). (If legacy `worker/consumer.go` calls a path helper, a thin `ScanFile(ctx, path)` wrapper opens the file and delegates to `ScanReader`—never `SCAN <path>`.)
  3. **Env var & image alignment (`file-check-worker/internal/config/config.go.md`, `docker-compose.yml.md`)**: Consumes `config.ClamAVConfig` (`CLAMAV_ADDR`, with legacy alias `CLAMAV_ADDRESS`, `CLAMAV_DIAL_TIMEOUT`, `CLAMAV_SCAN_TIMEOUT`, `CLAMAV_CHUNK_SIZE`) instead of embedding `clamd` inside the worker container (`clamav` uses `clamav/clamav-debian:latest` locally or `clamav/clamav:1.3` sidecar in AKS).
  4. **Deterministic malware vs transient error classification (`CHK2`, `CHK6`)**: `ErrInfected` (`stream: <sig> FOUND`) MUST NOT be retried—the worker immediately marks `antivirus_result = 'infected'`, deletes quarantine objects, writes `audit_log`, and transitions the resource to `rejected`. Only `ErrScannerUnavailable` (`ERROR`, dial failure, timeout, reset) consumes the `CHK6` retry budget (`1` initial + `3` retries -> `check_failed`).
  5. **Clean shutdown & `zPING\0` readiness probe**: Registers `Ping` on `telemetry.NewChecker` for `/readyz` and watches `ctx.Done()` to abort blocked TCP reads/writes cleanly during `SIGTERM`.

## Imports
- `bufio`
- `context`
- `encoding/binary`
- `errors`
- `fmt`
- `io`
- `log/slog`
- `net`
- `os` *(only if optional `ScanFile` convenience wrapper is retained)*
- `strings`
- `time`
- `github.com/nustverse/nustverse/services/pkg/config` *(or `services/file-check-worker/internal/config`)*

## Exports
```go
package worker // canonical: package scanner in services/worker-file-check/internal/scanner/clamav.go

type AVStatus string

const (
	AVClean    AVStatus = "clean"
	AVInfected AVStatus = "infected"
	AVError    AVStatus = "error"
)

type ScanResult struct {
	Status    AVStatus
	Signature string
	RawReply  string
	Duration  time.Duration
}

type Scanner interface {
	Ping(ctx context.Context) error
	ScanReader(ctx context.Context, r io.Reader, sizeHint int64) (ScanResult, error)
}

type ClamAVClient struct {
	addr        string
	dialTimeout time.Duration
	scanTimeout time.Duration
	chunkSize   int
	logger      *slog.Logger
}

var (
	ErrInfected           = errors.New("malware detected by clamav")
	ErrScannerUnavailable = errors.New("clamav scanner unavailable")
)

func NewClamAVClient(cfg config.ClamAVConfig, logger *slog.Logger) *ClamAVClient
func (c *ClamAVClient) Ping(ctx context.Context) error
func (c *ClamAVClient) ScanReader(ctx context.Context, r io.Reader, sizeHint int64) (ScanResult, error)
```
*(Optional legacy compatibility adapter if `file-check-worker/internal/worker/consumer.go` passes a file path: `func (c *ClamAVClient) ScanFile(ctx context.Context, path string) (ScanResult, error)` opens `path`, stats size, and calls `c.ScanReader`.)*

Internal helpers:
```go
func (c *ClamAVClient) dial(ctx context.Context) (net.Conn, error)
func parseInstreamReply(reply string) (ScanResult, error)
func readNullTerminatedLine(conn net.Conn) (string, error)
```

## Connections to Other Files
- Configured via `config.ClamAVConfig` from `services/pkg/config/config.go` (and `services/file-check-worker/internal/config/config.go`).
- Constructed at startup in `services/file-check-worker/cmd/main.go` (canonical: `services/worker-file-check/cmd/worker/main.go`).
- `Ping` is registered as the `"clamav"` readiness check in `telemetry.NewChecker` (`services/pkg/telemetry/health.go`) for `GET /readyz`.
- `ScanReader` is invoked by `services/worker-file-check/internal/consumer/job_runner.go` (and `services/file-check-worker/internal/worker/consumer.go`) after magic-byte signature validation (`CHK1`) and before text extraction (`CHK5`) or clean promotion (`CHK7`).
- Communicates over TCP port `3310` with the `clamav` service/sidecar defined in `infra/docker-compose.yml` (`clamav/clamav-debian:latest`) and `infra/k8s/keda-and-hpa.yml` (`clamav/clamav:1.3`).

## Endpoints / Logic Owned
*(Client library — exposes no HTTP endpoints; implements TCP `clamd` wire protocol.)*

- **Readiness Health Check (`Ping`)**:
  - Dials `c.addr` using `min(ctx.Deadline(), c.dialTimeout)` (default `5s`).
  - Writes `"zPING\x00"` and reads null-terminated reply; expects `"PONG"`.
  - Returns wrapped `ErrScannerUnavailable` on connection failure, timeout, or unexpected response.
- **Chunked Malware Stream Scan (`ScanReader`, `CHK2`)**:
  - Computes effective deadline `min(ctx.Deadline(), time.Now().Add(c.scanTimeout))` (default `90s`, fitting comfortably within the `2m` per-25MB normal-load budget in `CHK5`) and sets `conn.SetDeadline(deadline)`.
  - Spawns a short cancellation watcher closing/unblocking `conn` if `ctx.Done()` fires during shutdown.
  - Sends `"zINSTREAM\x00"` command header.
  - Reads `r` in chunks up to `c.chunkSize` (default `65536` bytes, clamped `[4096, 1048576]`):
    - Writes 4-byte big-endian `uint32(n)` frame length + `n` payload bytes.
    - Stops early if `r` returns `io.EOF`; rejects if total streamed bytes exceed `26214400` (`25 MiB` `MaxFileBytes`, matching `clamd.conf` `StreamMaxLength`).
  - Sends 4-byte zero chunk (`0x00000000`) to terminate the stream.
  - Reads null-terminated reply from `clamd` via `readNullTerminatedLine` and classifies:
    - `"stream: OK"` -> `ScanResult{Status: AVClean, RawReply: reply, Duration: ...}, nil`.
    - `"stream: <sig> FOUND"` -> `ScanResult{Status: AVInfected, Signature: <sig>, RawReply: reply, Duration: ...}, ErrInfected`.
    - `"stream: <msg> ERROR"` (e.g., `INSTREAM size limit exceeded`) or malformed reply -> `ScanResult{Status: AVError, RawReply: reply, Duration: ...}, fmt.Errorf("%w: %s", ErrScannerUnavailable, msg)`.

## DB Tables & Columns Touched
- None directly; `JobRunner` / `CheckRepo` (`services/worker-file-check/internal/repository/check_repo.go`) persists `ScanResult.Status` into `public.resource_files.antivirus_result` (`CHECK (antivirus_result IN ('pending','clean','infected','error'))`).

## Error Handling
- Distinguishes `ErrInfected` (deterministic malware detection -> immediate rejection, delete all quarantine objects for the revision, zero retries per `CHK2`) from `ErrScannerUnavailable` (`clamd` unreachable, signature DB reloading, network reset, timeout -> transient failure, `RequeueJob` up to 3 retries then `check_failed` per `CHK6`).
- Never logs file contents or raw binary chunks (`SEC7`); logs only `status`, `duration_ms`, `size_hint`, and `signature` (when `FOUND`).
- Ensures `conn.Close()` runs via `defer` on every code path so sockets never leak across worker goroutines.

## Config / Env Vars
- `CLAMAV_ADDR` (or legacy fallback `CLAMAV_ADDRESS`) — TCP host:port (local default `clamav:3310`, AKS sidecar `127.0.0.1:3310`)
- `CLAMAV_DIAL_TIMEOUT` (default `5s`)
- `CLAMAV_SCAN_TIMEOUT` (default `90s`)
- `CLAMAV_CHUNK_SIZE` (default `65536`, clamped `4096..1048576`)
- ClamAV daemon requirement (`clamd.conf`): `StreamMaxLength >= 26214400` and `MaxFileSize >= 26214400` (`25 MiB` matching `UPL2`/`CHK1`).

## Test Notes
- Unit tests (`clamav_test.go`) against an in-process mock TCP `net.Listen("tcp", "127.0.0.1:0")` server:
  - `Ping` sends `"zPING\x00"`, accepts `"PONG\x00"`, and returns `ErrScannerUnavailable` on closed port or bad reply.
  - `ScanReader` verifies exact `"zINSTREAM\x00"` + big-endian length frames + `0x00000000` EOF frame and returns `AVClean` on `"stream: OK\x00"`.
  - Mock reply `"stream: Win.Test.EICAR_HDB-1 FOUND\x00"` returns `errors.Is(err, ErrInfected)`, `Status == AVInfected`, and `Signature == "Win.Test.EICAR_HDB-1"`.
  - Mock reply `"stream: INSTREAM size limit exceeded. ERROR\x00"` or hanging server past `ScanTimeout` returns `errors.Is(err, ErrScannerUnavailable)` and `Status == AVError`.
  - Context cancellation aborts an active `ScanReader` immediately without hanging until `ScanTimeout`.
