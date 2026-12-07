// Package consumer owns the asynchronous file verification pipeline.
package consumer

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"golang.org/x/sync/errgroup"

	"github.com/nustverse/nustverse/services/file-check-worker/internal/extractor"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/repository"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/scanner"
	"github.com/nustverse/nustverse/services/pkg/events"
	"github.com/nustverse/nustverse/services/pkg/settings"
	"github.com/nustverse/nustverse/services/pkg/storage"
	"github.com/nustverse/nustverse/services/pkg/telemetry"
)

type RunnerConfig struct {
	Concurrency                      int
	JobLease, SweepInterval, AckWait time.Duration
	MaxDeliver                       int
	MaxFileBytes                     int64
	MaxExtractPages                  int
	SimilarityMin                    float32
}
type JobRunner struct {
	repo      repository.CheckRepository
	storage   storage.Client
	clamav    scanner.Scanner
	inspector scanner.Inspector
	extractor extractor.Extractor
	nats      *events.Client
	cfg       RunnerConfig
	logger    *slog.Logger
	slots     chan struct{}
	Metrics   *telemetry.Metrics
	Policies  *settings.Cache[settings.FilePolicy]
}

func NewJobRunner(repo repository.CheckRepository, store storage.Client, av scanner.Scanner, ins scanner.Inspector, ext extractor.Extractor, nats *events.Client, cfg RunnerConfig, l *slog.Logger) *JobRunner {
	if l == nil {
		l = slog.Default()
	}
	if cfg.Concurrency == 0 {
		cfg.Concurrency = 1
	}
	if cfg.JobLease == 0 {
		cfg.JobLease = 3 * time.Minute
	}
	if cfg.AckWait == 0 {
		cfg.AckWait = 3 * time.Minute
	}
	if cfg.SweepInterval == 0 {
		cfg.SweepInterval = 30 * time.Second
	}
	if cfg.MaxDeliver == 0 {
		cfg.MaxDeliver = 5
	}
	if cfg.MaxFileBytes == 0 {
		cfg.MaxFileBytes = storage.MaxFileBytes
	}
	if cfg.MaxExtractPages == 0 {
		cfg.MaxExtractPages = 50
	}
	if cfg.SimilarityMin == 0 {
		cfg.SimilarityMin = 0.6
	}
	return &JobRunner{repo, store, av, ins, ext, nats, cfg, l, make(chan struct{}, max(1, min(cfg.Concurrency, 4))), telemetry.NewMetrics("file-check-worker"), nil}
}
func (r *JobRunner) Validate() error {
	c := r.cfg
	if c.Concurrency < 1 || c.Concurrency > 4 || c.JobLease <= 110*time.Second || c.AckWait <= 110*time.Second || c.SweepInterval <= 0 || c.MaxDeliver < 1 || c.MaxFileBytes < 1 || c.MaxFileBytes > storage.MaxFileBytes || c.MaxExtractPages < 1 || c.MaxExtractPages > 50 || !(c.SimilarityMin >= 0.6 && c.SimilarityMin <= 1) {
		return errors.New("invalid file worker limits")
	}
	if r.repo == nil || r.storage == nil || r.clamav == nil || r.inspector == nil || r.extractor == nil {
		return errors.New("missing file worker dependencies")
	}
	return nil
}
func (r *JobRunner) Run(ctx context.Context) error {
	if e := r.Validate(); e != nil {
		return e
	}
	if ctx.Err() != nil {
		return nil
	}
	if r.nats == nil {
		return errors.New("NATS client required")
	}
	g, ctx := errgroup.WithContext(ctx)
	g.Go(func() error { return r.runConsumer(ctx) })
	g.Go(func() error { return r.runSweeper(ctx) })
	return g.Wait()
}
func (r *JobRunner) runConsumer(ctx context.Context) error {
	subject, e := r.nats.SubjectForTopic(events.TopicResourceCheckRequested)
	if e != nil {
		return e
	}
	cfg := events.ConsumerConfig{DurableName: "file-check-worker", FilterSubject: subject, AckWait: r.cfg.AckWait, MaxDeliver: r.cfg.MaxDeliver, MaxAckPending: r.cfg.Concurrency, FetchBatch: 1}
	c, e := r.nats.EnsurePullConsumer(ctx, cfg)
	if e != nil {
		return e
	}
	g, ctx := errgroup.WithContext(ctx)
	for range r.cfg.Concurrency {
		g.Go(func() error { return r.nats.ConsumeLoop(ctx, c, cfg, r.handleEvent) })
	}
	return g.Wait()
}
func (r *JobRunner) runSweeper(ctx context.Context) error {
	tick := time.NewTicker(r.cfg.SweepInterval)
	defer tick.Stop()
	for ctx.Err() == nil {
		if _, e := r.repo.FailExpiredExhaustedJobs(ctx, r.cfg.Concurrency*4); e != nil && ctx.Err() == nil {
			r.logger.Warn("file job recovery failed")
		}
		ids, e := r.repo.ListDueJobIDs(ctx, r.cfg.Concurrency*4)
		if e == nil {
			g, work := errgroup.WithContext(ctx)
			g.SetLimit(r.cfg.Concurrency)
			for _, id := range ids {
				g.Go(func() error {
					if e := r.ProcessJobByID(work, id); e != nil && work.Err() == nil {
						r.logger.Warn("file job attempt failed", "job_id", id)
					}
					return nil
				})
			}
			_ = g.Wait()
		} else if ctx.Err() == nil {
			r.logger.Warn("file job discovery failed")
		}
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
		}
	}
	return nil
}
func (r *JobRunner) handleEvent(ctx context.Context, env events.EventEnvelope) error {
	if env.Topic != events.TopicResourceCheckRequested {
		return nil
	}
	var p events.ResourceCheckRequestedPayload
	if env.EventID == uuid.Nil || json.Unmarshal(env.Payload, &p) != nil {
		return events.ErrPoisonMessage
	}
	if env.EntityID != uuid.Nil {
		return r.ProcessJobByID(ctx, env.EntityID)
	}
	if p.RevisionID != uuid.Nil {
		return r.ProcessRevisionByID(ctx, p.RevisionID)
	}
	return events.ErrPoisonMessage
}

type filePolicyKey struct{}

func (r *JobRunner) filePolicy(ctx context.Context) settings.FilePolicy {
	if p, ok := ctx.Value(filePolicyKey{}).(settings.FilePolicy); ok {
		return p
	}
	return settings.FilePolicy{Attempts: 4, MaxBytes: r.cfg.MaxFileBytes, MaxFiles: 5,
		ExtractPages: r.cfg.MaxExtractPages, Similarity: r.cfg.SimilarityMin, TitleFlags: true}
}

func (r *JobRunner) process(ctx context.Context, id uuid.UUID, byRevision bool) error {
	if e := r.Validate(); e != nil {
		return e
	}
	if id == uuid.Nil {
		return events.ErrPoisonMessage
	}
	select {
	case r.slots <- struct{}{}:
		defer func() { <-r.slots }()
	case <-ctx.Done():
		return ctx.Err()
	}
	if r.Policies != nil {
		policy, err := r.Policies.Get(ctx)
		if err != nil {
			return err
		}
		ctx = context.WithValue(ctx, filePolicyKey{}, policy)
	}
	var job repository.ClaimedJob
	var claimed bool
	var e error
	if byRevision {
		job, claimed, e = r.repo.ClaimJobByRevision(ctx, id, r.cfg.JobLease)
	} else {
		job, claimed, e = r.repo.ClaimJob(ctx, id, r.cfg.JobLease)
	}
	if e != nil || !claimed {
		return e
	}
	return r.executeClaimedJob(ctx, job)
}
func (r *JobRunner) ProcessJobByID(ctx context.Context, id uuid.UUID) error {
	return r.process(ctx, id, false)
}
func (r *JobRunner) ProcessRevisionByID(ctx context.Context, id uuid.UUID) error {
	return r.process(ctx, id, true)
}

type outcomeKey struct{}

func (r *JobRunner) executeClaimedJob(ctx context.Context, job repository.ClaimedJob) error {
	start := time.Now()
	ctx = repository.WithAttempt(ctx, job.Attempts)
	work, cancel := context.WithTimeout(ctx, 110*time.Second)
	defer cancel()
	outcome := "success"
	work = context.WithValue(work, outcomeKey{}, &outcome)
	stop := r.startHeartbeat(work, job.JobID, cancel)
	defer stop()
	var e error
	if job.ContentKind == "link" {
		e = r.processLinkRevision(work, job)
	} else if job.ContentKind == "files" {
		e = r.processFilesRevision(work, job)
	} else {
		e = r.rejectRevision(work, job, "Unsupported resource content kind", nil, nil)
	}
	if e != nil {
		outcome = "transient"
		if job.Attempts >= r.filePolicy(ctx).Attempts {
			outcome = "failed"
		}
		if !errors.Is(e, repository.ErrLeaseLost) {
			e = r.handleTransientFailure(ctx, job, e)
		}
	}
	r.Metrics.ObserveJob(outcome, time.Since(start).Seconds())
	return e
}
func (r *JobRunner) startHeartbeat(ctx context.Context, id uuid.UUID, cancel context.CancelFunc) func() {
	done := make(chan struct{})
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		t := time.NewTicker(r.cfg.JobLease / 3)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-done:
				return
			case <-t.C:
				if r.repo.ExtendLease(ctx, id, r.cfg.JobLease) != nil {
					cancel()
					return
				}
			}
		}
	}()
	return func() { close(done); <-finished }
}
func (r *JobRunner) startLeaseHeartbeat(ctx context.Context, id uuid.UUID) func() {
	return r.startHeartbeat(ctx, id, func() {})
}
func (r *JobRunner) processLinkRevision(ctx context.Context, job repository.ClaimedJob) error {
	valid := false
	if job.LinkURL != nil {
		u, e := url.ParseRequestURI(*job.LinkURL)
		valid = e == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Hostname() != "" && !strings.ContainsFunc(*job.LinkURL, unicode.IsSpace)
	}
	if !valid {
		return r.rejectRevision(ctx, job, "Invalid resource link URL", nil, nil)
	}
	return r.repo.MarkRevisionPassed(ctx, repository.MarkPassedParams{JobID: job.JobID, ResourceID: job.ResourceID, RevisionID: job.RevisionID, CourseID: job.CourseID, Title: job.Title, SimilarityMin: r.filePolicy(ctx).Similarity, SkipTitleFlags: !r.filePolicy(ctx).TitleFlags})
}

type processedFileOutcome struct {
	File                                                   repository.JobFileRecord
	DetectedFormat, SHA256, AntivirusResult, ExtractedText string
	AntivirusSignature                                     string
	ExtractedPages                                         int16
}

func (r *JobRunner) checkSingleFile(ctx context.Context, f repository.JobFileRecord) (out processedFileOutcome, conflict *repository.HashConflict, err error) {
	out.File = f
	if f.StorageProvider != r.storage.Provider() || f.StorageContainer != r.storage.ContainerName(storage.BucketQuarantine) {
		return out, nil, scanner.ErrCorruptFile
	}
	rc, _, e := r.storage.OpenObject(ctx, storage.BucketQuarantine, f.ObjectKey)
	if errors.Is(e, storage.ErrObjectNotFound) {
		rc, _, e = r.storage.OpenObject(ctx, storage.BucketClean, f.ObjectKey)
	}
	if e != nil {
		return out, nil, e
	}
	defer rc.Close()
	tmp, e := os.CreateTemp("", "nv-chk-*")
	if e != nil {
		return out, nil, e
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	policy := r.filePolicy(ctx)
	sum, n, e := scanner.HashSHA256Reader(rc, tmp, policy.MaxBytes)
	out.SHA256 = sum
	if e != nil {
		return out, nil, e
	}
	if n == 0 || n != f.ByteSize {
		return out, nil, scanner.ErrCorruptFile
	}
	if e = ctx.Err(); e != nil {
		return out, nil, e
	}
	inspection, e := r.inspector.Inspect(tmp, f.OriginalName)
	if e != nil {
		return out, nil, e
	}
	out.DetectedFormat = string(inspection.Format)
	if policy.Formats != nil && !slices.Contains(policy.Formats, out.DetectedFormat) {
		return out, nil, scanner.ErrUnsupportedFormat
	}
	av, e := r.clamav.ScanReader(ctx, tmp, n)
	out.AntivirusResult = string(av.Status)
	out.AntivirusSignature = av.Signature
	if errors.Is(e, scanner.ErrInfected) {
		return out, nil, e
	}
	if e != nil {
		return out, nil, e
	}
	if av.Status != scanner.AVClean {
		return out, nil, scanner.ErrScannerUnavailable
	}
	conflict, e = r.repo.LookupHashClaim(ctx, out.SHA256, f.FileID)
	if e != nil || conflict != nil {
		return out, conflict, e
	}
	if policy.ExtractPages == 0 {
		return out, nil, ctx.Err()
	}
	if _, e = tmp.Seek(0, io.SeekStart); e != nil {
		return out, nil, e
	}
	text, pages, e := r.extractor.Extract(tmp, out.DetectedFormat, policy.ExtractPages)
	if e != nil {
		r.logger.Warn("text extraction failed", "file_id", f.FileID, "format", out.DetectedFormat)
	} else {
		out.ExtractedText = text
		out.ExtractedPages = int16(pages)
	}
	return out, nil, ctx.Err()
}
func rejectedUpdate(out processedFileOutcome) repository.RejectedFileUpdate {
	u := repository.RejectedFileUpdate{FileID: out.File.FileID, AntivirusResult: "pending"}
	if out.DetectedFormat != "" {
		u.DetectedFormat = &out.DetectedFormat
	}
	if out.SHA256 != "" {
		u.SHA256 = &out.SHA256
	}
	if out.AntivirusResult != "" {
		u.AntivirusResult = out.AntivirusResult
	}
	return u
}
func (r *JobRunner) processFilesRevision(ctx context.Context, job repository.ClaimedJob) error {
	policy := r.filePolicy(ctx)
	if len(job.Files) < 1 || len(job.Files) > policy.MaxFiles {
		return r.rejectRevision(ctx, job, "Resource file count violates upload policy", nil, nil)
	}
	for _, f := range job.Files {
		if f.ByteSize > policy.MaxBytes || int(f.Slot) > policy.MaxFiles {
			return r.rejectRevision(ctx, job, "File exceeds upload policy", nil, nil)
		}
		if f.UploadCompletedAt == nil {
			return r.rejectRevision(ctx, job, "File upload is incomplete", nil, nil)
		}
	}
	var checked []repository.CheckedFileUpdate
	var updates []repository.RejectedFileUpdate
	seen := map[string]uuid.UUID{}
	for _, f := range job.Files {
		out, conflict, e := r.checkSingleFile(ctx, f)
		u := rejectedUpdate(out)
		if errors.Is(e, scanner.ErrInfected) {
			updates = append(updates, u)
			return r.rejectRevision(ctx, job, "Malware detected in uploaded file", map[string]any{"file_id": f.FileID, "signature": out.AntivirusSignature}, updates)
		}
		if errors.Is(e, scanner.ErrUnsupportedFormat) || errors.Is(e, scanner.ErrSpoofedType) || errors.Is(e, scanner.ErrCorruptFile) {
			u.DetectedFormat = nil
			updates = append(updates, u)
			return r.rejectRevision(ctx, job, "Invalid uploaded file", map[string]any{"file_id": f.FileID}, updates)
		}
		if e != nil {
			return e
		}
		if prior, ok := seen[out.SHA256]; ok {
			conflict = &repository.HashConflict{SHA256: out.SHA256, ExistingFileID: prior, ExistingResourceID: job.ResourceID}
		}
		if conflict != nil {
			u.DuplicateOfFileID = &conflict.ExistingFileID
			updates = append(updates, u)
			return r.rejectRevision(ctx, job, "Duplicate of an existing uploaded file", map[string]any{"existing_file_id": conflict.ExistingFileID, "existing_resource_id": conflict.ExistingResourceID, "sha256": conflict.SHA256}, updates)
		}
		seen[out.SHA256] = f.FileID
		updates = append(updates, u)
		checked = append(checked, repository.CheckedFileUpdate{StorageContainer: r.storage.ContainerName(storage.BucketClean), FileID: f.FileID, DetectedFormat: out.DetectedFormat, SHA256: out.SHA256, AntivirusResult: "clean", ExtractedText: out.ExtractedText, ExtractedPages: out.ExtractedPages})
	}
	for _, f := range job.Files {
		if e := r.storage.PromoteToClean(ctx, f.ObjectKey); e != nil {
			return e
		}
	}
	e := r.repo.MarkRevisionPassed(ctx, repository.MarkPassedParams{JobID: job.JobID, ResourceID: job.ResourceID, RevisionID: job.RevisionID, CourseID: job.CourseID, Title: job.Title, SimilarityMin: r.filePolicy(ctx).Similarity, SkipTitleFlags: !r.filePolicy(ctx).TitleFlags, Files: checked})
	var dup *repository.HashDuplicateError
	if errors.As(e, &dup) {
		for i := range updates {
			if *updates[i].SHA256 == dup.Conflict.SHA256 {
				updates[i].DuplicateOfFileID = &dup.Conflict.ExistingFileID
			}
		}
		return r.rejectRevision(ctx, job, "Duplicate of an existing uploaded file", map[string]any{"existing_file_id": dup.Conflict.ExistingFileID, "existing_resource_id": dup.Conflict.ExistingResourceID}, updates)
	}
	return e
}
func (r *JobRunner) rejectRevision(ctx context.Context, job repository.ClaimedJob, reason string, details map[string]any, updates []repository.RejectedFileUpdate) error {
	// A delete outage must retry; never persist a claim that malware was deleted when it was not.
	// Next pins the expired signed PUT source into a revision-specific key before submission.
	// Remove ingress copies first so a failed source delete preserves checked bytes for retry.
	for _, f := range job.Files {
		source := job.ResourceID.String() + "/" + f.FileID.String()
		if source != f.ObjectKey {
			if e := r.storage.DeleteObject(ctx, storage.BucketQuarantine, source); e != nil && !errors.Is(e, storage.ErrObjectNotFound) {
				return e
			}
		}
	}
	for _, f := range job.Files {
		for _, bucket := range []storage.BucketKind{storage.BucketQuarantine, storage.BucketClean} {
			if e := r.storage.DeleteObject(ctx, bucket, f.ObjectKey); e != nil && !errors.Is(e, storage.ErrObjectNotFound) {
				return e
			}
		}
	}
	e := r.repo.RejectRevision(ctx, repository.RejectRevisionParams{JobID: job.JobID, ResourceID: job.ResourceID, RevisionID: job.RevisionID, Reason: reason, Details: details, Files: updates})
	if e == nil {
		if outcome, ok := ctx.Value(outcomeKey{}).(*string); ok {
			*outcome = "rejected"
		}
	}
	return e
}
func (r *JobRunner) handleTransientFailure(ctx context.Context, job repository.ClaimedJob, _ error) error {
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if job.Attempts >= r.filePolicy(ctx).Attempts {
		return r.repo.MarkCheckFailed(cleanup, job.JobID, job.ResourceID, job.RevisionID, "File verification attempts exhausted")
	}
	r.Metrics.AddRetry()
	return r.repo.RequeueJob(cleanup, job.JobID, retryBackoff(job.Attempts), "File verification temporarily unavailable")
}
func (r *JobRunner) deleteQuarantineBestEffort(ctx context.Context, files []repository.JobFileRecord) {
	for _, f := range files {
		_ = r.storage.DeleteObject(ctx, storage.BucketQuarantine, f.ObjectKey)
	}
}
func (r *JobRunner) deleteCleanAndQuarantineBestEffort(ctx context.Context, files, promoted []repository.JobFileRecord) {
	r.deleteQuarantineBestEffort(ctx, files)
	for _, f := range promoted {
		_ = r.storage.DeleteObject(ctx, storage.BucketClean, f.ObjectKey)
	}
}
func retryBackoff(attempt int16) time.Duration {
	switch attempt {
	case 1:
		return 15 * time.Second
	case 2:
		return 45 * time.Second
	default:
		return 120 * time.Second
	}
}
