package settings

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

type row struct {
	data string
	err  error
}

func (r row) Scan(dest ...any) error {
	*(dest[0].(*[]byte)) = []byte(r.data)
	return r.err
}

type source struct {
	row   row
	calls int
}

func (s *source) QueryRow(context.Context, string, ...any) pgx.Row {
	s.calls++
	return s.row
}

func TestCacheRefreshesAndPropagatesFailures(t *testing.T) {
	ctx := context.Background()
	src := &source{row: row{data: `{"checks.title_flags":true,"checks.attempts":2,"uploads.formats":["pdf"]}`}}
	cache := NewCache[FilePolicy](src, "checks", "uploads")
	first, err := cache.Get(ctx)
	if err != nil || !first.TitleFlags || first.Attempts != 2 || len(first.Formats) != 1 {
		t.Fatalf("invalid snapshot: %#v, %v", first, err)
	}
	src.row.data = `{"checks.title_flags":false,"checks.attempts":1}`
	cached, err := cache.Get(ctx)
	if err != nil || src.calls != 1 || cached.Attempts != 2 {
		t.Fatalf("unexpected refresh before invalidation: %#v, %v", cached, err)
	}
	cache.Invalidate()
	current, err := cache.Get(ctx)
	if err != nil || src.calls != 2 || current.TitleFlags || current.Attempts != 1 {
		t.Fatalf("invalid refreshed snapshot: %#v, %v", current, err)
	}
	cache.until = time.Now().Add(-time.Second)
	src.row.err = errors.New("database unavailable")
	if _, err = cache.Get(ctx); err == nil {
		t.Fatal("expired snapshot masked dependency failure")
	}
	src.row = row{data: `{"checks.attempts":"bad"}`}
	if _, err = cache.Get(ctx); err == nil {
		t.Fatal("invalid setting type was accepted")
	}
}
