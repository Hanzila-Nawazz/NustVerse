package scheduler

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/nustverse/nustverse/services/notification-worker/internal/mailer"
	"github.com/nustverse/nustverse/services/notification-worker/internal/repository"
	"github.com/nustverse/nustverse/services/pkg/settings"
)

type fakeRepo struct {
	repository.DeliveryRepository
	res                          repository.ResourceContext
	found                        bool
	loadErr                      error
	modIDs, followers            []uuid.UUID
	inbox                        map[string][]uuid.UUID
	job                          *repository.EmailJob
	jobs                         []repository.EmailJob
	sent, suppressed, terminal   int
	retry                        time.Duration
	pending, escalated, inserted int
	date                         time.Time
	enqueueErr                   error
}

func (r *fakeRepo) LoadResourceContext(context.Context, uuid.UUID) (repository.ResourceContext, bool, error) {
	return r.res, r.found, r.loadErr
}
func (r *fakeRepo) CreateInboxNotifications(_ context.Context, _ uuid.UUID, users []uuid.UUID, kind string) (int64, error) {
	if r.inbox == nil {
		r.inbox = map[string][]uuid.UUID{}
	}
	r.inbox[kind] = users
	return int64(len(users)), nil
}
func (r *fakeRepo) ListScopedModeratorIDs(_ context.Context, _ uuid.UUID, exclude uuid.UUID) ([]uuid.UUID, error) {
	var ids []uuid.UUID
	for _, id := range r.modIDs {
		if id != exclude {
			ids = append(ids, id)
		}
	}
	return ids, nil
}
func (r *fakeRepo) ListCourseFollowerIDs(_ context.Context, _ uuid.UUID, exclude uuid.UUID) ([]uuid.UUID, error) {
	var ids []uuid.UUID
	for _, id := range r.followers {
		if id != exclude {
			ids = append(ids, id)
		}
	}
	return ids, nil
}
func (r *fakeRepo) EnqueueEmailDelivery(context.Context, uuid.UUID, uuid.UUID, string) (*repository.EmailJob, error) {
	j := r.job
	r.job = nil
	return j, r.enqueueErr
}
func (r *fakeRepo) ClaimDueEmailDeliveries(context.Context, int, time.Duration) ([]repository.EmailJob, error) {
	if len(r.jobs) == 0 {
		return nil, nil
	}
	j := r.jobs[0]
	r.jobs = r.jobs[1:]
	return []repository.EmailJob{j}, nil
}
func (r *fakeRepo) MarkEmailSent(context.Context, uuid.UUID) error { r.sent++; return nil }
func (r *fakeRepo) ScheduleEmailRetry(_ context.Context, _ uuid.UUID, d time.Duration, _ string) error {
	r.retry = d
	return nil
}
func (r *fakeRepo) SuppressEmailDelivery(context.Context, uuid.UUID, string) error {
	r.suppressed++
	return nil
}
func (r *fakeRepo) MarkEmailTerminalFailure(context.Context, uuid.UUID, string) error {
	r.terminal++
	return nil
}
func (r *fakeRepo) EnqueueDailyModeratorDigests(_ context.Context, date time.Time) (int, error) {
	r.date = date
	return r.inserted, r.enqueueErr
}
func (r *fakeRepo) LoadModeratorDigestCounts(context.Context, uuid.UUID) (int, int, error) {
	return r.pending, r.escalated, nil
}

type fakeMail struct {
	sendErr, renderErr error
	sends              int
	deliveryID         uuid.UUID
	data               mailer.ResourceDecisionEmailData
}

func (m *fakeMail) Send(_ context.Context, msg mailer.EmailMessage) error {
	m.sends++
	m.deliveryID = msg.DeliveryID
	return m.sendErr
}
func (m *fakeMail) RenderChangesRequested(d mailer.ResourceDecisionEmailData) (mailer.EmailMessage, error) {
	m.data = d
	return mailer.EmailMessage{}, m.renderErr
}
func (m *fakeMail) RenderRejected(d mailer.ResourceDecisionEmailData) (mailer.EmailMessage, error) {
	m.data = d
	return mailer.EmailMessage{}, m.renderErr
}
func (m *fakeMail) RenderModeratorDigest(mailer.ModeratorDigestEmailData) (mailer.EmailMessage, error) {
	return mailer.EmailMessage{}, m.renderErr
}
func fixture() (*fakeRepo, *fakeMail, repository.EmailJob) {
	res := repository.ResourceContext{ResourceID: uuid.New(), UploaderID: uuid.New(), CourseID: uuid.New(), Title: "Synthetic paper", Status: "rejected", UploaderName: "Synthetic user", UploaderEmail: "synthetic@example.test", UploaderEmailEnabled: true}
	job := repository.EmailJob{ID: uuid.New(), UserID: res.UploaderID, EmailEnabled: true, Email: res.UploaderEmail, Kind: "rejected", Attempts: 1, ResourceID: &res.ResourceID}
	return &fakeRepo{res: res, found: true, pending: 3, escalated: 1}, &fakeMail{}, job
}

func TestSchedulerConfigAndTiming(t *testing.T) {
	repo, mail, _ := fixture()
	for _, cfg := range []SchedulerConfig{{DigestHourLocal: 24}, {DigestHourLocal: -1}, {DigestTimezone: "Mars/Olympus"}, {EmailSweepEvery: -1}, {ClaimLease: time.Second}, {MaxEmailAttempts: 6}} {
		if _, e := NewDigestScheduler(repo, mail, cfg, nil); e == nil {
			t.Fatal("invalid config")
		}
	}
	s, e := NewDigestScheduler(repo, mail, SchedulerConfig{DigestHourLocal: 9}, nil)
	if e != nil {
		t.Fatal(e)
	}
	repo.inserted = 1
	before := time.Date(2026, 11, 29, 3, 59, 0, 0, time.UTC)
	if n, e := s.TriggerDailyDigestIfDue(context.Background(), before); e != nil || n != 0 || !repo.date.IsZero() {
		t.Fatal(n, e)
	}
	if n, e := s.TriggerDailyDigestIfDue(context.Background(), before.Add(time.Minute)); e != nil || n != 1 || repo.date.Format("2006-01-02") != "2026-11-29" {
		t.Fatal(n, e, repo.date)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Millisecond)
	defer cancel()
	s.cfg.EmailSweepEvery = time.Millisecond
	s.cfg.DigestCheckEvery = time.Millisecond
	if s.Run(ctx) != nil {
		t.Fatal("cancellation")
	}
	if _, e = NewDigestScheduler(nil, mail, SchedulerConfig{}, nil); e == nil {
		t.Fatal("missing dependency")
	}
}
func TestEmailDispatchOutcomes(t *testing.T) {
	for _, name := range []string{"sent", "retry1", "retry2", "retry3", "retry4", "exhausted", "permanent", "invalid", "opted_out", "removed", "stale", "live_optout", "digest", "empty_digest", "unknown", "render_error", "lookup_error"} {
		t.Run(name, func(t *testing.T) {
			repo, mail, j := fixture()
			switch name {
			case "retry1", "retry2", "retry3", "retry4", "exhausted":
				mail.sendErr = errors.New("temporary")
				switch name {
				case "retry2":
					j.Attempts = 2
				case "retry3":
					j.Attempts = 3
				case "retry4":
					j.Attempts = 4
				case "exhausted":
					j.Attempts = 5
				}
			case "permanent":
				mail.sendErr = mailer.ErrPermanentSMTP
			case "invalid":
				mail.sendErr = mailer.ErrInvalidEmail
			case "opted_out":
				j.EmailEnabled = false
			case "removed":
				j.ResourceID = nil
			case "stale":
				repo.res.Status = "published"
			case "live_optout":
				repo.res.UploaderEmailEnabled = false
			case "digest", "empty_digest":
				j.Kind = "moderator_digest"
				if name == "empty_digest" {
					repo.pending = 0
				}
			case "unknown":
				j.Kind = "bad"
			case "render_error":
				mail.renderErr = mailer.ErrInvalidEmail
			case "lookup_error":
				repo.loadErr = errors.New("database unavailable")
			}
			repo.jobs = []repository.EmailJob{j}
			s, e := NewDigestScheduler(repo, mail, SchedulerConfig{}, nil)
			if e != nil {
				t.Fatal(e)
			}
			n, e := s.SweepPendingEmails(context.Background())
			if e != nil {
				t.Fatal(e)
			}
			switch name {
			case "sent", "digest":
				if n != 1 || repo.sent != 1 || mail.deliveryID != j.ID {
					t.Fatal("delivery missing")
				}
			case "retry1", "retry2", "retry3", "retry4", "lookup_error":
				if repo.retry == 0 {
					t.Fatal("retry missing")
				}
			case "opted_out", "removed", "stale", "live_optout", "empty_digest":
				if repo.suppressed != 1 || mail.sends != 0 {
					t.Fatal("not suppressed")
				}
			default:
				if repo.terminal != 1 {
					t.Fatal("not terminal")
				}
			}
		})
	}
	if emailRetryBackoff(1) != time.Minute || emailRetryBackoff(2) != 5*time.Minute || emailRetryBackoff(3) != 15*time.Minute || emailRetryBackoff(4) != 45*time.Minute {
		t.Fatal("wrong backoff")
	}
}

func TestReducedEmailAttemptLimit(t *testing.T) {
	repo, mail, j := fixture()
	j.Attempts = 2
	repo.jobs = []repository.EmailJob{j}
	s, e := NewDigestScheduler(repo, mail, SchedulerConfig{MaxEmailAttempts: 1}, nil)
	if e != nil {
		t.Fatal(e)
	}
	if n, e := s.SweepPendingEmails(context.Background()); e != nil || n != 0 || mail.sends != 0 || repo.terminal != 1 {
		t.Fatal(n, e, mail.sends, repo.terminal)
	}
}

func TestEditableTemplateEscapesContentAndExpandsOnce(t *testing.T) {
	msg := applyTemplate(mailer.EmailMessage{}, "Decision for {{name}}", "{{reason}} <hr>",
		"{{name}}", "Student\r\nBcc: nobody", "{{reason}}", "Review {{name}} & <script>")
	if msg.Subject != "Decision for Student Bcc: nobody" || msg.TextBody != "Review {{name}} & <script> <hr>" {
		t.Fatalf("unexpected rendering: %#v", msg)
	}
	if msg.HTMLBody != "<p>Review {{name}} &amp; &lt;script&gt; &lt;hr&gt;</p>" {
		t.Fatalf("unescaped HTML: %s", msg.HTMLBody)
	}
}

type queryPolicy string

func (p *queryPolicy) QueryRow(context.Context, string, ...any) pgx.Row { return p }
func (p *queryPolicy) Scan(dest ...any) error {
	*(dest[0].(*[]byte)) = []byte(*p)
	return nil
}

func TestLiveDigestTimeAndEmailToggle(t *testing.T) {
	repo, mail, job := fixture()
	s, err := NewDigestScheduler(repo, mail, SchedulerConfig{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	row := queryPolicy(`{"notifications.digest_email":true,"notifications.digest_hour":16,"notifications.digest_minute":30,"notifications.digest_timezone":"Asia/Karachi","notifications.email_attempts":2}`)
	s.Policies = settings.NewCache[settings.NotificationPolicy](&row, "notifications")
	ctx := context.Background()
	now := time.Date(2026, 12, 6, 11, 29, 0, 0, time.UTC)
	repo.inserted = 1
	if n, e := s.TriggerDailyDigestIfDue(ctx, now); e != nil || n != 0 || !repo.date.IsZero() {
		t.Fatal(n, e)
	}
	if n, e := s.TriggerDailyDigestIfDue(ctx, now.Add(time.Minute)); e != nil || n != 1 || repo.date.Format(time.DateOnly) != "2026-12-06" {
		t.Fatal(n, e, repo.date)
	}
	if sent, e := s.DispatchEmailJob(ctx, job); e != nil || sent || repo.suppressed != 1 || mail.sends != 0 {
		t.Fatal(sent, e, repo.suppressed, mail.sends)
	}
	row = `{"notifications.digest_email":false,"notifications.digest_timezone":"Asia/Karachi"}`
	s.Policies.Invalidate()
	if n, e := s.TriggerDailyDigestIfDue(ctx, now.Add(time.Hour)); e != nil || n != 0 {
		t.Fatal(n, e)
	}
}
