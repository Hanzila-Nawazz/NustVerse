# `services/pkg/middleware/logging.go`

## Exports
Import log/slog, os, io, strings. Retain package middleware only for existing worker imports.
Export NewLogger(serviceName,env,level string)*slog.Logger using slog.NewJSONHandler stdout,
level debug/info/warn/error, attributes service/environment. No HTTP middleware functions, JWT or Redis.
Never log raw DSNs, passwords, student emails, file content, signed URLs or tokens. Worker logs carry
job/event/resource IDs, outcome, retry attempt, safe error code and elapsed_ms. Tests capture JSON output,
level filtering, contextual IDs and redaction of known sensitive config/error inputs.
