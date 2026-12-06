package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nustverse/nustverse/services/pkg/db"
)

type JobFileRecord struct {
	FileID            uuid.UUID
	RevisionID        uuid.UUID
	Slot              int16
	OriginalName      string
	ByteSize          int64
	StorageProvider   string
	StorageContainer  string
	ObjectKey         string
	StorageState      string
	UploadCompletedAt *time.Time
}

type ClaimedJob struct {
	JobID       uuid.UUID
	ResourceID  uuid.UUID
	RevisionID  uuid.UUID
	UploaderID  uuid.UUID
	OfferingID  uuid.UUID
	CourseID    uuid.UUID
	Title       string
	ContentKind string // "files" | "link"
	LinkURL     *string
	Attempts    int16 // 1..4 (1 initial + up to 3 retries)
	Files       []JobFileRecord
}

type HashConflict struct {
	SHA256             string
	ExistingFileID     uuid.UUID
	ExistingResourceID uuid.UUID
}

type HashDuplicateError struct {
	Conflict HashConflict
}

func (e *HashDuplicateError) Error() string { return "duplicate uploaded file" }

type CheckedFileUpdate struct {
	StorageContainer string // physical clean container after successful promotion
	FileID           uuid.UUID
	DetectedFormat   string // "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"
	SHA256           string // lowercase 64-char hex
	AntivirusResult  string // "clean"
	ExtractedText    string
	ExtractedPages   int16 // 0..50; must be 0 unless DetectedFormat in {"pdf","docx","pptx"}
}

type RejectedFileUpdate struct {
	FileID            uuid.UUID
	DetectedFormat    *string    // nil if signature inspection failed; otherwise one of the 7 valid formats
	SHA256            *string    // nil or lowercase 64-char hex
	AntivirusResult   string     // "pending" | "clean" | "infected" | "error"
	DuplicateOfFileID *uuid.UUID // optional; must never equal FileID
}

type MarkPassedParams struct {
	JobID          uuid.UUID
	ResourceID     uuid.UUID
	RevisionID     uuid.UUID
	CourseID       uuid.UUID
	Title          string
	SimilarityMin  float32
	SkipTitleFlags bool
	Files          []CheckedFileUpdate
}

type RejectRevisionParams struct {
	JobID      uuid.UUID
	ResourceID uuid.UUID
	RevisionID uuid.UUID
	Reason     string
	Details    map[string]any
	Files      []RejectedFileUpdate
}

type CheckRepository interface {
	ListDueJobIDs(ctx context.Context, limit int) ([]uuid.UUID, error)
	ClaimJob(ctx context.Context, jobID uuid.UUID, lease time.Duration) (ClaimedJob, bool, error)
	ClaimJobByRevision(ctx context.Context, revisionID uuid.UUID, lease time.Duration) (ClaimedJob, bool, error)
	ExtendLease(ctx context.Context, jobID uuid.UUID, lease time.Duration) error
	LookupHashClaim(ctx context.Context, sha256 string, excludeFileID uuid.UUID) (*HashConflict, error)
	MarkRevisionPassed(ctx context.Context, params MarkPassedParams) error
	RejectRevision(ctx context.Context, params RejectRevisionParams) error
	RequeueJob(ctx context.Context, jobID uuid.UUID, backoff time.Duration, errMsg string) error
	MarkCheckFailed(ctx context.Context, jobID, resourceID, revisionID uuid.UUID, errMsg string) error
	FailExpiredExhaustedJobs(ctx context.Context, limit int) (int, error)
}

type transactionStore interface {
	WithTx(context.Context, func(pgx.Tx) error) error
	WithReadTx(context.Context, func(pgx.Tx) error) error
}
type CheckRepo struct{ pool transactionStore }

func NewCheckRepo(pool *db.Pool) *CheckRepo { return &CheckRepo{pool} }

var ErrLeaseLost = errors.New("file check lease lost")

type attemptKey struct{}

// WithAttempt fences a running worker against another claimant after lease expiry.
func WithAttempt(ctx context.Context, attempt int16) context.Context {
	return context.WithValue(ctx, attemptKey{}, attempt)
}
func interval(d time.Duration) pgtype.Interval {
	return pgtype.Interval{Microseconds: d.Microseconds(), Valid: true}
}
func (r *CheckRepo) ListDueJobIDs(ctx context.Context, limit int) (ids []uuid.UUID, err error) {
	ids = []uuid.UUID{}
	if limit < 1 {
		return ids, errors.New("positive job limit required")
	}
	err = r.pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		rows, e := tx.Query(ctx, `SELECT id FROM public.file_check_jobs WHERE attempts < (SELECT app_private.setting('checks.attempts')::integer) AND ((state='queued' AND available_at<=now()) OR (state='running' AND lease_until<=now())) ORDER BY available_at,created_at LIMIT $1`, limit)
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
	return
}
func (r *CheckRepo) ClaimJob(ctx context.Context, id uuid.UUID, lease time.Duration) (ClaimedJob, bool, error) {
	return r.claimWhere(ctx, "id", id, lease)
}
func (r *CheckRepo) ClaimJobByRevision(ctx context.Context, id uuid.UUID, lease time.Duration) (ClaimedJob, bool, error) {
	return r.claimWhere(ctx, "revision_id", id, lease)
}
func (r *CheckRepo) claimWhere(ctx context.Context, column string, id uuid.UUID, lease time.Duration) (job ClaimedJob, claimed bool, err error) {
	if lease <= 0 || id == uuid.Nil || (column != "id" && column != "revision_id") {
		return job, false, errors.New("invalid job claim")
	}
	err = r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		e := tx.QueryRow(ctx, `UPDATE public.file_check_jobs SET state='running',attempts=attempts+1,lease_until=now()+$2::interval WHERE `+column+`=$1 AND attempts < (SELECT app_private.setting('checks.attempts')::integer) AND ((state='queued' AND available_at<=now()) OR (state='running' AND lease_until<=now())) RETURNING id,revision_id,attempts`, id, interval(lease)).Scan(&job.JobID, &job.RevisionID, &job.Attempts)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		if e != nil {
			return e
		}
		var status string
		var current uuid.UUID
		e = tx.QueryRow(ctx, `SELECT r.id,r.uploader_id,r.offering_id,o.course_id,r.title,v.content_kind,v.link_url,r.status,r.current_revision_id FROM public.resource_revisions v JOIN public.resources r ON r.id=v.resource_id JOIN public.course_offerings o ON o.id=r.offering_id WHERE v.id=$1 FOR UPDATE OF r`, job.RevisionID).Scan(&job.ResourceID, &job.UploaderID, &job.OfferingID, &job.CourseID, &job.Title, &job.ContentKind, &job.LinkURL, &status, &current)
		if e != nil {
			return e
		}
		if status != "processing" || current != job.RevisionID {
			_, e = tx.Exec(ctx, `UPDATE public.file_check_jobs SET state='succeeded',lease_until=NULL,completed_at=now() WHERE id=$1`, job.JobID)
			return e
		}
		rows, e := tx.Query(ctx, `SELECT id,revision_id,slot,original_name,byte_size,storage_provider,storage_container,object_key,storage_state,upload_completed_at FROM public.resource_files WHERE revision_id=$1 ORDER BY slot`, job.RevisionID)
		if e != nil {
			return e
		}
		for rows.Next() {
			var f JobFileRecord
			if e = rows.Scan(&f.FileID, &f.RevisionID, &f.Slot, &f.OriginalName, &f.ByteSize, &f.StorageProvider, &f.StorageContainer, &f.ObjectKey, &f.StorageState, &f.UploadCompletedAt); e != nil {
				rows.Close()
				return e
			}
			job.Files = append(job.Files, f)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		for _, q := range []string{`UPDATE public.resource_revisions SET check_status='running' WHERE id=$1`, `UPDATE public.resource_files SET check_status='running' WHERE revision_id=$1`} {
			if _, e = tx.Exec(ctx, q, job.RevisionID); e != nil {
				return e
			}
		}
		claimed = true
		return nil
	})
	return
}
func (r *CheckRepo) ExtendLease(ctx context.Context, id uuid.UUID, lease time.Duration) error {
	if lease <= 0 {
		return errors.New("positive lease required")
	}
	attempt, _ := ctx.Value(attemptKey{}).(int16)
	return r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		tag, e := tx.Exec(ctx, `UPDATE public.file_check_jobs SET lease_until=now()+$2::interval WHERE id=$1 AND state='running' AND lease_until>now() AND ($3::smallint=0 OR attempts=$3)`, id, interval(lease), attempt)
		if e == nil && tag.RowsAffected() != 1 {
			return ErrLeaseLost
		}
		return e
	})
}
func (r *CheckRepo) LookupHashClaim(ctx context.Context, sum string, exclude uuid.UUID) (out *HashConflict, err error) {
	err = r.pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		var c HashConflict
		e := tx.QueryRow(ctx, `SELECT c.sha256,c.file_id,v.resource_id FROM public.file_hash_claims c JOIN public.resource_files f ON f.id=c.file_id JOIN public.resource_revisions v ON v.id=f.revision_id WHERE c.sha256=$1 AND c.file_id<>$2`, sum, exclude).Scan(&c.SHA256, &c.ExistingFileID, &c.ExistingResourceID)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		if e == nil {
			out = &c
		}
		return e
	})
	return
}
func guard(ctx context.Context, tx pgx.Tx, job, resource, revision uuid.UUID) error {
	var attempt int16
	err := tx.QueryRow(ctx, `SELECT attempts FROM public.file_check_jobs WHERE id=$1 AND revision_id=$2 AND state='running' AND lease_until>now() FOR UPDATE`, job, revision).Scan(&attempt)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrLeaseLost
	}
	if err != nil {
		return err
	}
	want, _ := ctx.Value(attemptKey{}).(int16)
	if want != 0 && want != attempt {
		return ErrLeaseLost
	}
	var id uuid.UUID
	err = tx.QueryRow(ctx, `SELECT id FROM public.resources WHERE id=$1 AND current_revision_id=$2 AND status='processing' FOR UPDATE`, resource, revision).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrLeaseLost
	}
	return err
}
func (r *CheckRepo) MarkRevisionPassed(ctx context.Context, p MarkPassedParams) error {
	if !(p.SimilarityMin >= 0 && p.SimilarityMin <= 1) {
		return errors.New("invalid title similarity")
	}
	for _, file := range p.Files {
		if strings.TrimSpace(file.StorageContainer) == "" {
			return errors.New("clean storage container required")
		}
	}
	err := r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		if e := guard(ctx, tx, p.JobID, p.ResourceID, p.RevisionID); e != nil {
			return e
		}
		for _, f := range p.Files {
			tag, e := tx.Exec(ctx, `UPDATE public.resource_files SET detected_format=$2,sha256=$3,antivirus_result=$4,storage_state='clean',check_status='passed',extracted_text=$5,extracted_pages=$6,storage_container=$8 WHERE id=$1 AND revision_id=$7`, f.FileID, f.DetectedFormat, f.SHA256, f.AntivirusResult, f.ExtractedText, f.ExtractedPages, p.RevisionID, f.StorageContainer)
			if e != nil {
				return e
			}
			if tag.RowsAffected() != 1 {
				return errors.New("file does not belong to revision")
			}
		}
		if _, e := tx.Exec(ctx, `UPDATE public.resource_revisions SET check_status='passed' WHERE id=$1`, p.RevisionID); e != nil {
			return e
		}
		if !p.SkipTitleFlags {
			if e := insertSimilarTitleFlags(ctx, tx, p.ResourceID, p.CourseID, p.Title, p.SimilarityMin); e != nil {
				return e
			}
		}
		if _, e := tx.Exec(ctx, `UPDATE public.resources SET status='pending_review' WHERE id=$1 AND status='processing' AND current_revision_id=$2`, p.ResourceID, p.RevisionID); e != nil {
			return e
		}
		return finishJob(ctx, tx, p.JobID)
	})
	if db.IsUniqueViolation(err, "file_hash_claims_pkey") {
		for _, f := range p.Files {
			c, e := r.LookupHashClaim(ctx, f.SHA256, f.FileID)
			if e != nil {
				return e
			}
			if c != nil {
				return &HashDuplicateError{*c}
			}
		}
	}
	return err
}
func insertSimilarTitleFlags(ctx context.Context, tx pgx.Tx, resource, course uuid.UUID, title string, minSim float32) error {
	_, e := tx.Exec(ctx, `INSERT INTO public.resource_duplicate_flags(resource_id,candidate_resource_id,similarity) SELECT $1,cand.id,extensions.similarity(cand.title,$2)::real FROM public.resources cand JOIN public.course_offerings o ON o.id=cand.offering_id WHERE o.course_id=$3 AND cand.id<>$1 AND cand.status IN ('pending_review','published','hidden') AND extensions.similarity(cand.title,$2)>=$4 ON CONFLICT(resource_id,candidate_resource_id) DO UPDATE SET similarity=excluded.similarity`, resource, title, course, minSim)
	return e
}
func finishJob(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	_, e := tx.Exec(ctx, `UPDATE public.file_check_jobs SET state='succeeded',lease_until=NULL,last_error=NULL,completed_at=now() WHERE id=$1`, id)
	return e
}
func (r *CheckRepo) RejectRevision(ctx context.Context, p RejectRevisionParams) error {
	if p.Reason == "" {
		return errors.New("rejection reason required")
	}
	details, e := json.Marshal(p.Details)
	if e != nil {
		return e
	}
	if p.Details == nil {
		details = []byte("{}")
	}
	return r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		if e := guard(ctx, tx, p.JobID, p.ResourceID, p.RevisionID); e != nil {
			return e
		}
		// Release hash claims before recording duplicate SHA values on rejected files.
		if _, e := tx.Exec(ctx, `UPDATE public.resource_revisions SET check_status='failed' WHERE id=$1`, p.RevisionID); e != nil {
			return e
		}
		if _, e := tx.Exec(ctx, `UPDATE public.resources SET status='rejected' WHERE id=$1 AND status='processing' AND current_revision_id=$2`, p.ResourceID, p.RevisionID); e != nil {
			return e
		}
		// Mark every sibling failed, including those not inspected before deterministic rejection.
		if _, e := tx.Exec(ctx, `UPDATE public.resource_files SET storage_state='deleted',check_status='failed' WHERE revision_id=$1`, p.RevisionID); e != nil {
			return e
		}
		for _, f := range p.Files {
			if _, e := tx.Exec(ctx, `UPDATE public.resource_files SET detected_format=$2,sha256=$3,antivirus_result=$4,duplicate_of_file_id=$5 WHERE id=$1 AND revision_id=$6`, f.FileID, f.DetectedFormat, f.SHA256, f.AntivirusResult, f.DuplicateOfFileID, p.RevisionID); e != nil {
				return e
			}
		}
		if _, e := tx.Exec(ctx, `INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason,details) VALUES(NULL,'resource',$1,'rejected',$2,$3)`, p.ResourceID, p.Reason, details); e != nil {
			return e
		}
		return finishJob(ctx, tx, p.JobID)
	})
}
func (r *CheckRepo) RequeueJob(ctx context.Context, id uuid.UUID, backoff time.Duration, msg string) error {
	if backoff <= 0 {
		return errors.New("positive backoff required")
	}
	attempt, _ := ctx.Value(attemptKey{}).(int16)
	return r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		tag, e := tx.Exec(ctx, `UPDATE public.file_check_jobs SET state='queued',available_at=now()+$2::interval,lease_until=NULL,last_error=left($3,500) WHERE id=$1 AND state='running' AND lease_until>now() AND ($4::smallint=0 OR attempts=$4)`, id, interval(backoff), msg, attempt)
		if e == nil && tag.RowsAffected() != 1 {
			return ErrLeaseLost
		}
		return e
	})
}
func markFailed(ctx context.Context, tx pgx.Tx, job, resource, revision uuid.UUID, msg string) error {
	for _, s := range []struct {
		q    string
		args []any
	}{
		{`UPDATE public.resource_revisions SET check_status='failed' WHERE id=$1`, []any{revision}},
		{`UPDATE public.resource_files SET check_status='failed' WHERE revision_id=$1`, []any{revision}},
		{`UPDATE public.resources SET status='check_failed' WHERE id=$1 AND current_revision_id=$2 AND status='processing'`, []any{resource, revision}},
		{`UPDATE public.file_check_jobs SET state='failed',lease_until=NULL,last_error=left($2,500),completed_at=now() WHERE id=$1`, []any{job, msg}},
		{`INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason) VALUES(NULL,'resource',$1,'check_failed',left($2,500))`, []any{resource, msg}},
	} {
		if _, e := tx.Exec(ctx, s.q, s.args...); e != nil {
			return e
		}
	}
	return nil
}
func (r *CheckRepo) MarkCheckFailed(ctx context.Context, job, resource, revision uuid.UUID, msg string) error {
	return r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		if e := guard(ctx, tx, job, resource, revision); e != nil {
			return e
		}
		return markFailed(ctx, tx, job, resource, revision, msg)
	})
}
func (r *CheckRepo) FailExpiredExhaustedJobs(ctx context.Context, limit int) (count int, err error) {
	if limit < 1 {
		return 0, fmt.Errorf("positive recovery limit required")
	}
	err = r.pool.WithTx(ctx, func(tx pgx.Tx) error {
		rows, e := tx.Query(ctx, `SELECT j.id,j.revision_id,v.resource_id FROM public.file_check_jobs j JOIN public.resource_revisions v ON v.id=j.revision_id WHERE j.attempts >= (SELECT app_private.setting('checks.attempts')::integer) AND ((j.state='running' AND j.lease_until<=now()) OR (j.state='queued' AND j.available_at<=now())) ORDER BY j.available_at LIMIT $1 FOR UPDATE OF j SKIP LOCKED`, limit)
		if e != nil {
			return e
		}
		type ids struct{ job, rev, res uuid.UUID }
		var due []ids
		for rows.Next() {
			var x ids
			if e = rows.Scan(&x.job, &x.rev, &x.res); e != nil {
				rows.Close()
				return e
			}
			due = append(due, x)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		for _, x := range due {
			var current uuid.UUID
			var status string
			if e = tx.QueryRow(ctx, `SELECT current_revision_id,status FROM public.resources WHERE id=$1 FOR UPDATE`, x.res).Scan(&current, &status); e != nil {
				return e
			}
			if current == x.rev && status == "processing" {
				e = markFailed(ctx, tx, x.job, x.res, x.rev, "file checks exhausted after interrupted final attempt")
			} else {
				e = finishJob(ctx, tx, x.job)
			}
			if e != nil {
				return e
			}
			count++
		}
		return nil
	})
	return
}
