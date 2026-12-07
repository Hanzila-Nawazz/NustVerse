// Package consumer turns durable status events into recipient notifications.
package consumer

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"golang.org/x/sync/errgroup"

	"github.com/nustverse/nustverse/services/notification-worker/internal/mailer"
	"github.com/nustverse/nustverse/services/notification-worker/internal/repository"
	"github.com/nustverse/nustverse/services/notification-worker/internal/scheduler"
	"github.com/nustverse/nustverse/services/pkg/events"
	"github.com/nustverse/nustverse/services/pkg/settings"
	"github.com/nustverse/nustverse/services/pkg/telemetry"
)

type HandlerConfig struct {
	Concurrency                           int
	AckWait                               time.Duration
	MaxDeliver, MaxAckPending, FetchBatch int
	FetchMaxWait                          time.Duration
}
type EventHandler struct {
	repo     repository.DeliveryRepository
	mailer   mailer.Mailer
	nats     *events.Client
	cfg      HandlerConfig
	logger   *slog.Logger
	Metrics  *telemetry.Metrics
	Policies *settings.Cache[settings.NotificationPolicy]
}

func applyHandlerDefaults(c HandlerConfig) HandlerConfig {
	if c.Concurrency == 0 {
		c.Concurrency = 1
	}
	if c.AckWait == 0 {
		c.AckWait = 30 * time.Second
	}
	if c.MaxDeliver == 0 {
		c.MaxDeliver = 5
	}
	if c.MaxAckPending == 0 {
		c.MaxAckPending = 32
	}
	if c.FetchBatch == 0 {
		c.FetchBatch = 16
	}
	if c.FetchMaxWait == 0 {
		c.FetchMaxWait = 5 * time.Second
	}
	return c
}
func NewEventHandler(repo repository.DeliveryRepository, mail mailer.Mailer, nats *events.Client, c HandlerConfig, l *slog.Logger) *EventHandler {
	if l == nil {
		l = slog.Default()
	}
	return &EventHandler{repo: repo, mailer: mail, nats: nats, cfg: applyHandlerDefaults(c), logger: l, Metrics: telemetry.NewMetrics("notification-worker")}
}
func (h *EventHandler) Validate() error {
	c := h.cfg
	if c.Concurrency < 1 || c.Concurrency > 4 || c.AckWait <= 20*time.Second || c.MaxDeliver < 1 || c.MaxAckPending < 1 || c.FetchBatch < 1 || c.FetchBatch > c.MaxAckPending || c.FetchMaxWait <= 0 {
		return errors.New("invalid notification consumer limits")
	}
	if h.repo == nil || h.mailer == nil {
		return errors.New("notification dependencies required")
	}
	return nil
}
func (h *EventHandler) buildConsumerConfig() (events.ConsumerConfig, error) {
	if e := h.Validate(); e != nil {
		return events.ConsumerConfig{}, e
	}
	if h.nats == nil {
		return events.ConsumerConfig{}, errors.New("NATS client required")
	}
	subject, e := h.nats.SubjectForTopic(events.TopicResourceStatusChanged)
	return events.ConsumerConfig{DurableName: "notification-worker", FilterSubject: subject, AckWait: h.cfg.AckWait, MaxDeliver: h.cfg.MaxDeliver, MaxAckPending: h.cfg.MaxAckPending, FetchBatch: 1, FetchMaxWait: h.cfg.FetchMaxWait}, e
}
func (h *EventHandler) Run(ctx context.Context) error {
	if ctx.Err() != nil {
		return nil
	}
	cfg, e := h.buildConsumerConfig()
	if e != nil {
		return e
	}
	c, e := h.nats.EnsurePullConsumer(ctx, cfg)
	if e != nil {
		return e
	}
	g, ctx := errgroup.WithContext(ctx)
	for range h.cfg.Concurrency {
		g.Go(func() error { return h.nats.ConsumeLoop(ctx, c, cfg, h.HandleEvent) })
	}
	return g.Wait()
}
func (h *EventHandler) HandleEvent(ctx context.Context, env events.EventEnvelope) (err error) {
	if env.Topic != events.TopicResourceStatusChanged {
		return nil
	}
	start := time.Now()
	defer func() {
		outcome := "success"
		if err != nil {
			outcome = "transient"
		}
		h.Metrics.ObserveJob(outcome, time.Since(start).Seconds())
	}()
	var p events.ResourceStatusChangedPayload
	if env.EventID == uuid.Nil || env.EntityID == uuid.Nil || json.Unmarshal(env.Payload, &p) != nil || p.UploaderID == uuid.Nil {
		return events.ErrPoisonMessage
	}
	if _, ok := uploaderInboxKind(p.To); !ok && p.To != "processing" && p.To != "draft" {
		return events.ErrPoisonMessage
	}
	return h.processStatusChanged(ctx, env, p)
}
func (h *EventHandler) processStatusChanged(ctx context.Context, env events.EventEnvelope, p events.ResourceStatusChangedPayload) error {
	policy := settings.NotificationPolicy{UploaderInbox: true, ModeratorInbox: true, CourseInbox: true, DecisionEmail: true}
	if h.Policies != nil {
		var err error
		policy, err = h.Policies.Get(ctx)
		if err != nil {
			return err
		}
	}
	res, found, e := h.repo.LoadResourceContext(ctx, env.EntityID)
	if e != nil {
		return e
	}
	if !found {
		return nil
	}
	if res.UploaderID != p.UploaderID {
		return events.ErrPoisonMessage
	}
	if kind, ok := uploaderInboxKind(p.To); ok && policy.UploaderInbox {
		if _, e = h.repo.CreateInboxNotifications(ctx, env.EventID, []uuid.UUID{res.UploaderID}, kind); e != nil {
			return e
		}
	}
	current := res.Status == p.To && (p.RevisionID == nil || res.RevisionID != nil && *res.RevisionID == *p.RevisionID)
	if policy.ModeratorInbox && current && p.To == "pending_review" {
		ids, e := h.repo.ListScopedModeratorIDs(ctx, res.CourseID, res.UploaderID)
		if e != nil {
			return e
		}
		if _, e = h.repo.CreateInboxNotifications(ctx, env.EventID, ids, "moderator_queue_item"); e != nil {
			return e
		}
	}
	if policy.CourseInbox && current && p.To == "published" && p.From != "published" {
		ids, e := h.repo.ListCourseFollowerIDs(ctx, res.CourseID, res.UploaderID)
		if e != nil {
			return e
		}
		if _, e = h.repo.CreateInboxNotifications(ctx, env.EventID, ids, "followed_course_published"); e != nil {
			return e
		}
	}
	if kind, ok := emailKindForStatus(p.To); ok && policy.DecisionEmail && current && res.UploaderEmailEnabled {
		job, e := h.repo.EnqueueEmailDelivery(ctx, res.UploaderID, env.EventID, kind)
		if e != nil {
			return e
		}
		if job != nil {
			h.sendImmediateEmail(ctx, res, *job)
		}
	}
	return nil
}
func (h *EventHandler) sendImmediateEmail(ctx context.Context, _ repository.ResourceContext, j repository.EmailJob) {
	s, e := scheduler.NewDigestScheduler(h.repo, h.mailer, scheduler.SchedulerConfig{}, h.logger)
	if e == nil {
		s.Policies = h.Policies
		_, e = s.DispatchEmailJob(ctx, j)
	}
	if e != nil {
		h.logger.Warn("immediate email outcome unavailable", "delivery_id", j.ID)
	}
}
func uploaderInboxKind(status string) (string, bool) {
	switch status {
	case "pending_review", "published", "changes_requested", "rejected", "hidden", "archived", "check_failed":
		return "resource_" + status, true
	default:
		return "", false
	}
}
func emailKindForStatus(status string) (string, bool) {
	return status, status == "changes_requested" || status == "rejected"
}
