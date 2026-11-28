package telemetry

import (
	"math"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestMetricsConcurrentAndBoundedLabels(t *testing.T) {
	m := NewMetrics("notification-worker")
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 100 {
				m.ObserveJob("success", 0.5)
				m.AddRetry()
			}
		}()
	}
	wg.Wait()
	m.SetBacklog(7)
	m.ObserveJob("student@example.test", 1)
	m.ObserveJob("failed", math.NaN())
	m.ObserveJob("failed", math.Inf(1))
	m.ObserveJob("failed", -1)
	w := httptest.NewRecorder()
	m.Handler().ServeHTTP(w, httptest.NewRequest("GET", "/metrics", nil))
	body := w.Body.String()
	for _, line := range []string{`nustverse_jobs_processed_total{service="notification-worker",outcome="success"} 2000`, `nustverse_job_retries_total{service="notification-worker"} 2000`, `nustverse_job_duration_seconds_sum{service="notification-worker"} 1000`, `nustverse_job_duration_seconds_count{service="notification-worker"} 2000`, `nustverse_outbox_backlog{service="notification-worker"} 7`} {
		if !strings.Contains(body, line) {
			t.Errorf("missing %s", line)
		}
	}
	if strings.Contains(body, "example.test") {
		t.Fatal("unbounded label")
	}
	bad := NewMetrics("evil\"\nlabel")
	bad.SetBacklog(-1)
	w = httptest.NewRecorder()
	bad.Handler().ServeHTTP(w, httptest.NewRequest("GET", "/metrics", nil))
	if strings.Contains(w.Body.String(), "evil") || bad.backlog.Load() != 0 {
		t.Fatal("unbounded service/backlog")
	}
}
