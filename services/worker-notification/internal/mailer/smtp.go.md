# `services/worker-notification/internal/mailer/smtp.go`

## Purpose
Implements the SMTP email transport and MIME message/template rendering for `worker-notification` (`NOTF2`, `NOTF3`, `NOTF6`, `SEC7`, `SEC8`). Renders plain-text and auto-escaped HTML multipart notifications for uploader `changes_requested` / `rejected` decisions and daily moderator queue digests, enforces RFC 5322 header injection sanitization, supports implicit TLS (`465`), STARTTLS (`587`), and local unauthenticated SMTP (Compose Mailpit / Supabase Inbucket), and classifies permanent `5xx` SMTP rejections versus transient delivery failures.

**Architectural & Contradiction Reconciliation**:
- **Canonical location & zero `gomail.v2` (`services/worker-notification/internal/mailer/smtp.go`, `package mailer`)**: Supersedes the earlier thin-draft path `services/notification-worker/internal/worker/mailer.go` and eliminates `gopkg.in/gomail.v2` (`services/notification-worker/go.mod.md`, `blueprint/CHECKLIST.md`) using Go standard-library `net/smtp`, `crypto/tls`, `net/mail`, `text/template`, and `html/template`.
- **Canonical frontend deep links (`contribute/page.tsx.md`, `notifications/page.tsx.md`)**: Both `RenderChangesRequested` and `RenderRejected` link to `<AppBaseURL>/contribute?draft=<ResourceID>` (NOT `/contribute?resource=...` or `/resources/<ResourceID>`, since rejected resources return `404` on `/resources/[id]` whereas `/contribute?draft=<id>` displays `last_review_reason` and allows replacement revisions).

## Imports
- `bytes`
- `context`
- `crypto/rand`
- `crypto/tls`
- `encoding/hex`
- `errors`
- `fmt`
- `html/template`
- `log/slog`
- `mime`
- `net`
- `net/mail`
- `net/smtp`
- `net/textproto`
- `strings`
- `text/template` (`ttemplate "text/template"`)
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package mailer

type EmailMessage struct {
	To       string
	ToName   string
	Subject  string
	TextBody string
	HTMLBody string
}

type Mailer interface {
	Send(ctx context.Context, msg EmailMessage) error
	RenderChangesRequested(data ResourceDecisionEmailData) (EmailMessage, error)
	RenderRejected(data ResourceDecisionEmailData) (EmailMessage, error)
	RenderModeratorDigest(data ModeratorDigestEmailData) (EmailMessage, error)
}

type ResourceDecisionEmailData struct {
	RecipientEmail string
	RecipientName  string
	ResourceID     uuid.UUID
	ResourceTitle  string
	CourseCode     string
	Reason         string
}

type ModeratorDigestEmailData struct {
	RecipientEmail string
	RecipientName  string
	DigestDate     time.Time
	PendingCount   int
	EscalatedCount int
}

type SMTPMailer struct {
	cfg    config.SMTPConfig
	logger *slog.Logger
}

var (
	ErrPermanentSMTP = errors.New("permanent smtp rejection")
	ErrInvalidEmail  = errors.New("invalid email message")
)

func NewSMTPMailer(cfg config.SMTPConfig, logger *slog.Logger) *SMTPMailer
func (m *SMTPMailer) Send(ctx context.Context, msg EmailMessage) error
func (m *SMTPMailer) RenderChangesRequested(data ResourceDecisionEmailData) (EmailMessage, error)
func (m *SMTPMailer) RenderRejected(data ResourceDecisionEmailData) (EmailMessage, error)
func (m *SMTPMailer) RenderModeratorDigest(data ModeratorDigestEmailData) (EmailMessage, error)
```

Internal helpers:
```go
const defaultSMTPTimeout = 15 * time.Second

func (m *SMTPMailer) baseURL() string
func (m *SMTPMailer) buildRawMIME(msg EmailMessage, boundary string) ([]byte, error)
func (m *SMTPMailer) sendViaDialer(ctx context.Context, rcpt string, raw []byte) error
func sanitizeHeaderValue(v string) string
func formatMailboxHeader(name, addr string) string
func newMIMEBoundary() string
func isPermanentSMTPError(err error) bool
```

## Connections to Other Files
- Configured via `config.SMTPConfig` (`Host`, `Port`, `Username`, `Password`, `FromAddress`, `FromName`, `UseTLS`, `AppBaseURL`) from `services/pkg/config/config.go` (`infra/.env.example`).
- Constructed in `services/worker-notification/cmd/worker/main.go`.
- Invoked by:
  - `services/worker-notification/internal/consumer/event_handler.go` (immediate `changes_requested` / `rejected` email dispatch)
  - `services/worker-notification/internal/scheduler/digest.go` (exponential-backoff retries and daily `moderator_digest` dispatch).
- Consumes `ResourceContext` / `EmailJob` fields hydrated by `services/worker-notification/internal/repository/delivery_repo.go`.
- Deep links in rendered emails point to canonical Next.js routes:
  - `frontend/src/app/contribute/page.tsx` (`/contribute?draft=<ResourceID>`)
  - `frontend/src/app/moderator/page.tsx` (`/moderator`)
  - `frontend/src/app/notifications/page.tsx` (`/notifications`).

## Endpoints / Logic Owned
*(Internal worker transport & template renderer — exposes no HTTP routes directly.)*

- **Template Rendering (`RenderChangesRequested`, `RenderRejected`, `RenderModeratorDigest`)**:
  - Validates `RecipientEmail` via `net/mail.ParseAddress` (`ErrInvalidEmail` if empty/malformed).
  - Executes both `html/template` (context-aware HTML auto-escaping on `RecipientName`, `ResourceTitle`, `CourseCode`, `Reason`, and URLs) and `text/template` (`text/plain` alternative body).
  - Normalizes `base := strings.TrimRight(m.cfg.AppBaseURL, "/")`.
  - `RenderChangesRequested` (`NOTF2`):
    - Subject: `fmt.Sprintf("[NustVerse] Changes requested: %s — %s", sanitizeHeaderValue(data.CourseCode), sanitizeHeaderValue(data.ResourceTitle))`
    - Body includes reviewer `Reason`, action link `<base>/contribute?draft=<ResourceID>`, and notification settings link `<base>/notifications` (`NOTF6`).
  - `RenderRejected` (`NOTF2`):
    - Subject: `fmt.Sprintf("[NustVerse] Submission rejected: %s — %s", sanitizeHeaderValue(data.CourseCode), sanitizeHeaderValue(data.ResourceTitle))`
    - Body includes rejection `Reason`, contribution review/replace link `<base>/contribute?draft=<ResourceID>`, and opt-out link `<base>/notifications`.
  - `RenderModeratorDigest` (`NOTF3`):
    - Subject: `fmt.Sprintf("[NustVerse] Daily moderation queue summary (%s)", data.DigestDate.Format("2006-01-02"))`
    - Body includes `PendingCount`, highlighted `EscalatedCount` (`>72h` items awaiting urgent action), direct queue link `<base>/moderator`, and preferences link `<base>/notifications`.
- **MIME Construction & Header Injection Protection (`buildRawMIME`, `sanitizeHeaderValue`, `formatMailboxHeader`)**:
  - Strips `\r`, `\n`, and `\x00` from `Subject`, `To`, `ToName`, `FromAddress`, and `FromName` before formatting headers, blocking CRLF SMTP header injection.
  - Parses and normalizes `msg.To` and `m.cfg.FromAddress` via `net/mail.ParseAddress`; rejects empty/invalid addresses or empty `Subject` with `ErrInvalidEmail` (wrapped with `ErrPermanentSMTP` so invalid rows never loop).
  - Encodes non-ASCII display names/subjects cleanly (`mime.QEncoding.Encode("utf-8", ...)`) and builds a `multipart/alternative` payload (`MIME-Version: 1.0`, `From`, `To`, `Subject`, `Date` RFC1123Z, `Message-ID`, `Auto-Submitted: auto-generated`, `text/plain; charset=UTF-8`, `text/html; charset=UTF-8`).
- **Context-Aware SMTP Delivery (`Send`, `sendViaDialer`)**:
  - Enforces a bounded context deadline (default `15 * time.Second` if caller `ctx` has no deadline) via `net.Dialer.DialContext` and `conn.SetDeadline(deadline)`.
  - Connection modes:
    - `m.cfg.UseTLS && m.cfg.Port == 465`: dials with `tls.Dialer` (`MinVersion: tls.VersionTLS12`, `ServerName: m.cfg.Host`) for implicit TLS.
    - `m.cfg.UseTLS && m.cfg.Port != 465`: dials TCP, calls `smtp.NewClient`, checks `client.Extension("STARTTLS")`, and upgrades with `client.StartTLS(&tls.Config{ServerName: m.cfg.Host, MinVersion: tls.VersionTLS12})`.
    - `!m.cfg.UseTLS` (local Compose `mailpit:1025` or Supabase Inbucket): plain TCP without STARTTLS.
  - Authenticates via `smtp.PlainAuth("", m.cfg.Username, m.cfg.Password, m.cfg.Host)` only when `m.cfg.Username != ""`.
  - Issues `client.Mail(fromAddr)`, `client.Rcpt(rcptAddr)`, `client.Data()` (writes `raw` and closes writer), and `client.Quit()` (falling back to `client.Close()` on error/cancellation).

## DB Tables & Functions Touched
- None directly (stateless MIME renderer and SMTP transport); outcomes update `public.email_deliveries` via `services/worker-notification/internal/repository/delivery_repo.go`.

## Error Handling
- Classifies `*textproto.Error` with `500 <= Code && Code < 600` and `ErrInvalidEmail` as `ErrPermanentSMTP` (`errors.Is(err, ErrPermanentSMTP)`) so `DigestScheduler` marks terminal failure instead of retrying permanently undeliverable addresses.
- Classifies `4xx` SMTP responses, TCP dial/read timeouts, DNS failures, and TLS handshake errors as transient so `DeliveryRepository.ScheduleEmailRetry` retries with exponential backoff (`1m`, `5m`, `15m`, `45m`).
- Never logs `SMTP_PASS`, `To` recipient email addresses, or raw email bodies (`SEC7`, `SEC8`, `AGENTS.md`); logs only `smtp_host`, `smtp_port`, `smtp_code`, and `duration_ms`.

## Config / Env Vars
- Consumes `config.SMTPConfig` (`services/pkg/config/config.go`, `infra/.env.example`):
  - `SMTP_HOST` (required for `worker-notification`; e.g., `"mailpit"` locally)
  - `SMTP_PORT` (default `587` in config, `1025` for local Compose Mailpit)
  - `SMTP_USER` (optional for unauthenticated local Mailpit)
  - `SMTP_PASS` (optional for unauthenticated local Mailpit)
  - `SMTP_FROM_ADDR` (required; e.g., `"noreply@nustverse.local"`)
  - `SMTP_FROM_NAME` (default `"NustVerse"`)
  - `SMTP_USE_TLS` (default `false` in `local`, `true` in `staging`/`production`)
  - `APP_BASE_URL` (e.g., `"http://127.0.0.1:3000"` locally, `"https://nustverse..."` in production).

## Test Notes
- Unit tests (`smtp_test.go`) using an in-process mock TCP SMTP server (`net.Listen("tcp", "127.0.0.1:0")`):
  - `RenderChangesRequested` and `RenderRejected` escape HTML special characters (`<script>`) in titles/reasons, emit `multipart/alternative` MIME parts, and link to `<AppBaseURL>/contribute?draft=<ResourceID>` and `<AppBaseURL>/notifications`.
  - `RenderModeratorDigest` formats `DigestDate` (`YYYY-MM-DD`), displays `PendingCount` and `EscalatedCount`, and links to `<AppBaseURL>/moderator`.
  - `sanitizeHeaderValue` strips `\r\nBcc: attacker@example.com` injection attempts, and malformed recipient addresses return `errors.Is(err, ErrInvalidEmail)`.
  - Mock SMTP returning `550 5.1.1 User unknown` yields `errors.Is(err, ErrPermanentSMTP)`, whereas `421 4.7.0 Try again later` returns a transient error (`!errors.Is(err, ErrPermanentSMTP)`).
  - Unresponsive mock socket aborts promptly on `ctx` cancellation without hanging until `15s`.
