// Package settings loads typed policy snapshots with NATS invalidation and a bounded cache.
package settings

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

const maxAge = 10 * time.Second

type Querier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

type Cache[T any] struct {
	db     Querier
	groups []string
	mu     sync.Mutex
	until  time.Time
	value  T
}

func NewCache[T any](db Querier, groups ...string) *Cache[T] {
	return &Cache[T]{db: db, groups: groups}
}

func (c *Cache[T]) Invalidate() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.until = time.Time{}
}

func (c *Cache[T]) Get(ctx context.Context) (T, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if time.Now().Before(c.until) {
		return c.value, nil
	}
	var raw []byte
	var value T
	err := c.db.QueryRow(ctx, `SELECT jsonb_object_agg(key,value) FROM public.app_settings
		WHERE split_part(key,'.',1)=ANY($1::text[])`, c.groups).Scan(&raw)
	if err != nil {
		return value, err
	}
	if err = json.Unmarshal(raw, &value); err != nil {
		return value, err
	}
	c.value, c.until = value, time.Now().Add(maxAge)
	return value, nil
}

type FilePolicy struct {
	Attempts     int16    `json:"checks.attempts"`
	ExtractPages int      `json:"checks.extract_pages"`
	Similarity   float32  `json:"checks.title_similarity"`
	TitleFlags   bool     `json:"checks.title_flags"`
	MaxBytes     int64    `json:"uploads.max_bytes"`
	MaxFiles     int      `json:"uploads.max_files"`
	Formats      []string `json:"uploads.formats"`
}

type NotificationPolicy struct {
	DigestHour      int    `json:"notifications.digest_hour"`
	DigestMinute    int    `json:"notifications.digest_minute"`
	DigestTimezone  string `json:"notifications.digest_timezone"`
	EmailAttempts   int    `json:"notifications.email_attempts"`
	UploaderInbox   bool   `json:"notifications.uploader_inbox"`
	ModeratorInbox  bool   `json:"notifications.moderator_inbox"`
	CourseInbox     bool   `json:"notifications.course_inbox"`
	DecisionEmail   bool   `json:"notifications.decision_email"`
	DigestEmail     bool   `json:"notifications.digest_email"`
	ChangesSubject  string `json:"notifications.changes_requested_subject"`
	ChangesBody     string `json:"notifications.changes_requested_body"`
	RejectedSubject string `json:"notifications.rejected_subject"`
	RejectedBody    string `json:"notifications.rejected_body"`
	DigestSubject   string `json:"notifications.digest_subject"`
	DigestBody      string `json:"notifications.digest_body"`
}
