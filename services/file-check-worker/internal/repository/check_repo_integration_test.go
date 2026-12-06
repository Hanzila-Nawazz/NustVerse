//go:build integration

package repository

import (
	"context"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/nustverse/nustverse/services/pkg/config"
	"github.com/nustverse/nustverse/services/pkg/db"
)

type integrationFixture struct {
	pool, runtimePool                                  *db.Pool
	user, moderator, offering, kind, course, programme uuid.UUID
}

func integration(t *testing.T) integrationFixture {
	t.Helper()
	raw := os.Getenv("WORKER_TEST_DATABASE_URL")
	u, e := url.Parse(raw)
	if e != nil || os.Getenv("LOCAL_INTEGRATION") != "true" || u.Path != "/nustverse_workers_test" {
		t.Fatal("integration requires explicit disposable local database")
	}
	ip := net.ParseIP(u.Hostname())
	if ip == nil || !ip.IsLoopback() {
		t.Fatal("non-loopback database refused")
	}
	pool, e := db.NewPool(context.Background(), config.DatabaseConfig{URL: raw, MaxConns: 4, StatementTimeout: 5 * time.Second})
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(pool.Close)
	b, e := os.ReadFile(filepath.Join("..", "..", "..", "testdata", "worker-fixture.sql"))
	if e != nil {
		t.Fatal(e)
	}
	u.User = url.User("nustverse_scanner")
	runtimePool, e := db.NewPool(context.Background(), config.DatabaseConfig{URL: u.String(), MaxConns: 4, StatementTimeout: 5 * time.Second})
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(runtimePool.Close)
	f := integrationFixture{pool: pool, runtimePool: runtimePool}
	conn, e := pool.Raw.Acquire(context.Background())
	if e != nil {
		t.Fatal(e)
	}
	defer conn.Release()
	if _, e = conn.Exec(context.Background(), string(b[:strings.LastIndex(string(b), "SELECT uploader,")]), pgx.QueryExecModeSimpleProtocol); e != nil {
		t.Fatal(e)
	}
	if e = conn.QueryRow(context.Background(), `SELECT uploader,moderator,offering,kind,course,programme FROM worker_fixture`).Scan(&f.user, &f.moderator, &f.offering, &f.kind, &f.course, &f.programme); e != nil {
		t.Fatal(e)
	}
	if _, e = conn.Exec(context.Background(), `DROP TABLE worker_fixture`); e != nil {
		t.Fatal(e)
	}
	return f
}
func (f integrationFixture) exec(t *testing.T, q string, args ...any) {
	t.Helper()
	if _, e := f.pool.Raw.Exec(context.Background(), q, args...); e != nil {
		t.Fatal(e)
	}
}
func (f integrationFixture) resource(t *testing.T, files bool) (resource, revision, job, file uuid.UUID) {
	t.Helper()
	resource, revision, file = uuid.New(), uuid.New(), uuid.New()
	f.exec(t, `INSERT INTO public.resources(id,uploader_id,offering_id,resource_type_id,title) VALUES($1,$2,$3,$4,'Synthetic operating systems paper')`, resource, f.user, f.offering, f.kind)
	kind, link := "link", any("https://example.test/paper")
	if files {
		kind = "files"
		link = nil
	}
	f.exec(t, `INSERT INTO public.resource_revisions(id,resource_id,revision_number,content_kind,link_url,sharing_rights_confirmed_at) VALUES($1,$2,1,$3,$4,now())`, revision, resource, kind, link)
	f.exec(t, `UPDATE public.resources SET current_revision_id=$2 WHERE id=$1`, resource, revision)
	if files {
		f.exec(t, `INSERT INTO public.resource_files(id,revision_id,slot,original_name,byte_size,storage_provider,storage_container,object_key,upload_completed_at) VALUES($1,$2,1,'paper.pdf',13,'minio','quarantine',$3,now())`, file, revision, "synthetic/"+file.String())
	}
	var submission uuid.UUID
	if e := f.pool.Raw.QueryRow(context.Background(), `SELECT app_private.submit_resource($1,$2,$3)`, f.user, resource, uuid.New()).Scan(&submission); e != nil {
		t.Fatal(e)
	}
	if e := f.pool.Raw.QueryRow(context.Background(), `SELECT id FROM public.file_check_jobs WHERE revision_id=$1`, revision).Scan(&job); e != nil {
		t.Fatal(e)
	}
	return
}
func (f integrationFixture) assertStatus(t *testing.T, res uuid.UUID, want string) {
	t.Helper()
	var status string
	if e := f.pool.Raw.QueryRow(context.Background(), `SELECT status FROM public.resources WHERE id=$1`, res).Scan(&status); e != nil || status != want {
		t.Fatalf("status=%s want=%s error=%v", status, want, e)
	}
}
func TestPostgresChecksConcurrencyAndRecovery(t *testing.T) {
	f := integration(t)
	repo := NewCheckRepo(f.runtimePool)
	ctx := context.Background()
	resource, revision, job, file := f.resource(t, true)
	var wg sync.WaitGroup
	var mu sync.Mutex
	claims := 0
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, claimed, e := repo.ClaimJob(ctx, job, 3*time.Minute)
			if e != nil {
				t.Error(e)
			}
			if claimed {
				mu.Lock()
				claims++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if claims != 1 {
		t.Fatal("multiple claims", claims)
	}
	if e := repo.ExtendLease(WithAttempt(ctx, 1), job, 3*time.Minute); e != nil {
		t.Fatal(e)
	}
	hash := strings.Repeat("a", 64)
	pass := func(res, rev, j, fi uuid.UUID) error {
		return repo.MarkRevisionPassed(WithAttempt(ctx, 1), MarkPassedParams{JobID: j, ResourceID: res, RevisionID: rev, CourseID: f.course, Title: "Synthetic operating systems paper", SimilarityMin: 0.6, Files: []CheckedFileUpdate{{StorageContainer: "resources", FileID: fi, DetectedFormat: "pdf", SHA256: hash, AntivirusResult: "clean", ExtractedText: "Synthetic text", ExtractedPages: 1}}})
	}
	if e := pass(resource, revision, job, file); e != nil {
		t.Fatal(e)
	}
	f.assertStatus(t, resource, "processing")
	var contentJob uuid.UUID
	if e := f.pool.Raw.QueryRow(ctx, `SELECT entity_id FROM public.event_outbox WHERE topic='resource.content_check_requested' AND payload->>'revision_id'=$1`, revision.String()).Scan(&contentJob); e != nil {
		t.Fatal(e)
	}
	f.exec(t, `SELECT app_private.claim_content_check($1,$2)`, contentJob, revision)
	f.exec(t, `SELECT app_private.complete_content_check($1,1,'local',0.1,NULL)`, contentJob)
	f.assertStatus(t, resource, "pending_review")
	var container string
	if e := f.pool.Raw.QueryRow(ctx, `SELECT storage_container FROM public.resource_files WHERE id=$1`, file).Scan(&container); e != nil || container != "resources" {
		t.Fatalf("promoted container=%s error=%v", container, e)
	}
	if _, claimed, e := repo.ClaimJob(ctx, job, time.Minute); e != nil || claimed {
		t.Fatal(claimed, e)
	}
	c, e := repo.LookupHashClaim(ctx, hash, uuid.New())
	if e != nil || c == nil || c.ExistingFileID != file {
		t.Fatal(c, e)
	}
	r2, v2, j2, file2 := f.resource(t, true)
	if _, claimed, e := repo.ClaimJobByRevision(ctx, v2, 3*time.Minute); e != nil || !claimed {
		t.Fatal(claimed, e)
	}
	if e := pass(r2, v2, j2, file2); e == nil {
		t.Fatal("duplicate accepted")
	} else if _, ok := e.(*HashDuplicateError); !ok {
		t.Fatal(e)
	}
	f.assertStatus(t, r2, "processing")
	if e := repo.RejectRevision(WithAttempt(ctx, 1), RejectRevisionParams{JobID: j2, ResourceID: r2, RevisionID: v2, Reason: "Duplicate uploaded file", Files: []RejectedFileUpdate{{FileID: file2, AntivirusResult: "clean", SHA256: &hash, DuplicateOfFileID: &file}}}); e != nil {
		t.Fatal(e)
	}
	f.assertStatus(t, r2, "rejected")
	r3, v3, j3, _ := f.resource(t, false)
	if _, claimed, e := repo.ClaimJob(ctx, j3, time.Minute); e != nil || !claimed {
		t.Fatal(e)
	}
	if e := repo.MarkRevisionPassed(WithAttempt(ctx, 1), MarkPassedParams{JobID: j3, ResourceID: r3, RevisionID: v3, CourseID: f.course, Title: "Synthetic operating systems paper", SimilarityMin: 0.6}); e != nil {
		t.Fatal(e)
	}
	var flags int
	if e := f.pool.Raw.QueryRow(ctx, `SELECT count(*) FROM public.resource_duplicate_flags WHERE resource_id=$1`, r3).Scan(&flags); e != nil || flags < 1 {
		t.Fatal(flags, e)
	}
	r4, v4, j4, _ := f.resource(t, false)
	if _, _, e := repo.ClaimJob(ctx, j4, time.Minute); e != nil {
		t.Fatal(e)
	}
	if e := repo.RequeueJob(WithAttempt(ctx, 1), j4, time.Millisecond, "retry"); e != nil {
		t.Fatal(e)
	}
	f.exec(t, `UPDATE public.file_check_jobs SET available_at=now()-interval '1 second' WHERE id=$1`, j4)
	ids, e := repo.ListDueJobIDs(ctx, 20)
	if e != nil || len(ids) == 0 {
		t.Fatal(ids, e)
	}
	if _, _, e = repo.ClaimJob(ctx, j4, time.Minute); e != nil {
		t.Fatal(e)
	}
	if e := repo.MarkCheckFailed(WithAttempt(ctx, 2), j4, r4, v4, "exhausted"); e != nil {
		t.Fatal(e)
	}
	f.assertStatus(t, r4, "check_failed")
	r5, _, j5, _ := f.resource(t, false)
	f.exec(t, `UPDATE public.file_check_jobs SET state='running',attempts=4,lease_until=now()-interval '1 second' WHERE id=$1`, j5)
	if n, e := repo.FailExpiredExhaustedJobs(ctx, 10); e != nil || n != 1 {
		t.Fatal(n, e)
	}
	f.assertStatus(t, r5, "check_failed")
	var events int
	if e := f.pool.Raw.QueryRow(ctx, `SELECT count(*) FROM public.event_outbox WHERE entity_id=$1`, resource).Scan(&events); e != nil || events < 2 {
		t.Fatal("missing durable events", events, e)
	}
	// Distinct resource locks must still arbitrate a simultaneous SHA claim through the unique index.
	r6, v6, j6, f6 := f.resource(t, true)
	r7, v7, j7, f7 := f.resource(t, true)
	for _, id := range []uuid.UUID{j6, j7} {
		if _, claimed, e := repo.ClaimJob(ctx, id, time.Minute); e != nil || !claimed {
			t.Fatal(claimed, e)
		}
	}
	hash = strings.Repeat("b", 64)
	outcomes := make(chan error, 2)
	go func() { outcomes <- pass(r6, v6, j6, f6) }()
	go func() { outcomes <- pass(r7, v7, j7, f7) }()
	wins, duplicates := 0, 0
	for range 2 {
		e := <-outcomes
		if e == nil {
			wins++
		} else if _, ok := e.(*HashDuplicateError); ok {
			duplicates++
		} else {
			t.Fatal(e)
		}
	}
	if wins != 1 || duplicates != 1 {
		t.Fatal("simultaneous hashes not arbitrated", wins, duplicates)
	}

}
