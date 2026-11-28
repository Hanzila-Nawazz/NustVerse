package mailer

import (
	"bufio"
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/mail"
	"net/textproto"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/nustverse/nustverse/services/pkg/config"
)

func testMailer() *SMTPMailer {
	return NewSMTPMailer(config.SMTPConfig{Host: "127.0.0.1", Port: 1025, FromAddress: "sender@example.test", FromName: "NustVerse"}, nil)
}
func TestEscapedTemplatesAndStableMIME(t *testing.T) {
	m := testMailer()
	d := ResourceDecisionEmailData{RecipientEmail: "recipient@example.test", RecipientName: "Synthetic student", ResourceID: uuid.New(), ResourceTitle: "<script>alert(1)</script>", CourseCode: "CS-330", Reason: "<b>reason</b>"}
	for _, render := range []func(ResourceDecisionEmailData) (EmailMessage, error){m.RenderRejected, m.RenderChangesRequested} {
		msg, e := render(d)
		if e != nil || strings.Contains(msg.HTMLBody, "<script>") || !strings.Contains(msg.HTMLBody, "&lt;script&gt;") || !strings.Contains(msg.TextBody, d.ResourceID.String()) || strings.Contains(msg.HTMLBody, "href=") {
			t.Fatal(msg, e)
		}
		msg.DeliveryID = uuid.New()
		b, e := m.messageBytes(msg)
		if e != nil {
			t.Fatal(e)
		}
		r, e := mail.ReadMessage(strings.NewReader(string(b)))
		if e != nil {
			t.Fatal(e)
		}
		if r.Header.Get("Message-ID") != "<"+msg.DeliveryID.String()+"@example.test>" {
			t.Fatal("unstable id")
		}
		kind, p, e := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if e != nil || kind != "multipart/alternative" {
			t.Fatal(kind, e)
		}
		parts := multipart.NewReader(r.Body, p["boundary"])
		for i := 0; i < 2; i++ {
			part, e := parts.NextPart()
			if e != nil {
				t.Fatal(e)
			}
			body, e := io.ReadAll(part)
			if e != nil || len(body) == 0 {
				t.Fatal("missing body")
			}
		}
	}
	digest, e := m.RenderModeratorDigest(ModeratorDigestEmailData{RecipientEmail: d.RecipientEmail, DigestDate: time.Now(), PendingCount: 3, EscalatedCount: 1})
	if e != nil || !strings.Contains(digest.TextBody, "3 pending, 1 escalated") {
		t.Fatal(digest, e)
	}
	d.RecipientEmail = "a@example.test\r\nBcc: victim@example.test"
	if _, e = m.RenderRejected(d); !errors.Is(e, ErrInvalidEmail) {
		t.Fatal(e)
	}
}
func TestHeaderRejection(t *testing.T) {
	m := testMailer()
	for _, field := range []string{"to", "name", "subject", "sender", "from_name", "missing_id"} {
		t.Run(field, func(t *testing.T) {
			m := testMailer()
			msg := EmailMessage{DeliveryID: uuid.New(), To: "recipient@example.test", Subject: "Subject"}
			switch field {
			case "to":
				msg.To = "invalid"
			case "name":
				msg.ToName = "a\r\nBcc:x"
			case "subject":
				msg.Subject = "a\nInjected: x"
			case "sender":
				m.cfg.FromAddress = "bad"
			case "from_name":
				m.cfg.FromName = "bad\r\nx"
			case "missing_id":
				msg.DeliveryID = uuid.Nil
			}
			if e := m.Send(context.Background(), msg); !errors.Is(e, ErrInvalidEmail) {
				t.Fatal(e)
			}
		})
	}
	if _, e := m.RenderModeratorDigest(ModeratorDigestEmailData{RecipientEmail: "x@example.test", PendingCount: 0, EscalatedCount: 1}); e == nil {
		t.Fatal("bad counts")
	}
	if !errors.Is(classify(&textproto.Error{Code: 550, Msg: "synthetic"}), ErrPermanentSMTP) || errors.Is(classify(&textproto.Error{Code: 450, Msg: "synthetic"}), ErrPermanentSMTP) {
		t.Fatal("SMTP classification")
	}
}
func smtpServer(t *testing.T, rcptCode string, hang bool) (string, <-chan string) {
	t.Helper()
	l, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	data := make(chan string, 1)
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer close(data)
		conn, e := l.Accept()
		if e != nil {
			return
		}
		defer conn.Close()
		io.WriteString(conn, "220 localhost ESMTP\r\n")
		r := bufio.NewReader(conn)
		for {
			line, e := r.ReadString('\n')
			if e != nil {
				return
			}
			switch {
			case strings.HasPrefix(line, "EHLO"), strings.HasPrefix(line, "HELO"):
				io.WriteString(conn, "250 localhost\r\n")
			case strings.HasPrefix(line, "MAIL"):
				io.WriteString(conn, "250 OK\r\n")
			case strings.HasPrefix(line, "RCPT"):
				io.WriteString(conn, rcptCode+" synthetic reply\r\n")
			case strings.HasPrefix(line, "DATA"):
				if hang {
					io.Copy(io.Discard, r)
					return
				}
				io.WriteString(conn, "354 continue\r\n")
				var b strings.Builder
				for {
					line, e = r.ReadString('\n')
					if e != nil {
						return
					}
					if line == ".\r\n" {
						break
					}
					b.WriteString(line)
				}
				data <- b.String()
				io.WriteString(conn, "250 accepted\r\n")
			case strings.HasPrefix(line, "QUIT"):
				io.WriteString(conn, "221 bye\r\n")
				return
			default:
				io.WriteString(conn, "250 OK\r\n")
			}
		}
	}()
	t.Cleanup(func() {
		l.Close()
		select {
		case <-done:
		case <-time.After(time.Second):
			t.Error("SMTP server leaked")
		}
	})
	return l.Addr().String(), data
}
func TestSMTPTransport(t *testing.T) {
	for _, code := range []string{"250", "550", "450"} {
		t.Run(code, func(t *testing.T) {
			addr, data := smtpServer(t, code, false)
			m := testMailer()
			m.dial = func(ctx context.Context, network, _ string) (net.Conn, error) {
				return (&net.Dialer{}).DialContext(ctx, network, addr)
			}
			msg := EmailMessage{DeliveryID: uuid.New(), To: "recipient@example.test", Subject: "Synthetic notification", TextBody: "hello", HTMLBody: "<p>hello</p>"}
			e := m.Send(context.Background(), msg)
			if code == "250" {
				if e != nil {
					t.Fatal(e)
				}
				if body := <-data; !strings.Contains(body, "Message-ID: <"+msg.DeliveryID.String()) {
					t.Fatal(body)
				}
			} else if code == "550" {
				if !errors.Is(e, ErrPermanentSMTP) {
					t.Fatal(e)
				}
			} else if e == nil || errors.Is(e, ErrPermanentSMTP) {
				t.Fatal(e)
			}
		})
	}
	t.Run("require TLS", func(t *testing.T) {
		addr, _ := smtpServer(t, "250", false)
		m := testMailer()
		m.cfg.UseTLS = true
		m.dial = func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, network, addr)
		}
		if e := m.Send(context.Background(), EmailMessage{DeliveryID: uuid.New(), To: "recipient@example.test", Subject: "subject"}); e == nil {
			t.Fatal("downgraded STARTTLS")
		}
	})
	t.Run("cancel", func(t *testing.T) {
		addr, _ := smtpServer(t, "250", true)
		m := testMailer()
		m.dial = func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, network, addr)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
		defer cancel()
		if e := m.Send(ctx, EmailMessage{DeliveryID: uuid.New(), To: "recipient@example.test", Subject: "subject"}); e == nil {
			t.Fatal("ignored cancel")
		}
	})
	m := testMailer()
	m.cfg.Host = "external.example.test"
	if e := m.Send(context.Background(), EmailMessage{DeliveryID: uuid.New(), To: "recipient@example.test", Subject: "subject"}); !errors.Is(e, ErrInvalidEmail) {
		t.Fatal("insecure external SMTP allowed")
	}
}
