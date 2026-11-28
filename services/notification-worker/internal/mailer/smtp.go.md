# `services/notification-worker/internal/mailer/smtp.go`

## Purpose, imports and exports
SMTP transport and escaped text/HTML templates for NOTF2/3/6, SEC7/8. Import net/smtp, crypto/tls,
net/mail, net/textproto, mime, html/template, text/template, context, time, crypto/rand, config and uuid.

```go
package mailer

type EmailMessage struct {
 DeliveryID uuid.UUID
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

Validate recipient/sender and CR/LF header injection, escape title/reason, multipart/alternative, random
boundary. TLS465 or STARTTLS587 with certificate verification; AUTH only over TLS outside local. Mailpit
1025 unauthenticated is allowed only in local mode. Send deadline15s and cancellation closes sockets.
Changes/rejection emails include resource UUID/title/course/reason and instructions to use a future client;
digest includes date/pending/escalated counts. No UI routes or invented working action links in backend-only
phase. Email opt-out is enforced before dispatch via notification_preferences, including pending retries.
Permanent5xx returns ErrPermanentSMTP, malformed mailbox/header ErrInvalidEmail, transient network/4xx
retryable. SMTP acknowledgement then DB crash can cause repeat mail: use stable Message-ID derived from
email_deliveries.id by adding DeliveryID uuid.UUID to EmailMessage, all dispatch callers set it. Do not claim
exactly-once SMTP; DB unique delivery keys suppress routine duplicates but cannot solve ambiguous acceptance.
Tests smtp_test.go: local fake SMTP, STARTTLS enforcement, cancellation, header injection, escaped templates,
permanent/transient classification, synthetic recipients, stable Message-ID and no dead UI links.

## Transport implementation details
DeliveryID is required by Send. Plaintext unauthenticated SMTP is restricted to loopback, localhost or mailpit
on port 1025, with local APP_ENV enforced by config.Load. Tests inject only the dial boundary to use random
loopback ports. TLS uses certificate verification; missing STARTTLS fails closed. Context cancellation closes
the underlying socket. SMTP errors are classified without persisting server messages or email addresses.
DATA acceptance is success even if QUIT fails. MIME text and HTML parts use quoted-printable encoding.
