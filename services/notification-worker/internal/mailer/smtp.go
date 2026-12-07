// Package mailer renders escaped notification mail and provides bounded SMTP transport.
package mailer

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"html/template"
	"log/slog"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/nustverse/nustverse/services/pkg/config"
)

type EmailMessage struct {
	DeliveryID                              uuid.UUID
	To, ToName, Subject, TextBody, HTMLBody string
}
type Mailer interface {
	Send(context.Context, EmailMessage) error
	RenderChangesRequested(ResourceDecisionEmailData) (EmailMessage, error)
	RenderRejected(ResourceDecisionEmailData) (EmailMessage, error)
	RenderModeratorDigest(ModeratorDigestEmailData) (EmailMessage, error)
}
type ResourceDecisionEmailData struct {
	RecipientEmail, RecipientName     string
	ResourceID                        uuid.UUID
	ResourceTitle, CourseCode, Reason string
}
type ModeratorDigestEmailData struct {
	RecipientEmail, RecipientName string
	DigestDate                    time.Time
	PendingCount, EscalatedCount  int
}
type SMTPMailer struct {
	cfg    config.SMTPConfig
	logger *slog.Logger
	dial   func(context.Context, string, string) (net.Conn, error)
}

var ErrPermanentSMTP = errors.New("permanent smtp rejection")
var ErrInvalidEmail = errors.New("invalid email message")

func NewSMTPMailer(cfg config.SMTPConfig, l *slog.Logger) *SMTPMailer {
	if l == nil {
		l = slog.Default()
	}
	return &SMTPMailer{cfg: cfg, logger: l, dial: (&net.Dialer{Timeout: 5 * time.Second}).DialContext}
}
func validMailbox(s string) bool {
	if strings.ContainsAny(s, "\r\n") {
		return false
	}
	a, e := mail.ParseAddress(s)
	return e == nil && a.Address == s
}
func safeHeader(s string) bool { return !strings.ContainsAny(s, "\r\n\x00") }
func (m *SMTPMailer) renderDecision(d ResourceDecisionEmailData, status string) (EmailMessage, error) {
	if !validMailbox(d.RecipientEmail) || !safeHeader(d.RecipientName) || d.ResourceID == uuid.Nil {
		return EmailMessage{}, ErrInvalidEmail
	}
	subject := "Resource " + status
	text := fmt.Sprintf("Hello %s,\n\nYour resource %s (%s, %s) was %s.\nReason: %s\n\nUse your NustVerse client to review the decision.\n", d.RecipientName, d.ResourceTitle, d.ResourceID, d.CourseCode, status, d.Reason)
	t := template.Must(template.New("decision").Parse(`<p>Hello {{.Name}},</p><p>Your resource <strong>{{.Title}}</strong> ({{.ID}}, {{.Course}}) was {{.Status}}.</p><p>Reason: {{.Reason}}</p><p>Use your NustVerse client to review the decision.</p>`))
	var b bytes.Buffer
	e := t.Execute(&b, map[string]any{"Name": d.RecipientName, "Title": d.ResourceTitle, "ID": d.ResourceID, "Course": d.CourseCode, "Status": status, "Reason": d.Reason})
	if e != nil {
		return EmailMessage{}, e
	}
	return EmailMessage{To: d.RecipientEmail, ToName: d.RecipientName, Subject: subject, TextBody: text, HTMLBody: b.String()}, nil
}
func (m *SMTPMailer) RenderChangesRequested(d ResourceDecisionEmailData) (EmailMessage, error) {
	return m.renderDecision(d, "changes requested")
}
func (m *SMTPMailer) RenderRejected(d ResourceDecisionEmailData) (EmailMessage, error) {
	return m.renderDecision(d, "rejected")
}
func (m *SMTPMailer) RenderModeratorDigest(d ModeratorDigestEmailData) (EmailMessage, error) {
	if !validMailbox(d.RecipientEmail) || !safeHeader(d.RecipientName) || d.PendingCount < 0 || d.EscalatedCount < 0 || d.EscalatedCount > d.PendingCount {
		return EmailMessage{}, ErrInvalidEmail
	}
	text := fmt.Sprintf("Moderator summary for %s: %d pending, %d escalated. Use your NustVerse client to review the queue.", d.DigestDate.Format("2006-01-02"), d.PendingCount, d.EscalatedCount)
	return EmailMessage{To: d.RecipientEmail, ToName: d.RecipientName, Subject: "NustVerse moderator summary", TextBody: text, HTMLBody: "<p>" + template.HTMLEscapeString(text) + "</p>"}, nil
}
func (m *SMTPMailer) messageBytes(msg EmailMessage) ([]byte, error) {
	if !validMailbox(msg.To) || !validMailbox(m.cfg.FromAddress) || !safeHeader(msg.ToName) || !safeHeader(m.cfg.FromName) || !safeHeader(msg.Subject) || msg.Subject == "" || msg.DeliveryID == uuid.Nil {
		return nil, ErrInvalidEmail
	}
	var body bytes.Buffer
	parts := multipart.NewWriter(&body)
	for _, part := range []struct{ kind, text string }{{"text/plain", msg.TextBody}, {"text/html", msg.HTMLBody}} {
		h := textproto.MIMEHeader{}
		h.Set("Content-Type", part.kind+`; charset="UTF-8"`)
		h.Set("Content-Transfer-Encoding", "quoted-printable")
		w, e := parts.CreatePart(h)
		if e != nil {
			return nil, e
		}
		qp := quotedprintable.NewWriter(w)
		if _, e = qp.Write([]byte(part.text)); e != nil {
			return nil, e
		}
		if e = qp.Close(); e != nil {
			return nil, e
		}
	}
	if e := parts.Close(); e != nil {
		return nil, e
	}
	from := (&mail.Address{Name: m.cfg.FromName, Address: m.cfg.FromAddress}).String()
	to := (&mail.Address{Name: msg.ToName, Address: msg.To}).String()
	_, domain, _ := strings.Cut(m.cfg.FromAddress, "@")
	headers := fmt.Sprintf("From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMessage-ID: <%s@%s>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=%q\r\n\r\n", from, to, mime.QEncoding.Encode("UTF-8", msg.Subject), time.Now().Format(time.RFC1123Z), msg.DeliveryID, domain, parts.Boundary())
	return append([]byte(headers), body.Bytes()...), nil
}
func classify(err error) error {
	if err == nil {
		return nil
	}
	var p *textproto.Error
	if errors.As(err, &p) && p.Code >= 500 {
		return ErrPermanentSMTP
	}
	return errors.New("SMTP temporarily unavailable")
}
func (m *SMTPMailer) Send(ctx context.Context, msg EmailMessage) error {
	data, e := m.messageBytes(msg)
	if e != nil {
		return e
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	cfg := m.cfg
	if !cfg.UseTLS {
		ip := net.ParseIP(cfg.Host)
		if cfg.Port != 1025 || !(cfg.Host == "localhost" || cfg.Host == "mailpit" || ip != nil && ip.IsLoopback()) || cfg.Username != "" || cfg.Password != "" {
			return ErrInvalidEmail
		}
	}
	work, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	addr := net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
	conn, e := m.dial(work, "tcp", addr)
	if e != nil {
		return classify(e)
	}
	defer conn.Close()
	baseConn := conn
	stop := context.AfterFunc(work, func() { _ = baseConn.Close() })
	defer stop()
	deadline, _ := work.Deadline()
	_ = conn.SetDeadline(deadline)
	tlsCfg := &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12}
	if cfg.UseTLS && cfg.Port == 465 {
		secure := tls.Client(conn, tlsCfg)
		if e = secure.HandshakeContext(work); e != nil {
			return classify(e)
		}
		conn = secure
	}
	client, e := smtp.NewClient(conn, cfg.Host)
	if e != nil {
		return classify(e)
	}
	defer client.Close()
	if cfg.UseTLS && cfg.Port != 465 {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return errors.New("SMTP requires STARTTLS")
		}
		if e = client.StartTLS(tlsCfg); e != nil {
			return classify(e)
		}
	}
	if cfg.Username != "" {
		if !cfg.UseTLS {
			return ErrInvalidEmail
		}
		if e = client.Auth(smtp.PlainAuth("", cfg.Username, cfg.Password, cfg.Host)); e != nil {
			return classify(e)
		}
	}
	if e = client.Mail(cfg.FromAddress); e != nil {
		return classify(e)
	}
	if e = client.Rcpt(msg.To); e != nil {
		return classify(e)
	}
	w, e := client.Data()
	if e != nil {
		return classify(e)
	}
	if _, e = w.Write(data); e != nil {
		return classify(e)
	}
	if e = w.Close(); e != nil {
		return classify(e)
	}
	// DATA acceptance is authoritative. QUIT failure must not manufacture a failed send.
	_ = client.Quit()
	return nil
}
