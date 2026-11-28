package events

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/nustverse/nustverse/services/pkg/config"
	"github.com/nustverse/nustverse/services/pkg/db"
)

const (
	defaultOutboxPollInterval = 500 * time.Millisecond
	defaultOutboxBatchSize    = 50
	maxOutboxBatchSize        = 500
	defaultBatchTimeout       = 5 * time.Second
	maxBackoffInterval        = 10 * time.Second
)

type outboxStore interface {
	WithTx(context.Context, func(pgx.Tx) error) error
	WithReadTx(context.Context, func(pgx.Tx) error) error
}
type OutboxRelay struct {
	pool         outboxStore
	pub          Publisher
	pollInterval time.Duration
	batchSize    int
	logger       *slog.Logger
}
type outboxRow struct {
	ID        uuid.UUID
	Topic     string
	EntityID  uuid.UUID
	Payload   json.RawMessage
	CreatedAt time.Time
}

func NewOutboxRelay(pool *db.Pool, pub Publisher, cfg config.NATSConfig, logger *slog.Logger) *OutboxRelay {
	poll := cfg.OutboxPollInterval
	if poll <= 0 {
		poll = defaultOutboxPollInterval
	}
	batch := cfg.OutboxBatchSize
	if batch <= 0 {
		batch = defaultOutboxBatchSize
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &OutboxRelay{pool: pool, pub: pub, pollInterval: poll, batchSize: min(batch, maxOutboxBatchSize), logger: logger}
}
func nextBackoff(current, base time.Duration) time.Duration {
	if base <= 0 {
		base = defaultOutboxPollInterval
	}
	if current < base {
		return min(base, maxBackoffInterval)
	}
	if current >= maxBackoffInterval/2 {
		return maxBackoffInterval
	}
	return min(current*2, maxBackoffInterval)
}
func (r *OutboxRelay) Run(ctx context.Context) error {
	backoff := time.Duration(0)
	for ctx.Err() == nil {
		bounded, cancel := context.WithTimeout(ctx, defaultBatchTimeout)
		processed, err := r.RelayOnce(bounded)
		cancel()
		if ctx.Err() != nil {
			return nil
		}
		wait := r.pollInterval
		if err != nil {
			r.logger.Warn("outbox relay failed", "processed", processed, "error_code", "relay_failed")
			backoff = nextBackoff(backoff, r.pollInterval)
			wait = backoff
		} else {
			backoff = 0
			if processed == r.batchSize {
				continue
			}
		}
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil
		case <-timer.C:
		}
	}
	return nil
}
func (r *OutboxRelay) RelayOnce(ctx context.Context) (int, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	work, cancel := context.WithTimeout(ctx, defaultBatchTimeout)
	defer cancel()
	// Keep the transaction alive just long enough to record accepted publishes on shutdown.
	txCtx, txCancel := context.WithTimeout(context.WithoutCancel(ctx), defaultBatchTimeout+2*time.Second)
	defer txCancel()
	var published []uuid.UUID
	var publishErr error
	err := r.pool.WithTx(txCtx, func(tx pgx.Tx) error {
		rows, err := tx.Query(work, `SELECT id, topic, entity_id, payload, created_at FROM public.event_outbox WHERE delivered_at IS NULL ORDER BY created_at ASC, id ASC LIMIT $1 FOR UPDATE SKIP LOCKED`, r.batchSize)
		if err != nil {
			return err
		}
		var claimed []outboxRow
		for rows.Next() {
			var row outboxRow
			if err = rows.Scan(&row.ID, &row.Topic, &row.EntityID, &row.Payload, &row.CreatedAt); err != nil {
				rows.Close()
				return err
			}
			claimed = append(claimed, row)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		for _, row := range claimed {
			if err = work.Err(); err != nil {
				publishErr = err
				break
			}
			env := EventEnvelope{EventID: row.ID, Topic: row.Topic, EntityID: row.EntityID, Payload: row.Payload, CreatedAt: row.CreatedAt}
			if err = r.pub.Publish(work, env); err != nil {
				publishErr = err
				if errors.Is(err, ErrInvalidTopic) {
					r.logger.Error("invalid outbox topic", "event_id", row.ID.String())
				}
				break
			}
			published = append(published, row.ID)
		}
		if len(published) > 0 {
			cleanup, cleanupCancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			defer cleanupCancel()
			_, err = tx.Exec(cleanup, `UPDATE public.event_outbox SET delivered_at = now() WHERE id = ANY($1::uuid[])`, published)
			return err
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return len(published), publishErr
}
func (r *OutboxRelay) PendingCount(ctx context.Context) (int64, error) {
	var count int64
	err := r.pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(*) FROM public.event_outbox WHERE delivered_at IS NULL`).Scan(&count)
	})
	return count, err
}
