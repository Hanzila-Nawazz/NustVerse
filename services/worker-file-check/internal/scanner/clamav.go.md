# `services/worker-file-check/internal/scanner/clamav.go`

## Purpose
Implements the ClamAV `clamd` TCP antivirus scanner client for `worker-file-check` (`CHK2`, `CHK5`, `CHK6`, `supabase/migrations/20261125000300_create_resource_uploads.sql`). Streams uploaded quarantine bytes over TCP using the `clamd` `zINSTREAM\0` chunked protocol so malware scanning works across containerized and Kubernetes network boundaries (`readOnlyRootFilesystem: true`) without shared host volume mounts or shelling out to `clamscan`.

**Architectural & Contradiction Reconciliation**:
- **Canonical location (`services/worker-file-check/internal/scanner/clamav.go`, `package scanner`)**: Supersedes the earlier thin-draft path `services/file-check-worker/internal/worker/clamav.go` (`blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile`, `services/worker-file-check/cmd/worker/main.go`).
- **TCP streaming (`zINSTREAM\0`) instead of `SCAN <path>`**: Because `clamav` runs in a separate container (`clamav:3310` in Docker Compose; `127.0.0.1:3310` sidecar or `clamav.nustverse.svc.cluster.local:3310` in AKS), local worker `/tmp/nv-chk-*` paths are invisible to `clamd`. Streaming bytes directly over TCP avoids shared mounts and keeps `worker-file-check` stateless.
- **Deterministic malware vs transient failure classification (`CHK2`, `CHK6`)**: `ErrInfected` (`stream: <sig> FOUND`) is deterministic and MUST NOT be retried (`JobRunner` rejects immediately and deletes quarantine objects), whereas `ErrScannerUnavailable` (connection error, timeout, or `clamd` `ERROR`) triggers up to 3 retries before `check_failed`.

## Imports
- `bufio`
- `context`
- `encoding/binary`
- `errors`
- `fmt`
- `io`
- `log/slog`
- `net`
- `strings`
- `time`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package scanner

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

Internal helpers & constants:
```go
const (
	defaultDialTimeout = 5 * time.Second
	defaultScanTimeout = 90 * time.Second
	defaultChunkSize   = 65536
	minChunkSize       = 4096
	maxChunkSize       = 1048576
	maxStreamBytes     = 26214400 // 25 MiB matching UPL2 / storage.MaxFileBytes / resource_files.byte_size
)

func (c *ClamAVClient) dial(ctx context.Context) (net.Conn, error)
func parseInstreamReply(reply string) (ScanResult, error)
func readNullTerminatedLine(conn net.Conn) (string, error)
```

## Connections to Other Files
- Configured via `config.ClamAVConfig` from `services/pkg/config/config.go` (`CLAMAV_ADDR`, `CLAMAV_DIAL_TIMEOUT`, `CLAMAV_SCAN_TIMEOUT`, `CLAMAV_CHUNK_SIZE`; aligned with `infra/.env.example`).
- Constructed at startup in `services/worker-file-check/cmd/worker/main.go`.
- `Ping` is registered as the `"clamav"` readiness dependency check in `telemetry.NewChecker` (`services/pkg/telemetry/health.go`) for `GET /readyz`.
- `ScanReader` is called by `services/worker-file-check/internal/consumer/job_runner.go` on every uploaded file immediately after `SignatureInspector.Inspect` (`services/worker-file-check/internal/scanner/signature.go`) and before `TextExtractor.Extract` (`services/worker-file-check/internal/extractor/text.go`) or clean promotion.
- `ScanResult.Status` is persisted by `services/worker-file-check/internal/repository/check_repo.go` into `public.resource_files.antivirus_result`.
- Connects over TCP port `3310` to `clamav` (`clamav/clamav-debian:latest` in `infra/docker-compose.yml` or AKS sidecar/service in `infra/k8s/keda-and-hpa.yml`).

## Endpoints / Logic Owned
*(Client library — exposes no HTTP endpoints; implements TCP `clamd` wire protocol.)*

- **Client Construction (`NewClamAVClient`)**:
  - Defaults `dialTimeout` to `5s`, `scanTimeout` to `90s`, `chunkSize` to `65536` clamped within `[4096, 1048576]`, and `logger` to `slog.Default()` if nil.
- **Readiness Health Probe (`Ping`)**:
  - Dials `c.addr` bounded by `min(ctx.Deadline(), c.dialTimeout)`.
  - Always closes `conn` via `defer conn.Close()`.
  - Sends `"zPING\x00"` and reads the null-terminated reply via `readNullTerminatedLine`.
  - Expects trimmed `"PONG"`; returns wrapped `ErrScannerUnavailable` on dial failure, timeout, or unexpected reply.
- **Streaming Virus Scan (`ScanReader`, `CHK2`, `CHK5`)**:
  - Validates `sizeHint <= maxStreamBytes` (`26,214,400` bytes = `25 MiB`); enforces a hard streamed byte cap of `maxStreamBytes` while reading `r` so oversized streams cannot trigger unbounded `clamd` buffering.
  - Computes effective deadline `min(ctx.Deadline(), time.Now().Add(c.scanTimeout))` (`90s` default fits inside `CHK5`'s `<= 2m` per-25MB normal-load SLO) and applies `conn.SetDeadline(deadline)`.
  - Spawns a cancellation watcher (`select { case <-ctx.Done(): _ = conn.Close(); case <-done: }`) so `SIGTERM` shutdown aborts blocked socket I/O immediately without waiting for `scanTimeout`.
  - Writes `"zINSTREAM\x00"` command header.
  - Reads `r` in chunks up to `c.chunkSize`:
    - Writes 4-byte big-endian `uint32(n)` frame header followed by the `n` payload bytes.
    - Tracks cumulative bytes; if `total > maxStreamBytes`, closes connection and returns `ScanResult{Status: AVError}, fmt.Errorf("%w: stream exceeds 25 MiB limit", ErrScannerUnavailable)` (or rejects via bounded reader).
  - Writes 4-byte zero terminator (`0x00000000`) to signal end-of-stream.
  - Reads null-terminated reply from `clamd` and parses via `parseInstreamReply`:
    - `"stream: OK"` -> `ScanResult{Status: AVClean, RawReply: reply, Duration: elapsed}, nil`.
    - `"stream: <sig> FOUND"` -> `ScanResult{Status: AVInfected, Signature: <sig>, RawReply: reply, Duration: elapsed}, ErrInfected`.
    - `"stream: <msg> ERROR"` (e.g., `INSTREAM size limit exceeded`) or unparseable reply -> `ScanResult{Status: AVError, RawReply: reply, Duration: elapsed}, fmt.Errorf("%w: %s", ErrScannerUnavailable, msg)`.

## DB Tables & Columns Touched
- None directly; `CheckRepo` (`services/worker-file-check/internal/repository/check_repo.go`) writes `ScanResult.Status` (`"clean"` | `"infected"` | `"error"`) to `public.resource_files.antivirus_result` (`CHECK (antivirus_result IN ('pending','clean','infected','error'))`, `supabase/migrations/20261125000300_create_resource_uploads.sql`).

## Error Handling
- `ErrInfected` is returned alongside populated `ScanResult{Status: AVInfected, Signature: ...}` so `JobRunner` immediately transitions the resource to `rejected`, deletes **all** quarantine files for the revision (`CHK2`), records `audit_log` (`actor_id = NULL`), and acks the NATS message without retrying.
- `ErrScannerUnavailable` (`clamd` unreachable, signature DB reloading, socket reset, `ERROR` reply, or timeout) triggers `JobRunner` retry backoff (`attempts` 1..3) and ultimately `check_failed` on exhausted retries (`CHK6`).
- `defer conn.Close()` prevents TCP file-descriptor leaks across concurrent worker goroutines.
- Never logs file contents or binary chunks (`SEC7`); logs only `status`, `duration_ms`, `size_hint`, and `signature` (when `FOUND`).

## Config / Env Vars
- Consumes `config.ClamAVConfig` (`services/pkg/config/config.go`, `infra/.env.example`):
  - `CLAMAV_ADDR` (required for `worker-file-check`; e.g., `clamav:3310` in Compose, `127.0.0.1:3310` AKS sidecar; note legacy `CLAMAV_ADDRESS` alias in `services/file-check-worker/internal/config/config.go`)
  - `CLAMAV_DIAL_TIMEOUT` (default `5s`)
  - `CLAMAV_SCAN_TIMEOUT` (default `90s`)
  - `CLAMAV_CHUNK_SIZE` (default `65536`, clamped `4096..1048576`)
- Daemon alignment (`clamd`): `StreamMaxLength >= 26214400` and `MaxFileSize >= 26214400` (`25 MiB` per `UPL2`).

## Test Notes
- Unit tests (`clamav_test.go`) using an in-process `net.Listen("tcp", "127.0.0.1:0")` mock `clamd` server:
  - `Ping` sends `"zPING\x00"`, accepts `"PONG\x00"`, and returns `ErrScannerUnavailable` on closed port or bad reply.
  - `ScanReader` verifies exact `"zINSTREAM\x00"` framing (4-byte big-endian chunk lengths + payload + `0x00000000` terminator) and returns `AVClean` on `"stream: OK\x00"`.
  - Infected mock response `"stream: Win.Test.EICAR_HDB-1 FOUND\x00"` returns `errors.Is(err, ErrInfected)`, `Status == AVInfected`, and `Signature == "Win.Test.EICAR_HDB-1"`.
  - Error mock response `"stream: INSTREAM size limit exceeded. ERROR\x00"` or hanging server past `ScanTimeout` returns `errors.Is(err, ErrScannerUnavailable)` and `Status == AVError`.
  - Context cancellation during an active stream closes the socket and returns promptly without waiting for `ScanTimeout`.
