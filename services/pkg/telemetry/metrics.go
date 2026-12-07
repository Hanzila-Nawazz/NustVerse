package telemetry

import (
	"fmt"
	"math"
	"net/http"
	"sync/atomic"
)

type Metrics struct {
	service   string
	processed [4]atomic.Uint64
	retries   atomic.Uint64
	backlog   atomic.Int64
	duration  atomic.Uint64
	count     atomic.Uint64
}

func NewMetrics(service string) *Metrics {
	if service != "file-check-worker" && service != "notification-worker" {
		service = "unknown"
	}
	return &Metrics{service: service}
}
func (m *Metrics) ObserveJob(outcome string, seconds float64) {
	idx := -1
	for i, s := range []string{"success", "rejected", "transient", "failed"} {
		if outcome == s {
			idx = i
			break
		}
	}
	if idx < 0 || seconds < 0 || math.IsNaN(seconds) || math.IsInf(seconds, 0) {
		return
	}
	m.processed[idx].Add(1)
	m.count.Add(1)
	for {
		old := m.duration.Load()
		if m.duration.CompareAndSwap(old, math.Float64bits(math.Float64frombits(old)+seconds)) {
			break
		}
	}
}
func (m *Metrics) AddRetry()          { m.retries.Add(1) }
func (m *Metrics) SetBacklog(n int64) { m.backlog.Store(max(0, n)) }
func (m *Metrics) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		_, _ = fmt.Fprintln(w, "# TYPE nustverse_jobs_processed_total counter")
		for i, s := range []string{"success", "rejected", "transient", "failed"} {
			_, _ = fmt.Fprintf(w, "nustverse_jobs_processed_total{service=%q,outcome=%q} %d\n", m.service, s, m.processed[i].Load())
		}
		_, _ = fmt.Fprintf(w, "# TYPE nustverse_job_retries_total counter\nnustverse_job_retries_total{service=%q} %d\n# TYPE nustverse_job_duration_seconds summary\nnustverse_job_duration_seconds_sum{service=%q} %g\nnustverse_job_duration_seconds_count{service=%q} %d\n# TYPE nustverse_outbox_backlog gauge\nnustverse_outbox_backlog{service=%q} %d\n", m.service, m.retries.Load(), m.service, math.Float64frombits(m.duration.Load()), m.service, m.count.Load(), m.service, m.backlog.Load())
	})
}
