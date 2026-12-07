# `services/pkg/telemetry/metrics.go`

## Exports and behavior
Export type Metrics with atomic counters/gauges, NewMetrics(service string)*Metrics,
(*Metrics).ObserveJob(outcome string,seconds float64), AddRetry(), SetBacklog(int64), Handler()http.Handler.
Serve internal GET /metrics text/plain Prometheus exposition, mounted by worker probe server on HEALTH_ADDR.
Bounded label values outcome success/rejected/transient/failed, service from static allowlist;
never user/resource IDs, emails or filenames as labels. Runtime metrics use standard library only.
Expose processed total, retries, duration sum/count and backlog. ServeHealth adds optional metrics handler
via a separate exported ServeHealthWithMetrics(ctx,addr,checker,metrics,logger) helper without changing
existing ServeHealth signature. No push gateway. Tests parse exposition, escaping, concurrent counters,
no high-cardinality data and health readiness independent of scrape.
