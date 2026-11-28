package consumer

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/nustverse/nustverse/services/notification-worker/internal/mailer"
	"github.com/nustverse/nustverse/services/notification-worker/internal/repository"
	"github.com/nustverse/nustverse/services/pkg/events"
)

type fakeRepo struct {
	inboxCh chan struct{}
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
	if r.inboxCh != nil {
		select {
		case r.inboxCh <- struct{}{}:
		default:
		}
	}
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

func event(repo *fakeRepo, status string) events.EventEnvelope {
	p, _ := json.Marshal(events.ResourceStatusChangedPayload{To: status, From: "processing", UploaderID: repo.res.UploaderID})
	return events.EventEnvelope{EventID: uuid.New(), EntityID: repo.res.ResourceID, Topic: events.TopicResourceStatusChanged, Payload: p}
}
func TestStatusFanoutAndDelivery(t *testing.T) {
	for _, status := range []string{"pending_review", "published", "changes_requested", "rejected", "hidden", "archived", "check_failed", "processing", "draft"} {
		t.Run(status, func(t *testing.T) {
			repo, mail, j := fixture()
			repo.res.Status = status
			j.Kind = status
			repo.job = &j
			repo.modIDs = []uuid.UUID{repo.res.UploaderID, uuid.New()}
			repo.followers = []uuid.UUID{repo.res.UploaderID, uuid.New()}
			h := NewEventHandler(repo, mail, nil, HandlerConfig{}, nil)
			env := event(repo, status)
			if e := h.HandleEvent(context.Background(), env); e != nil {
				t.Fatal(e)
			}
			if status != "processing" && status != "draft" && len(repo.inbox["resource_"+status]) != 1 {
				t.Fatal("missing uploader inbox")
			}
			if status == "pending_review" && len(repo.inbox["moderator_queue_item"]) != 1 {
				t.Fatal("moderator scope")
			}
			if status == "published" && len(repo.inbox["followed_course_published"]) != 1 {
				t.Fatal("follower scope")
			}
			if status == "changes_requested" || status == "rejected" {
				if mail.sends != 1 || repo.sent != 1 || mail.deliveryID != j.ID {
					t.Fatal("email not sent")
				}
				if e := h.HandleEvent(context.Background(), env); e != nil || mail.sends != 1 {
					t.Fatal("duplicate email")
				}
			} else if mail.sends != 0 {
				t.Fatal("unexpected email")
			}
		})
	}
}
func TestPoisonStaleAndFailures(t *testing.T) {
	for _, name := range []string{"malformed", "nil_event", "nil_entity", "nil_uploader", "invalid_status", "missing", "load_error", "stale_published", "opted_out", "transient", "permanent"} {
		t.Run(name, func(t *testing.T) {
			repo, mail, j := fixture()
			repo.job = &j
			env := event(repo, "rejected")
			switch name {
			case "malformed":
				env.Payload = []byte("bad")
			case "nil_event":
				env.EventID = uuid.Nil
			case "nil_entity":
				env.EntityID = uuid.Nil
			case "nil_uploader":
				env.Payload = []byte(`{"to":"published"}`)
			case "invalid_status":
				env = event(repo, "bad")
			case "missing":
				repo.found = false
			case "load_error":
				repo.loadErr = errors.New("unavailable")
			case "stale_published":
				env = event(repo, "published")
				repo.res.Status = "hidden"
			case "opted_out":
				repo.res.UploaderEmailEnabled = false
			case "transient":
				mail.sendErr = errors.New("unavailable")
			case "permanent":
				mail.sendErr = mailer.ErrPermanentSMTP
			}
			h := NewEventHandler(repo, mail, nil, HandlerConfig{}, nil)
			e := h.HandleEvent(context.Background(), env)
			switch name {
			case "malformed", "nil_event", "nil_entity", "nil_uploader", "invalid_status":
				if !errors.Is(e, events.ErrPoisonMessage) {
					t.Fatal(e)
				}
			case "load_error":
				if e == nil {
					t.Fatal("lost error")
				}
			default:
				if e != nil {
					t.Fatal(e)
				}
			}
			if name == "stale_published" && len(repo.inbox["followed_course_published"]) != 0 {
				t.Fatal("stale visibility leaked")
			}
			if name == "transient" && repo.retry != 30*time.Second {
				t.Fatal(repo.retry)
			}
			if name == "permanent" && repo.terminal != 1 {
				t.Fatal("permanent retry")
			}
			if name == "opted_out" && mail.sends != 0 {
				t.Fatal("optout ignored")
			}
		})
	}
	repo, mail, _ := fixture()
	h := NewEventHandler(repo, mail, nil, HandlerConfig{}, nil)
	if h.Validate() != nil {
		t.Fatal("defaults invalid")
	}
	if _, e := h.buildConsumerConfig(); e == nil {
		t.Fatal("no NATS")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if h.Run(ctx) != nil {
		t.Fatal("cancel")
	}
	h.cfg.Concurrency = 9
	if h.Validate() == nil {
		t.Fatal("invalid concurrency")
	}
}
