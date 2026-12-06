// Package scheduler retries durable deliveries and schedules moderator digests.
package scheduler

import (
	"context"
	"errors"
	"html/template"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/nustverse/nustverse/services/notification-worker/internal/mailer"
	"github.com/nustverse/nustverse/services/notification-worker/internal/repository"
	"github.com/nustverse/nustverse/services/pkg/settings"
)

type SchedulerConfig struct {
	EmailSweepEvery, DigestCheckEvery time.Duration
	DigestHourLocal                   int
	DigestTimezone                    string
	MaxEmailAttempts, SweepBatchSize  int
	ClaimLease                        time.Duration
}
type DigestScheduler struct {
	repo     repository.DeliveryRepository
	mailer   mailer.Mailer
	cfg      SchedulerConfig
	loc      *time.Location
	logger   *slog.Logger
	Policies *settings.Cache[settings.NotificationPolicy]
}

const (
	defaultSMTPDispatchTimeout = 15 * time.Second
	maxBatchesPerSweep         = 20
)

var errSuppressDelivery = errors.New("suppress email delivery")

func applySchedulerDefaults(c SchedulerConfig) (SchedulerConfig, error) {
	if c.EmailSweepEvery == 0 {
		c.EmailSweepEvery = 30 * time.Second
	}
	if c.DigestCheckEvery == 0 {
		c.DigestCheckEvery = time.Minute
	}
	if c.DigestTimezone == "" {
		c.DigestTimezone = "Asia/Karachi"
	}
	if c.MaxEmailAttempts == 0 {
		c.MaxEmailAttempts = 5
	}
	if c.SweepBatchSize == 0 {
		c.SweepBatchSize = 50
	}
	if c.ClaimLease == 0 {
		c.ClaimLease = time.Minute
	}
	if c.DigestHourLocal < 0 || c.DigestHourLocal > 23 || c.EmailSweepEvery <= 0 || c.DigestCheckEvery <= 0 || c.MaxEmailAttempts < 1 || c.MaxEmailAttempts > 5 || c.SweepBatchSize < 1 || c.SweepBatchSize > 500 || c.ClaimLease <= defaultSMTPDispatchTimeout+5*time.Second {
		return c, errors.New("invalid scheduler limits")
	}
	return c, nil
}
func NewDigestScheduler(repo repository.DeliveryRepository, mail mailer.Mailer, c SchedulerConfig, l *slog.Logger) (*DigestScheduler, error) {
	if repo == nil || mail == nil {
		return nil, errors.New("scheduler dependencies required")
	}
	c, e := applySchedulerDefaults(c)
	if e != nil {
		return nil, e
	}
	loc, e := time.LoadLocation(c.DigestTimezone)
	if e != nil {
		return nil, errors.New("invalid digest timezone")
	}
	if l == nil {
		l = slog.Default()
	}
	return &DigestScheduler{repo: repo, mailer: mail, cfg: c, loc: loc, logger: l}, nil
}
func (s *DigestScheduler) Run(ctx context.Context) error {
	if ctx.Err() != nil {
		return nil
	}
	pass := func(digest bool) {
		var e error
		if digest {
			_, e = s.TriggerDailyDigestIfDue(ctx, time.Now())
		} else {
			_, e = s.SweepPendingEmails(ctx)
		}
		if e != nil && ctx.Err() == nil {
			s.logger.Warn("notification scheduler pass failed")
		}
	}
	pass(false)
	pass(true)
	emails := time.NewTicker(s.cfg.EmailSweepEvery)
	digests := time.NewTicker(s.cfg.DigestCheckEvery)
	defer emails.Stop()
	defer digests.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-emails.C:
			pass(false)
		case <-digests.C:
			pass(true)
		}
	}
}
func (s *DigestScheduler) TriggerDailyDigestIfDue(ctx context.Context, now time.Time) (int, error) {
	location, hour, minute := s.loc, s.cfg.DigestHourLocal, 0
	if s.Policies != nil {
		policy, err := s.Policies.Get(ctx)
		if err != nil || !policy.DigestEmail {
			return 0, err
		}
		location, err = time.LoadLocation(policy.DigestTimezone)
		if err != nil {
			return 0, err
		}
		hour, minute = policy.DigestHour, policy.DigestMinute
	}
	local := now.In(location)
	if local.Hour()*60+local.Minute() < hour*60+minute {
		return 0, nil
	}
	date := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	n, e := s.repo.EnqueueDailyModeratorDigests(ctx, date)
	if e == nil && n > 0 {
		_, e = s.SweepPendingEmails(ctx)
	}
	return n, e
}
func (s *DigestScheduler) SweepPendingEmails(ctx context.Context) (sent int, err error) {
	// Claim just before dispatch. Leasing a batch of 50 for sequential SMTP could expire later jobs.
	for range maxBatchesPerSweep * s.cfg.SweepBatchSize {
		if ctx.Err() != nil {
			return sent, ctx.Err()
		}
		jobs, e := s.repo.ClaimDueEmailDeliveries(ctx, 1, s.cfg.ClaimLease)
		if e != nil {
			return sent, e
		}
		if len(jobs) == 0 {
			return sent, nil
		}
		ok, e := s.dispatchEmailJob(ctx, jobs[0])
		if e != nil {
			return sent, e
		}
		if ok {
			sent++
		}
	}
	return sent, nil
}
func str(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

// Admin templates are plain text. Substitution is single-pass, and HTML gets escaped.
func applyTemplate(msg mailer.EmailMessage, subject, body string, fields ...string) mailer.EmailMessage {
	replacer := strings.NewReplacer(fields...)
	msg.Subject = strings.Join(strings.Fields(replacer.Replace(subject)), " ")
	if msg.Subject == "" {
		msg.Subject = "NustVerse notification"
	}
	msg.TextBody = replacer.Replace(body)
	msg.HTMLBody = "<p>" + strings.ReplaceAll(template.HTMLEscapeString(msg.TextBody), "\n", "<br>") + "</p>"
	return msg
}

func (s *DigestScheduler) renderJobMessage(ctx context.Context, j repository.EmailJob, policy *settings.NotificationPolicy) (mailer.EmailMessage, string, error) {
	switch j.Kind {
	case "changes_requested", "rejected":
		if j.ResourceID == nil {
			return mailer.EmailMessage{}, "suppressed: resource unavailable", errSuppressDelivery
		}
		live, found, e := s.repo.LoadResourceContext(ctx, *j.ResourceID)
		if e != nil {
			return mailer.EmailMessage{}, "", e
		}
		if !found || !live.UploaderEmailEnabled || live.UploaderID != j.UserID || live.Status != j.Kind || j.RevisionID != nil && (live.RevisionID == nil || *live.RevisionID != *j.RevisionID) {
			return mailer.EmailMessage{}, "suppressed: decision or recipient no longer current", errSuppressDelivery
		}
		d := mailer.ResourceDecisionEmailData{RecipientEmail: live.UploaderEmail, RecipientName: live.UploaderName, ResourceID: live.ResourceID, ResourceTitle: live.Title, CourseCode: live.CourseCode, Reason: str(j.Reason)}
		render := s.mailer.RenderChangesRequested
		if j.Kind == "rejected" {
			render = s.mailer.RenderRejected
		}
		m, e := render(d)
		if e == nil && policy != nil {
			subject, body := policy.ChangesSubject, policy.ChangesBody
			if j.Kind == "rejected" {
				subject, body = policy.RejectedSubject, policy.RejectedBody
			}
			m = applyTemplate(m, subject, body, "{{name}}", d.RecipientName, "{{title}}", d.ResourceTitle,
				"{{resource_id}}", d.ResourceID.String(), "{{course}}", d.CourseCode, "{{reason}}", d.Reason)
		}
		return m, "", e
	case "moderator_digest":
		pending, escalated, e := s.repo.LoadModeratorDigestCounts(ctx, j.UserID)
		if e != nil {
			return mailer.EmailMessage{}, "", e
		}
		if pending == 0 {
			return mailer.EmailMessage{}, "suppressed: no eligible moderation items", errSuppressDelivery
		}
		date := time.Now()
		if j.DigestDate != nil {
			date = *j.DigestDate
		}
		m, e := s.mailer.RenderModeratorDigest(mailer.ModeratorDigestEmailData{RecipientEmail: j.Email, RecipientName: j.DisplayName, DigestDate: date, PendingCount: pending, EscalatedCount: escalated})
		if e == nil && policy != nil {
			m = applyTemplate(m, policy.DigestSubject, policy.DigestBody, "{{name}}", j.DisplayName,
				"{{date}}", date.Format(time.DateOnly), "{{pending}}", strconv.Itoa(pending), "{{escalated}}", strconv.Itoa(escalated))
		}
		return m, "", e
	default:
		return mailer.EmailMessage{}, "", mailer.ErrInvalidEmail
	}
}
func (s *DigestScheduler) dispatchEmailJob(ctx context.Context, j repository.EmailJob) (bool, error) {
	return s.dispatch(ctx, j, 0)
}
func (s *DigestScheduler) dispatch(ctx context.Context, j repository.EmailJob, initialBackoff time.Duration) (bool, error) {
	ctx = repository.WithAttempt(ctx, j.Attempts)
	maxAttempts := s.cfg.MaxEmailAttempts
	var policy *settings.NotificationPolicy
	if s.Policies != nil {
		current, err := s.Policies.Get(ctx)
		if err != nil {
			return false, err
		}
		policy = &current
		maxAttempts = policy.EmailAttempts
		enabled := policy.DecisionEmail
		if j.Kind == "moderator_digest" {
			enabled = policy.DigestEmail
		}
		if !enabled {
			return false, s.repo.SuppressEmailDelivery(ctx, j.ID, "suppressed: disabled by platform settings")
		}
	}
	if j.Attempts > maxAttempts {
		return false, s.repo.MarkEmailTerminalFailure(ctx, j.ID, "Email delivery attempt limit reached")
	}
	if !j.EmailEnabled {
		return false, s.repo.SuppressEmailDelivery(ctx, j.ID, "suppressed: recipient ineligible or email disabled")
	}
	work, cancel := context.WithTimeout(ctx, defaultSMTPDispatchTimeout)
	defer cancel()
	msg, reason, e := s.renderJobMessage(work, j, policy)
	if errors.Is(e, errSuppressDelivery) {
		return false, s.repo.SuppressEmailDelivery(ctx, j.ID, reason)
	}
	if e == nil {
		msg.DeliveryID = j.ID
		e = s.mailer.Send(work, msg)
	}
	record, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer stop()
	if e == nil {
		return true, s.repo.MarkEmailSent(record, j.ID)
	}
	if errors.Is(e, mailer.ErrPermanentSMTP) || errors.Is(e, mailer.ErrInvalidEmail) || j.Attempts >= maxAttempts {
		return false, s.repo.MarkEmailTerminalFailure(record, j.ID, "Email delivery failed permanently")
	}
	backoff := emailRetryBackoff(j.Attempts)
	if initialBackoff > 0 {
		backoff = initialBackoff
	}
	return false, s.repo.ScheduleEmailRetry(record, j.ID, backoff, "Email delivery temporarily unavailable")
}

// DispatchEmailJob also serves the first attempt created by the event consumer.
func (s *DigestScheduler) DispatchEmailJob(ctx context.Context, j repository.EmailJob) (bool, error) {
	return s.dispatch(ctx, j, 30*time.Second)
}
func emailRetryBackoff(n int) time.Duration {
	switch {
	case n <= 1:
		return time.Minute
	case n == 2:
		return 5 * time.Minute
	case n == 3:
		return 15 * time.Minute
	default:
		return 45 * time.Minute
	}
}
