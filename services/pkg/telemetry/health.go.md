# `services/pkg/telemetry/health.go`

## Exports and HTTP surface
Use net/http ServeMux, encoding/json, context, slog, sync/atomic, time; no Chi or Redis imports.
Export Pinger interface {Ping(context.Context)error}; CheckFunc func(context.Context)error;
DependencyCheck {Name string;Timeout time.Duration;Check CheckFunc}; Checker; HealthReport;
NewChecker(serviceName,version string,logger *slog.Logger,checks ...DependencyCheck)*Checker;
(*Checker).AddCheck, SetDraining(bool), IsDraining()bool, CheckReady(context.Context)(bool,HealthReport),
LivenessHandler()http.HandlerFunc, ReadinessHandler()http.HandlerFunc;
PingerCheck(name string,timeout time.Duration,p Pinger)DependencyCheck;
FuncCheck(name string,timeout time.Duration,fn CheckFunc)DependencyCheck;
ServeHealth(ctx context.Context,addr string,checker *Checker,logger *slog.Logger)error.
Internal GET /healthz process-only200, /readyz bounded dependency checks200 or503/draining.
No application endpoints, no Kong route, no published worker port. Bound server timeouts/header sizes,
shutdown with context and 5s budget. JSON safe dependency status only, never raw errors.
Tests: probes without JWT, dependency timeout/failure, draining503, concurrent AddCheck, graceful close.

## Concrete report and synchronization
HealthReport has JSON service, version, status and optional dependencies (name -> ok, timeout
or unavailable). Checker protects check registration with an RWMutex, snapshots checks for each
request, and runs independent checks concurrently with per-check deadlines. Check functions must
honor context cancellation so their own work stops after timeout. Re-registering a name replaces
its prior check. Internal server route patterns match GET only, with 8KiB headers, 2s header,
5s read/write and 30s idle timeouts.
