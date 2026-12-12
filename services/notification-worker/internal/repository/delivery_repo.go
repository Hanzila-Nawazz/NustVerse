package repository

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nustverse/nustverse/services/pkg/db"
)

type ResourceContext struct {
	ResourceID           uuid.UUID
	Status               string
	RevisionID           *uuid.UUID
	Title                string
	UploaderID           uuid.UUID
	UploaderName         string
	UploaderEmail        string
	UploaderEmailEnabled bool
	CourseID             uuid.UUID
	CourseCode           string
	CourseTitle          string
	OfferingID           uuid.UUID
	LatestReason         *string
}

type EmailJob struct {
	ID            uuid.UUID
	RevisionID    *uuid.UUID
	UserID        uuid.UUID
	Email         string
	DisplayName   string
	EmailEnabled  bool
	EventID       *uuid.UUID
	Kind          string // "changes_requested" | "rejected" | "moderator_digest"
	DigestDate    *time.Time
	Attempts      int
	ResourceID    *uuid.UUID
	ResourceTitle *string
	CourseCode    *string
	Reason        *string
}

type DeliveryRepository interface {
	LoadResourceContext(ctx context.Context, resourceID uuid.UUID) (ResourceContext, bool, error)
	CreateInboxNotifications(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID, kind string) (int64, error)
	ListScopedModeratorIDs(ctx context.Context, courseID uuid.UUID, excludeUserID uuid.UUID) ([]uuid.UUID, error)
	ListCourseFollowerIDs(ctx context.Context, courseID uuid.UUID, excludeUserID uuid.UUID) ([]uuid.UUID, error)
	EnqueueEmailDelivery(ctx context.Context, userID, eventID uuid.UUID, kind string) (*EmailJob, error)
	ClaimDueEmailDeliveries(ctx context.Context, limit int, lease time.Duration) ([]EmailJob, error)
	MarkEmailSent(ctx context.Context, deliveryID uuid.UUID) error
	ScheduleEmailRetry(ctx context.Context, deliveryID uuid.UUID, backoff time.Duration, errMsg string) error
	SuppressEmailDelivery(ctx context.Context, deliveryID uuid.UUID, reason string) error
	MarkEmailTerminalFailure(ctx context.Context, deliveryID uuid.UUID, errMsg string) error
	EnqueueDailyModeratorDigests(ctx context.Context, digestDate time.Time) (int, error)
	LoadModeratorDigestCounts(ctx context.Context, userID uuid.UUID) (pending int, escalated int, err error)
}

type transactionStore interface {
	WithTx(context.Context, func(pgx.Tx) error) error
	WithReadTx(context.Context, func(pgx.Tx) error) error
}
type DeliveryRepo struct{ pool transactionStore }

func NewDeliveryRepo(pool *db.Pool) *DeliveryRepo { return &DeliveryRepo{pool} }
func mapped(err error) error {
	if err == nil {
		return nil
	}
	return db.MapPGError(err)
}

const eligibleUser = `p.suspended_at IS NULL AND p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL`

func (r *DeliveryRepo) LoadResourceContext(ctx context.Context, id uuid.UUID) (res ResourceContext, found bool, err error) {
	err = r.pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		e := tx.QueryRow(ctx, `SELECT r.id,r.status,r.current_revision_id,coalesce(r.title,''),r.uploader_id,p.display_name,app_private.notification_email(p.id),coalesce(np.email_enabled,true),o.course_id,c.code,c.title,r.offering_id,(SELECT a.reason FROM public.audit_log a WHERE a.entity_type='resource' AND a.entity_id=r.id ORDER BY a.created_at DESC,a.id DESC LIMIT 1) FROM public.resources r JOIN public.profiles p ON p.id=r.uploader_id CROSS JOIN LATERAL app_private.auth_user(p.id) u LEFT JOIN public.notification_preferences np ON np.user_id=p.id JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.courses c ON c.id=o.course_id WHERE r.id=$1 AND `+eligibleUser, id).Scan(&res.ResourceID, &res.Status, &res.RevisionID, &res.Title, &res.UploaderID, &res.UploaderName, &res.UploaderEmail, &res.UploaderEmailEnabled, &res.CourseID, &res.CourseCode, &res.CourseTitle, &res.OfferingID, &res.LatestReason)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		found = e == nil
		return e
	})
	return res, found, mapped(err)
}
func (r *DeliveryRepo) CreateInboxNotifications(ctx context.Context, event uuid.UUID, users []uuid.UUID, kind string) (count int64, err error) {
	if len(users) == 0 {
		return 0, nil
	}
	err = r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		tag, e := tx.Exec(ctx, `INSERT INTO public.notifications(user_id,event_id,kind) SELECT DISTINCT uid,$2::uuid,$3::text FROM unnest($1::uuid[]) uid JOIN public.profiles p ON p.id=uid CROSS JOIN LATERAL app_private.auth_user(p.id) u WHERE `+eligibleUser+` ON CONFLICT(user_id,event_id,kind) DO NOTHING`, users, event, kind)
		count = tag.RowsAffected()
		return e
	})
	return count, mapped(err)
}
func (r *DeliveryRepo) listIDs(ctx context.Context, q string, course, exclude uuid.UUID) (ids []uuid.UUID, err error) {
	ids = []uuid.UUID{}
	err = r.pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		rows, e := tx.Query(ctx, q, course, exclude)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var id uuid.UUID
			if e = rows.Scan(&id); e != nil {
				return e
			}
			ids = append(ids, id)
		}
		return rows.Err()
	})
	return ids, mapped(err)
}
func (r *DeliveryRepo) ListScopedModeratorIDs(ctx context.Context, course, exclude uuid.UUID) ([]uuid.UUID, error) {
	return r.listIDs(ctx, `SELECT DISTINCT s.user_id FROM public.moderator_scopes s JOIN public.programme_courses pc ON pc.programme_id=s.programme_id JOIN public.user_roles ur ON ur.user_id=s.user_id AND ur.role_code='moderator' JOIN public.profiles p ON p.id=s.user_id CROSS JOIN LATERAL app_private.auth_user(p.id) u WHERE pc.course_id=$1 AND s.user_id<>$2 AND `+eligibleUser, course, exclude)
}
func (r *DeliveryRepo) ListCourseFollowerIDs(ctx context.Context, course, exclude uuid.UUID) ([]uuid.UUID, error) {
	return r.listIDs(ctx, `SELECT cf.user_id FROM public.course_follows cf JOIN public.profiles p ON p.id=cf.user_id CROSS JOIN LATERAL app_private.auth_user(p.id) u WHERE cf.course_id=$1 AND cf.user_id<>$2 AND `+eligibleUser, course, exclude)
}

const emailColumns = `d.id,d.user_id,coalesce(app_private.notification_email(p.id),''),p.display_name,(` + eligibleUser + ` AND coalesce(np.email_enabled,true)) AS email_enabled,d.event_id,d.kind,d.digest_date,d.attempts,r.id,r.title,c.code,al.reason,CASE WHEN e.payload->>'revision_id' IS NOT NULL THEN (e.payload->>'revision_id')::uuid END`
const emailJoins = ` JOIN public.profiles p ON p.id=d.user_id CROSS JOIN LATERAL app_private.auth_user(p.id) u LEFT JOIN public.notification_preferences np ON np.user_id=d.user_id LEFT JOIN public.event_outbox e ON e.id=d.event_id LEFT JOIN public.resources r ON r.id=e.entity_id AND e.topic='resource.status_changed' LEFT JOIN public.course_offerings o ON o.id=r.offering_id LEFT JOIN public.courses c ON c.id=o.course_id LEFT JOIN LATERAL(SELECT a.reason FROM public.audit_log a WHERE a.entity_type='resource' AND a.entity_id=r.id AND a.action=e.payload->>'to' AND a.created_at<=e.created_at ORDER BY a.created_at DESC,a.id DESC LIMIT 1) al ON r.id IS NOT NULL `

type rowScanner interface{ Scan(...any) error }

func scanJob(row rowScanner) (j EmailJob, e error) {
	e = row.Scan(&j.ID, &j.UserID, &j.Email, &j.DisplayName, &j.EmailEnabled, &j.EventID, &j.Kind, &j.DigestDate, &j.Attempts, &j.ResourceID, &j.ResourceTitle, &j.CourseCode, &j.Reason, &j.RevisionID)
	return
}
func (r *DeliveryRepo) EnqueueEmailDelivery(ctx context.Context, user, event uuid.UUID, kind string) (job *EmailJob, err error) {
	if kind != "changes_requested" && kind != "rejected" {
		return nil, &db.AppError{HTTPStatus: 422, Code: "validation_error", Message: "Unsupported email kind"}
	}
	err = r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		var id uuid.UUID
		e := tx.QueryRow(ctx, `INSERT INTO public.email_deliveries(user_id,event_id,kind,attempts,available_at) SELECT p.id,$2,$3,1,now()+interval '60 seconds' FROM public.profiles p CROSS JOIN LATERAL app_private.auth_user(p.id) u LEFT JOIN public.notification_preferences np ON np.user_id=p.id WHERE p.id=$1 AND `+eligibleUser+` AND coalesce(np.email_enabled,true) ON CONFLICT(user_id,kind,event_id,digest_date) DO NOTHING RETURNING id`, user, event, kind).Scan(&id)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		if e != nil {
			return e
		}
		j, e := scanJob(tx.QueryRow(ctx, `SELECT `+emailColumns+` FROM public.email_deliveries d `+emailJoins+` WHERE d.id=$1`, id))
		if e == nil {
			job = &j
		}
		return e
	})
	return job, mapped(err)
}
func (r *DeliveryRepo) ClaimDueEmailDeliveries(ctx context.Context, limit int, lease time.Duration) (jobs []EmailJob, err error) {
	jobs = []EmailJob{}
	if limit < 1 || lease <= 15*time.Second {
		return jobs, errors.New("invalid email claim limits")
	}
	err = r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		// A crash during the final attempt must terminate instead of stranding a due row forever.
		if _, e := tx.Exec(ctx, `UPDATE public.email_deliveries SET available_at='infinity'::timestamptz,last_error='Delivery attempts exhausted after interruption' WHERE sent_at IS NULL AND available_at<=now() AND attempts >= (SELECT app_private.setting('notifications.email_attempts')::integer)`); e != nil {
			return e
		}
		rows, e := tx.Query(ctx, `WITH claimed AS(SELECT id FROM public.email_deliveries WHERE sent_at IS NULL AND available_at<=now() AND attempts < (SELECT app_private.setting('notifications.email_attempts')::integer) ORDER BY available_at,id LIMIT $1 FOR UPDATE SKIP LOCKED),updated AS(UPDATE public.email_deliveries d SET attempts=d.attempts+1,available_at=now()+$2::interval FROM claimed WHERE d.id=claimed.id RETURNING d.*) SELECT `+emailColumns+` FROM updated d `+emailJoins+` ORDER BY d.id`, limit, pgtype.Interval{Microseconds: lease.Microseconds(), Valid: true})
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			j, e := scanJob(rows)
			if e != nil {
				return e
			}
			jobs = append(jobs, j)
		}
		return rows.Err()
	})
	return jobs, mapped(err)
}

type attemptKey struct{}

// WithAttempt prevents a late SMTP completion from overwriting a later claim.
func WithAttempt(ctx context.Context, n int) context.Context {
	return context.WithValue(ctx, attemptKey{}, n)
}
func (r *DeliveryRepo) update(ctx context.Context, id uuid.UUID, q string, args ...any) error {
	attempt, _ := ctx.Value(attemptKey{}).(int)
	all := []any{id, attempt}
	all = append(all, args...)
	return mapped(r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		tag, e := tx.Exec(ctx, q, all...)
		if e == nil && tag.RowsAffected() != 1 {
			return errors.New("email delivery claim lost")
		}
		return e
	}))
}
func (r *DeliveryRepo) MarkEmailSent(ctx context.Context, id uuid.UUID) error {
	return r.update(ctx, id, `UPDATE public.email_deliveries SET sent_at=now(),last_error=NULL WHERE id=$1 AND sent_at IS NULL AND ($2::integer=0 OR attempts=$2)`)
}
func (r *DeliveryRepo) ScheduleEmailRetry(ctx context.Context, id uuid.UUID, backoff time.Duration, msg string) error {
	if backoff <= 0 {
		return errors.New("positive email backoff required")
	}
	return r.update(ctx, id, `UPDATE public.email_deliveries SET available_at=now()+$3::interval,last_error=left($4,500) WHERE id=$1 AND sent_at IS NULL AND ($2::integer=0 OR attempts=$2)`, pgtype.Interval{Microseconds: backoff.Microseconds(), Valid: true}, msg)
}
func (r *DeliveryRepo) SuppressEmailDelivery(ctx context.Context, id uuid.UUID, reason string) error {
	return r.update(ctx, id, `UPDATE public.email_deliveries SET available_at='infinity'::timestamptz,last_error=left($3,500) WHERE id=$1 AND sent_at IS NULL AND ($2::integer=0 OR attempts=$2)`, reason)
}
func (r *DeliveryRepo) MarkEmailTerminalFailure(ctx context.Context, id uuid.UUID, msg string) error {
	return r.SuppressEmailDelivery(ctx, id, msg)
}
func (r *DeliveryRepo) EnqueueDailyModeratorDigests(ctx context.Context, date time.Time) (count int, err error) {
	err = r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		tag, e := tx.Exec(ctx, `INSERT INTO public.email_deliveries(user_id,event_id,kind,digest_date) SELECT DISTINCT s.user_id,NULL::uuid,'moderator_digest',$1::date FROM public.moderation_queue q JOIN public.resources r ON r.id=q.resource_id JOIN public.programme_courses pc ON pc.course_id=q.course_id JOIN public.moderator_scopes s ON s.programme_id=pc.programme_id JOIN public.user_roles ur ON ur.user_id=s.user_id AND ur.role_code='moderator' JOIN public.profiles p ON p.id=s.user_id CROSS JOIN LATERAL app_private.auth_user(p.id) u LEFT JOIN public.notification_preferences np ON np.user_id=s.user_id WHERE r.uploader_id<>s.user_id AND `+eligibleUser+` AND coalesce(np.email_enabled,true) ON CONFLICT(user_id,kind,event_id,digest_date) DO NOTHING`, date)
		count = int(tag.RowsAffected())
		return e
	})
	return count, mapped(err)
}
func (r *DeliveryRepo) LoadModeratorDigestCounts(ctx context.Context, user uuid.UUID) (pending, escalated int, err error) {
	err = r.pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(DISTINCT q.resource_id),count(DISTINCT q.resource_id) FILTER(WHERE q.escalation_at<=now()) FROM public.moderation_queue q JOIN public.resources r ON r.id=q.resource_id JOIN public.programme_courses pc ON pc.course_id=q.course_id JOIN public.moderator_scopes s ON s.programme_id=pc.programme_id JOIN public.user_roles ur ON ur.user_id=s.user_id AND ur.role_code='moderator' JOIN public.profiles p ON p.id=s.user_id CROSS JOIN LATERAL app_private.auth_user(p.id) u LEFT JOIN public.notification_preferences np ON np.user_id=p.id WHERE s.user_id=$1 AND r.uploader_id<>$1 AND `+eligibleUser+` AND coalesce(np.email_enabled,true)`, user).Scan(&pending, &escalated)
	})
	return pending, escalated, mapped(err)
}
