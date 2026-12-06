package consumer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/nustverse/nustverse/services/file-check-worker/internal/extractor"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/repository"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/scanner"
	"github.com/nustverse/nustverse/services/pkg/events"
	"github.com/nustverse/nustverse/services/pkg/settings"
	"github.com/nustverse/nustverse/services/pkg/storage"
)

type fakeRepo struct {
	passedCh chan struct{}
	repository.CheckRepository
	job               repository.ClaimedJob
	claimed           bool
	claimErr, passErr error
	conflict          *repository.HashConflict
	passed            *repository.MarkPassedParams
	rejected          *repository.RejectRevisionParams
	backoff           time.Duration
	failed            bool
}

func (r *fakeRepo) ClaimJob(context.Context, uuid.UUID, time.Duration) (repository.ClaimedJob, bool, error) {
	return r.job, r.claimed, r.claimErr
}
func (r *fakeRepo) ClaimJobByRevision(c context.Context, id uuid.UUID, d time.Duration) (repository.ClaimedJob, bool, error) {
	return r.ClaimJob(c, id, d)
}
func (r *fakeRepo) ExtendLease(context.Context, uuid.UUID, time.Duration) error { return nil }
func (r *fakeRepo) LookupHashClaim(context.Context, string, uuid.UUID) (*repository.HashConflict, error) {
	return r.conflict, nil
}
func (r *fakeRepo) MarkRevisionPassed(_ context.Context, p repository.MarkPassedParams) error {
	r.passed = &p
	if r.passedCh != nil {
		select {
		case r.passedCh <- struct{}{}:
		default:
		}
	}
	return r.passErr
}
func (r *fakeRepo) RejectRevision(_ context.Context, p repository.RejectRevisionParams) error {
	r.rejected = &p
	return nil
}
func (r *fakeRepo) RequeueJob(_ context.Context, _ uuid.UUID, d time.Duration, _ string) error {
	r.backoff = d
	return nil
}
func (r *fakeRepo) MarkCheckFailed(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string) error {
	r.failed = true
	return nil
}
func (r *fakeRepo) FailExpiredExhaustedJobs(context.Context, int) (int, error) { return 0, nil }
func (r *fakeRepo) ListDueJobIDs(context.Context, int) ([]uuid.UUID, error)    { return nil, nil }

type fakeStore struct {
	storage.Client
	objects                        map[string][]byte
	openErr, promoteErr, deleteErr error
	promoted, deleted              int
	opened                         []storage.BucketKind
	deleteKeyErr                   map[string]error
}

func (s *fakeStore) Provider() string { return "minio" }
func (s *fakeStore) ContainerName(k storage.BucketKind) string {
	if k == storage.BucketQuarantine {
		return "quarantine"
	}
	return "resources"
}
func (s *fakeStore) OpenObject(_ context.Context, k storage.BucketKind, key string) (io.ReadCloser, storage.ObjectStat, error) {
	s.opened = append(s.opened, k)
	if s.openErr != nil {
		return nil, storage.ObjectStat{}, s.openErr
	}
	b, ok := s.objects[string(k)+key]
	if !ok {
		return nil, storage.ObjectStat{}, storage.ErrObjectNotFound
	}
	return io.NopCloser(bytes.NewReader(b)), storage.ObjectStat{SizeBytes: int64(len(b))}, nil
}
func (s *fakeStore) PromoteToClean(_ context.Context, key string) error {
	if s.promoteErr != nil {
		return s.promoteErr
	}
	s.promoted++
	if b, ok := s.objects["quarantine"+key]; ok {
		s.objects["clean"+key] = b
		delete(s.objects, "quarantine"+key)
	}
	return nil
}
func (s *fakeStore) DeleteObject(_ context.Context, k storage.BucketKind, key string) error {
	if err := s.deleteKeyErr[string(k)+key]; err != nil {
		return err
	}
	if s.deleteErr != nil {
		return s.deleteErr
	}
	s.deleted++
	delete(s.objects, string(k)+key)
	return nil
}
func TestRejectedPinnedRevisionDeletesIngressSources(t *testing.T) {
	for _, unavailable := range []bool{false, true} {
		t.Run(map[bool]string{false: "deleted", true: "source_delete_retries"}[unavailable], func(t *testing.T) {
			r, repo, store := setup(t)
			file := &repo.job.Files[0]
			payload := store.objects["quarantine"+file.ObjectKey]
			delete(store.objects, "quarantine"+file.ObjectKey)
			source := repo.job.ResourceID.String() + "/" + file.FileID.String()
			file.ObjectKey = repo.job.ResourceID.String() + "/" + repo.job.RevisionID.String() + "/" + file.FileID.String()
			store.objects["quarantine"+source] = payload
			store.objects["quarantine"+file.ObjectKey] = payload
			store.objects["quarantine/unrelated"] = []byte("another resource")
			r.clamav = fakeAV{scanner.ErrInfected}
			if unavailable {
				store.deleteKeyErr = map[string]error{"quarantine" + source: errors.New("storage unavailable")}
			}
			if err := r.ProcessJobByID(context.Background(), repo.job.JobID); err != nil {
				t.Fatal(err)
			}
			if unavailable {
				if repo.rejected != nil || repo.backoff != 15*time.Second || len(store.objects["quarantine"+file.ObjectKey]) == 0 {
					t.Fatal("source deletion failure must retry while preserving checked bytes")
				}
			} else if repo.rejected == nil || len(store.objects["quarantine"+source]) != 0 || len(store.objects["quarantine"+file.ObjectKey]) != 0 {
				t.Fatal("rejected file retained its signed ingress or pinned bytes")
			}
			if string(store.objects["quarantine/unrelated"]) != "another resource" {
				t.Fatal("deleted another resource's object")
			}
		})
	}
}

type fakeAV struct{ err error }

func (fakeAV) Ping(context.Context) error { return nil }
func (a fakeAV) ScanReader(context.Context, io.Reader, int64) (scanner.ScanResult, error) {
	status := scanner.AVClean
	if a.err != nil {
		status = scanner.AVError
	}
	if errors.Is(a.err, scanner.ErrInfected) {
		status = scanner.AVInfected
	}
	return scanner.ScanResult{Status: status}, a.err
}

type badExtractor struct{}

func (badExtractor) Extract(io.ReadSeeker, string, int) (string, int, error) {
	return "", 0, errors.New("parser failed")
}
func setup(t *testing.T) (*JobRunner, *fakeRepo, *fakeStore) {
	t.Helper()
	now := time.Now()
	b := []byte("%PDF-1.4\n%%EOF")
	f := repository.JobFileRecord{FileID: uuid.New(), RevisionID: uuid.New(), Slot: 1, OriginalName: "a.pdf", ByteSize: int64(len(b)), StorageProvider: "minio", StorageContainer: "quarantine", ObjectKey: "synthetic/file", UploadCompletedAt: &now}
	repo := &fakeRepo{job: repository.ClaimedJob{JobID: uuid.New(), ResourceID: uuid.New(), RevisionID: f.RevisionID, CourseID: uuid.New(), ContentKind: "files", Attempts: 1, Files: []repository.JobFileRecord{f}}, claimed: true}
	store := &fakeStore{objects: map[string][]byte{"quarantine" + f.ObjectKey: b}}
	r := NewJobRunner(repo, store, fakeAV{}, scanner.NewSignatureInspector(), extractor.NewTextExtractor(), nil, RunnerConfig{}, nil)
	return r, repo, store
}
func TestPipelineOutcomes(t *testing.T) {
	for _, name := range []string{"pass", "infected", "spoof", "missing", "network", "incomplete", "empty", "duplicate", "intra_duplicate", "race_duplicate", "promote_failure", "db_failure", "last_attempt", "extract_failure", "size_mismatch", "delete_failure", "clean_fallback"} {
		t.Run(name, func(t *testing.T) {
			r, repo, store := setup(t)
			switch name {
			case "infected":
				r.clamav = fakeAV{scanner.ErrInfected}
			case "spoof":
				store.objects["quarantine"+repo.job.Files[0].ObjectKey] = []byte(strings.Repeat("x", int(repo.job.Files[0].ByteSize)))
			case "missing":
				store.objects = map[string][]byte{}
			case "network":
				store.openErr = errors.New("storage unavailable")
			case "incomplete":
				repo.job.Files[0].UploadCompletedAt = nil
			case "empty":
				repo.job.Files = nil
			case "duplicate":
				repo.conflict = &repository.HashConflict{ExistingFileID: uuid.New(), ExistingResourceID: uuid.New()}
			case "intra_duplicate":
				f := repo.job.Files[0]
				f.FileID = uuid.New()
				f.Slot = 2
				repo.job.Files = append(repo.job.Files, f)
			case "race_duplicate":
				repo.passErr = &repository.HashDuplicateError{Conflict: repository.HashConflict{SHA256: "1ad2e2905ce96be6e9ddc4fbdad5d01576c395c556ba25489a10efc2b0f924f3", ExistingFileID: uuid.New(), ExistingResourceID: uuid.New()}}
			case "promote_failure":
				store.promoteErr = errors.New("unavailable")
			case "db_failure":
				repo.passErr = errors.New("unavailable")
			case "last_attempt":
				repo.job.Attempts = 4
				store.openErr = errors.New("unavailable")
			case "extract_failure":
				r.extractor = badExtractor{}
			case "size_mismatch":
				repo.job.Files[0].ByteSize++
			case "delete_failure":
				r.clamav = fakeAV{scanner.ErrInfected}
				store.deleteErr = errors.New("unavailable")
			case "clean_fallback":
				key := repo.job.Files[0].ObjectKey
				store.objects["clean"+key] = store.objects["quarantine"+key]
				delete(store.objects, "quarantine"+key)
			}
			if e := r.ProcessJobByID(context.Background(), repo.job.JobID); e != nil {
				t.Fatal(e)
			}
			switch name {
			case "pass", "extract_failure", "clean_fallback":
				if repo.passed == nil || len(repo.passed.Files) != 1 || store.promoted != 1 || repo.passed.Files[0].StorageContainer != "resources" {
					t.Fatal("not passed")
				}
			case "infected", "spoof", "incomplete", "empty", "duplicate", "intra_duplicate", "race_duplicate", "size_mismatch":
				if repo.rejected == nil {
					t.Fatal("not rejected")
				}
				if len(repo.job.Files) > 0 && store.deleted == 0 {
					t.Fatal("not deleted")
				}
			case "last_attempt":
				if !repo.failed {
					t.Fatal("not failed")
				}
			default:
				if repo.backoff != 15*time.Second {
					t.Fatal("not retried")
				}
			}
			if name == "db_failure" && len(store.objects) == 0 {
				t.Fatal("lost promoted bytes")
			}
			if name == "network" && len(store.opened) != 1 {
				t.Fatal("fell back on network failure")
			}
		})
	}
}
func TestLinksEventsCancellationAndRecovery(t *testing.T) {
	r, repo, _ := setup(t)
	repo.job.ContentKind = "link"
	repo.job.Files = nil
	link := "https://example.test/paper"
	repo.job.LinkURL = &link
	if e := r.ProcessRevisionByID(context.Background(), repo.job.RevisionID); e != nil || repo.passed == nil {
		t.Fatal(e)
	}
	for _, link := range []string{"ftp://example.test/x", "http:///empty", "https://example.test/a b"} {
		repo.job.LinkURL = &link
		repo.rejected = nil
		if e := r.ProcessJobByID(context.Background(), repo.job.JobID); e != nil || repo.rejected == nil {
			t.Fatal(e)
		}
	}
	p, _ := json.Marshal(events.ResourceCheckRequestedPayload{RevisionID: repo.job.RevisionID})
	env := events.EventEnvelope{EventID: uuid.New(), Topic: events.TopicResourceCheckRequested, Payload: p}
	if e := r.handleEvent(context.Background(), env); e != nil {
		t.Fatal(e)
	}
	env.Payload = []byte("bad")
	if e := r.handleEvent(context.Background(), env); !errors.Is(e, events.ErrPoisonMessage) {
		t.Fatal(e)
	}
	env.Payload = []byte("{}")
	if e := r.handleEvent(context.Background(), env); !errors.Is(e, events.ErrPoisonMessage) {
		t.Fatal(e)
	}
	repo.claimed = false
	if e := r.ProcessJobByID(context.Background(), repo.job.JobID); e != nil {
		t.Fatal(e)
	}
	repo.claimErr = errors.New("claim failed")
	if e := r.ProcessJobByID(context.Background(), repo.job.JobID); e == nil {
		t.Fatal("lost claim error")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if e := r.Run(ctx); e != nil {
		t.Fatal(e)
	}
	if e := r.ProcessJobByID(ctx, repo.job.JobID); e == nil {
		t.Fatal("ignored cancellation")
	}
	ctx, cancel = context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancel()
	if e := r.runSweeper(ctx); e != nil {
		t.Fatal(e)
	}
	if retryBackoff(2) != 45*time.Second || retryBackoff(3) != 120*time.Second {
		t.Fatal("backoff")
	}
	r.cfg.Concurrency = 5
	if r.Validate() == nil {
		t.Fatal("invalid concurrency")
	}
}

func TestFilePolicyEnforcesFormatAndControlsTitleFlags(t *testing.T) {
	policy := settings.FilePolicy{Attempts: 1, ExtractPages: 0, MaxBytes: 100, MaxFiles: 1,
		Formats: []string{"png"}, Similarity: 0.35, TitleFlags: false}
	ctx := context.WithValue(context.Background(), filePolicyKey{}, policy)
	runner, repo, _ := setup(t)
	if err := runner.ProcessJobByID(ctx, repo.job.JobID); err != nil || repo.rejected == nil || repo.passed != nil {
		t.Fatalf("PDF should be rejected under a PNG-only policy: %v", err)
	}
	policy.Formats = []string{"pdf"}
	ctx = context.WithValue(context.Background(), filePolicyKey{}, policy)
	runner, repo, _ = setup(t)
	if err := runner.ProcessJobByID(ctx, repo.job.JobID); err != nil || repo.passed == nil ||
		!repo.passed.SkipTitleFlags || repo.passed.SimilarityMin != 0.35 || repo.passed.Files[0].ExtractedPages != 0 {
		t.Fatalf("policy was not applied to the checked PDF: %#v, %v", repo.passed, err)
	}
	runner, repo, store := setup(t)
	store.openErr = errors.New("storage unavailable")
	if err := runner.ProcessJobByID(ctx, repo.job.JobID); err != nil || !repo.failed || repo.backoff != 0 {
		t.Fatalf("single-attempt policy did not finish the failed job: %v", err)
	}
}
