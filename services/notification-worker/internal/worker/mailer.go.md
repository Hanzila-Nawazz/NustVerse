# `services/notification-worker/internal/worker/mailer.go`

## Purpose
SMTP email sender and MIME template renderer for the NustVerse asynchronous notification worker (`NOTF2`, `NOTF3`, `NOTF6`, `SEC7`, `SEC8`). Renders auto-escaped HTML and plain-text emails for uploader `changes_requested` / `rejected` moderation decisions and daily moderator queue digests, sanitizes RFC 5322 headers against CRLF injection, supports implicit TLS (`465`), STARTTLS (`587`), and unauthenticated local Mailpit dev SMTP (`127.0.0.1:54324`), and classifies permanent `5xx` SMTP bounces versus transient retryable errors.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/worker-notification/internal/mailer/smtp.go`**:
  - Per `blueprint/CHECKLIST.md`, `services/notification-worker/go.mod.md`, `services/notification-worker/Dockerfile.md`, and `services/notification-worker/cmd/main.go.md`, the notification worker's SMTP mailer was consolidated into **`services/worker-notification/internal/mailer/smtp.go`** (`package mailer`, `SMTPMailer`). If `services/notification-worker/internal/worker/mailer.go` is retained during module consolidation, it MUST implement this exact contract (exposing `Mailer` / `SMTPMailer` + `NewMailer` alias) rather than the earlier `gomail` draft.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Removes `gopkg.in/gomail.v2` (`services/notification-worker/go.mod.md`)**: Replaces abandoned `gomail.v2` with Go stdlib `net/smtp`, `crypto/tls`, `html/template`, `mime`, and `net/textproto`, eliminating external SMTP library dependencies.
  2. **Aligns email types strictly with `public.email_deliveries` (`20261125000600_create_notifications.sql`, `NOTF2`, `NOTF3`)**: The database constraint restricts email deliveries to **`'changes_requested' | 'rejected' | 'moderator_digest'`**. Routine resource state changes (`NOTF1`) and followed-course publications (`NOTF4`) write in-app `public.notifications` inbox rows only — removes the non-existent `state_changed.html` and `new_resource.html` email templates.
  3. **Uses embedded Go templates (no runtime filesystem template reads)**: `services/notification-worker/Dockerfile` builds a minimal `alpine:3.21` image containing only `/usr/local/bin/worker-notification` (no external `templates/` directory mounted at runtime); HTML and plain-text templates are compiled into Go `html/template` and `text/template` constants at startup/init.
  4. **Uses `config.SMTPConfig` & `log/slog` (`config.go.md`, `logging.go.md`)**: Replaces `cfg config.Config` with `cfg config.SMTPConfig` (`Host`, `Port`, `Username`, `Password`, `FromAddress`, `FromName`, `UseTLS`, `AppBaseURL`) and `*slog.Logger` — never logging `SMTP_PASS` or raw recipient email addresses (`SEC7`, `SEC8`).
  5. **Separates `Render*` + `Send` & classifies `ErrPermanentSMTP` vs transient errors**: `Send(ctx, EmailMessage)` and typed `RenderChangesRequested` / `RenderRejected` / `RenderModeratorDigest` methods let `consumer.go` / `EventHandler` and `DigestScheduler` persist durable retry state in `public.email_deliveries` (`ScheduleEmailRetry` vs `MarkEmailTerminalFailure`) rather than blindly NATS-`Nak`ing permanent `550` bounces or duplicating inbox rows.

## Imports
- `bytes`
- `context`
- `crypto/tls`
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
- `text/template` *(aliased `texttmpl`)*
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package worker

type EmailMessage struct {
	To       string
	ToName   string
	Subject  string
	TextBody string
	HTMLBody string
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

type MailerInterface interface {
	Send(ctx context.Context, msg EmailMessage) error
	RenderChangesRequested(data ResourceDecisionEmailData) (EmailMessage, error)
	RenderRejected(data ResourceDecisionEmailData) (EmailMessage, error)
	RenderModeratorDigest(data ModeratorDigestEmailData) (EmailMessage, error)
}

type Mailer struct {
	cfg    config.SMTPConfig
	logger *slog.Logger
}

var (
	ErrPermanentSMTP = errors.New("permanent smtp rejection")
	ErrInvalidEmail  = errors.New("invalid email message")
)

func NewMailer(cfg config.SMTPConfig, logger *slog.Logger) *Mailer
func (m *Mailer) Send(ctx context.Context, msg EmailMessage) error
func (m *Mailer) RenderChangesRequested(data ResourceDecisionEmailData) (EmailMessage, error)
func (m *Mailer) RenderRejected(data ResourceDecisionEmailData) (EmailMessage, error)
func (m *Mailer) RenderModeratorDigest(data ModeratorDigestEmailData) (EmailMessage, error)
```

Internal helpers:
```go
func (m *Mailer) buildRawMIME(msg EmailMessage, boundary string) ([]byte, error)
func (m *Mailer) sendViaDialer(ctx context.Context, rcptAddr string, raw []byte) error
func sanitizeHeaderValue(v string) string
func isPermanentSMTPError(err error) bool
```

## Connections to Other Files
- Canonical equivalent lives in `services/worker-notification/internal/mailer/smtp.go` (`package mailer`, `SMTPMailer`).
- Configured via `config.SMTPConfig` (`Host`, `Port`, `Username`, `Password`, `FromAddress`, `FromName`, `UseTLS`, `AppBaseURL`) from `services/pkg/config/config.go` (bridged by `services/notification-worker/internal/config/config.go`).
- Constructed in `services/notification-worker/cmd/main.go` (and `services/worker-notification/cmd/worker/main.go`).
- Invoked by:
  - `services/notification-worker/internal/worker/consumer.go` (`services/worker-notification/internal/consumer/event_handler.go`) for immediate `changes_requested` / `rejected` email sends (`NOTF2`)
  - `services/worker-notification/internal/worker/inbox.go` / `services/worker-notification/internal/repository/delivery_repo.go` + `services/worker-notification/internal/scheduler/digest.go` for email retry sweeps and daily `09:00 Asia/Karachi` moderator digest delivery (`NOTF3`).
- Action and preference deep-links inside email templates target frontend routes `frontend/src/app/contribute/page.tsx`, `frontend/src/app/resources/[id]/page.tsx`, `frontend/src/app/moderator/page.tsx`, and `frontend/src/app/notifications/page.tsx`.

## Endpoints / Logic Owned
*(Background email transport module — exposes no HTTP routes.)*
- **Template Rendering (`RenderChangesRequested`, `RenderRejected`, `RenderModeratorDigest`)**:
  - Compiles templates at package init with `html/template` (auto-escaping `ResourceTitle`, `CourseCode`, `Reason`, `RecipientName`) and `text/template` for accessible plain-text fallback.
  - **`changes_requested` (`NOTF2`)**:
    - Subject: `"[NustVerse] Changes requested: <CourseCode> — <ResourceTitle>"`
    - Content: reviewer `Reason`, edit/re-upload link `<AppBaseURL>/contribute?draft=<ResourceID>`, and notification opt-out link `<AppBaseURL>/notifications`.
  - **`rejected` (`NOTF2`)**:
    - Subject: `"[NustVerse] Submission rejected: <CourseCode> — <ResourceTitle>"`
    - Content: reviewer `Reason`, contribution link `<AppBaseURL>/contribute?draft=<ResourceID>`, and opt-out link `<AppBaseURL>/notifications`.
  - **`moderator_digest` (`NOTF3`)**:
    - Subject: `"[NustVerse] Daily moderation queue summary (<YYYY-MM-DD>)"`
    - Content: `PendingCount`, highlighted `EscalatedCount` (`>72h` items requiring admin escalation attention), and queue link `<AppBaseURL>/moderator`.
- **MIME Serialization & Header Injection Defense (`buildRawMIME`, `sanitizeHeaderValue`)**:
  - Validates `To` via `net/mail.ParseAddress`, rejects empty `Subject` or invalid addresses with `fmt.Errorf("%w: ...", ErrInvalidEmail)` (wrapped as permanent).
  - Strips `\r` and `\n` from `Subject`, `To`, `ToName`, and `FromName`, and RFC 2047-encodes non-ASCII header words via `mime.BEncoding.Encode("UTF-8", ...)`.
  - Formats `multipart/alternative` payload with `text/plain; charset=UTF-8` and `text/html; charset=UTF-8` parts, `Date` (`time.RFC1123Z`), `MIME-Version: 1.0`, and unique `Message-ID`.
- **Context-Aware SMTP Transport (`Send`, `sendViaDialer`)**:
  - Bounds execution with `ctx` deadline (default `15 * time.Second` if caller provides no deadline) via `net.Dialer.DialContext` and `conn.SetDeadline`.
  - Transport selection:
    - `m.cfg.UseTLS && m.cfg.Port == 465`: implicit TLS dial via `tls.Dialer{Config: &tls.Config{ServerName: m.cfg.Host, MinVersion: tls.VersionTLS12}}`.
    - `m.cfg.UseTLS && m.cfg.Port != 465`: plain TCP dial -> `EHLO` -> `client.StartTLS(&tls.Config{ServerName: m.cfg.Host, MinVersion: tls.VersionTLS12})`.
    - `!m.cfg.UseTLS`: plain TCP without TLS (local Mailpit/Inbucket testing on `127.0.0.1:54324`).
  - Authenticates via `smtp.PlainAuth("", m.cfg.Username, m.cfg.Password, m.cfg.Host)` only when `m.cfg.Username != ""`.
  - Executes `Mail(fromAddr)`, `Rcpt(rcptAddr)`, `Data()` write/close, and `Quit()`.

## DB Tables & Columns Touched
- None directly (stateless renderer and SMTP client). Upstream callers persist delivery status into `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`) and read `public.notification_preferences` (`email_enabled`) in `supabase/migrations/20261125000600_create_notifications.sql`.

## Error Handling
- Classifies `ErrInvalidEmail` and `*textproto.Error` with `500 <= Code < 600` using `ErrPermanentSMTP` so `DigestScheduler` marks the row terminally failed (`MarkEmailTerminalFailure`) instead of retrying forever.
- Classifies `4xx` SMTP responses, TCP connection refusals, DNS failures, and context deadlines as transient errors so callers record `ScheduleEmailRetry` with exponential backoff (`1m`, `5m`, `15m`, `45m`, max `5` attempts).
- Logs structured metadata (`host`, `port`, `duration_ms`, `smtp_code`) without ever logging `SMTP_PASS`, recipient email addresses, or email body contents (`SEC7`, `SEC8`).

## Config / Env Vars
- Consumes `config.SMTPConfig` (`services/pkg/config/config.go`, `services/notification-worker/internal/config/config.go`):
  - `SMTP_HOST` (required)
  - `SMTP_PORT` (default `587`)
  - `SMTP_USER` (fallback `SMTP_USERNAME`)
  - `SMTP_PASS` (fallback `SMTP_PASSWORD`; required in `staging`/`production`, optional for local Mailpit)
  - `SMTP_FROM_ADDR` (fallback `SMTP_FROM`, default `noreply@nustverse.local`)
  - `SMTP_FROM_NAME` (default `NustVerse`)
  - `SMTP_USE_TLS` (default `true` in `staging`/`production`, `false` in `local`)
  - `APP_BASE_URL` (used for `/contribute`, `/resources/{id}`, `/moderator`, `/notifications` links)

## Test Notes
- Unit tests (`mailer_test.go` using an in-process `net.Listen("tcp", "127.0.0.1:0")` mock SMTP server):
  - `RenderChangesRequested`, `RenderRejected`, and `RenderModeratorDigest` auto-escape `<script>` tags inside `ResourceTitle` and `Reason` (`html/template`) and produce valid `multipart/alternative` MIME boundaries.
  - `sanitizeHeaderValue` strips `\r\nBcc: evil@example.com` from `Subject` and `ToName`.
  - `Send` maps `550 5.1.1 Mailbox unavailable` to `errors.Is(err, ErrPermanentSMTP)`, while `421 Try again later` returns a transient error.
  - Cancelled `ctx` aborts a stalled mock SMTP socket within the deadline without hanging.
