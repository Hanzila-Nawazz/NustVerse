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
	u.User = url.User("nustverse_notification")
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
func TestPostgresDeliveryFanoutClaimsAndDigests(t *testing.T) {
	f := integration(t)
	repo := NewDeliveryRepo(f.runtimePool)
	ctx := context.Background()
	res, rev, job, _ := f.resource(t, false)
	f.exec(t, `UPDATE public.resource_revisions SET check_status='passed' WHERE id=$1`, rev)
	f.exec(t, `SELECT app_private.queue_content_check($1)`, rev)
	f.exec(t, `SELECT app_private.complete_content_check(
		(app_private.claim_content_check(NULL,$1)->>'id')::uuid,1,'local',0.1,NULL)`, rev)
	f.exec(t, `UPDATE public.file_check_jobs SET state='succeeded',completed_at=now() WHERE id=$1`, job)
	var event uuid.UUID
	if e := f.pool.Raw.QueryRow(ctx, `SELECT id FROM public.event_outbox WHERE entity_id=$1 AND payload->>'to'='pending_review'`, res).Scan(&event); e != nil {
		t.Fatal(e)
	}
	loaded, found, e := repo.LoadResourceContext(ctx, res)
	if e != nil || !found || loaded.Title == "" {
		t.Fatal(loaded, found, e)
	}
	mods, e := repo.ListScopedModeratorIDs(ctx, f.course, f.user)
	if e != nil || len(mods) != 1 || mods[0] != f.moderator {
		t.Fatal(mods, e)
	}
	followers, e := repo.ListCourseFollowerIDs(ctx, f.course, f.user)
	if e != nil || len(followers) != 1 {
		t.Fatal(followers, e)
	}
	for _, want := range []int64{1, 0} {
		n, e := repo.CreateInboxNotifications(ctx, event, []uuid.UUID{f.user}, "resource_pending_review")
		if e != nil || n != want {
			t.Fatalf("inbox count=%d want=%d error=%v", n, want, e)
		}
	}
	f.exec(t, `UPDATE public.resources SET pending_since=now()-interval '73 hours' WHERE id=$1`, res)
	pending, escalated, e := repo.LoadModeratorDigestCounts(ctx, f.moderator)
	if e != nil || pending != 1 || escalated != 1 {
		t.Fatal(pending, escalated, e)
	}
	date := time.Now().UTC()
	var wg sync.WaitGroup
	var mu sync.Mutex
	inserted := 0
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			n, e := repo.EnqueueDailyModeratorDigests(ctx, date)
			if e != nil {
				t.Error(e)
			}
			mu.Lock()
			inserted += n
			mu.Unlock()
		}()
	}
	wg.Wait()
	if inserted != 1 {
		t.Fatal("digest deduplication", inserted)
	}
	f.exec(t, `SELECT app_private.review_resource($1,$2,'rejected','Synthetic reason')`, f.moderator, res)
	if e = f.pool.Raw.QueryRow(ctx, `SELECT id FROM public.event_outbox WHERE entity_id=$1 AND payload->>'to'='rejected'`, res).Scan(&event); e != nil {
		t.Fatal(e)
	}
	email, e := repo.EnqueueEmailDelivery(ctx, f.user, event, "rejected")
	if e != nil || email == nil || email.Reason == nil || *email.Reason != "Synthetic reason" {
		t.Fatal(email, e)
	}
	if dupe, e := repo.EnqueueEmailDelivery(ctx, f.user, event, "rejected"); e != nil || dupe != nil {
		t.Fatal(dupe, e)
	}
	if e := repo.ScheduleEmailRetry(WithAttempt(ctx, 1), email.ID, time.Millisecond, "temporary"); e != nil {
		t.Fatal(e)
	}
	f.exec(t, `UPDATE public.email_deliveries SET available_at=now()-interval '1 second' WHERE id=$1`, email.ID)
	claimed := map[uuid.UUID]bool{}
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			jobs, e := repo.ClaimDueEmailDeliveries(ctx, 20, time.Minute)
			if e != nil {
				t.Error(e)
			}
			mu.Lock()
			defer mu.Unlock()
			for _, j := range jobs {
				if claimed[j.ID] {
					t.Error("overlapping email claims")
				}
				claimed[j.ID] = true
				if e = repo.MarkEmailSent(WithAttempt(ctx, j.Attempts), j.ID); e != nil {
					t.Error(e)
				}
			}
		}()
	}
	wg.Wait()
	if len(claimed) != 2 {
		t.Fatal("missing digest or event email", claimed)
	}
	f.exec(t, `INSERT INTO public.notification_preferences(user_id,email_enabled) VALUES($1,false)`, f.user)
	if e = f.pool.Raw.QueryRow(ctx, `INSERT INTO public.event_outbox(topic,entity_id,payload) VALUES('resource.status_changed',$1,'{"to":"rejected"}') RETURNING id`, res).Scan(&event); e != nil {
		t.Fatal(e)
	}
	if email, e = repo.EnqueueEmailDelivery(ctx, f.user, event, "rejected"); e != nil || email != nil {
		t.Fatal("optout ignored", email, e)
	}
	if _, found, e := repo.LoadResourceContext(ctx, uuid.New()); e != nil || found {
		t.Fatal(found, e)
	}
	var exhausted uuid.UUID
	if e = f.pool.Raw.QueryRow(ctx, `INSERT INTO public.email_deliveries(user_id,kind,digest_date,attempts,available_at) VALUES($1,'moderator_digest',current_date+3,5,now()-interval '1 second') RETURNING id`, f.moderator).Scan(&exhausted); e != nil {
		t.Fatal(e)
	}
	if jobs, e := repo.ClaimDueEmailDeliveries(ctx, 10, time.Minute); e != nil || len(jobs) != 0 {
		t.Fatal(jobs, e)
	}
	var stopped bool
	if e = f.pool.Raw.QueryRow(ctx, `SELECT available_at='infinity'::timestamptz AND sent_at IS NULL AND last_error IS NOT NULL FROM public.email_deliveries WHERE id=$1`, exhausted).Scan(&stopped); e != nil || !stopped {
		t.Fatal("final-attempt crash not recovered", stopped, e)
	}

}
