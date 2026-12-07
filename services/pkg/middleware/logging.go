// Package middleware retains the shared worker logger import path.
package middleware

import (
	"io"
	"log/slog"
	"os"
	"strings"
)

func NewLogger(serviceName, env, level string) *slog.Logger {
	return newLogger(os.Stdout, serviceName, env, level)
}
func newLogger(w io.Writer, serviceName, env, level string) *slog.Logger {
	var l slog.Level
	if err := l.UnmarshalText([]byte(strings.ToUpper(level))); err != nil {
		l = slog.LevelInfo
	}
	return slog.New(slog.NewJSONHandler(w, &slog.HandlerOptions{Level: l, ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
		key := strings.ToLower(a.Key)
		for _, name := range append(append([]string(nil), groups...), a.Key) {
			if sensitiveKey(name) {
				return slog.String(a.Key, "[REDACTED]")
			}
		}
		// Error messages from transports can contain credentials or student content.
		if key == "error" || key == "err" || a.Value.Kind() == slog.KindAny && isError(a.Value.Any()) {
			return slog.String(a.Key, "operation failed")
		}
		return a
	}})).With("service", serviceName, "environment", env)
}
func isError(v any) bool { _, ok := v.(error); return ok }

func sensitiveKey(key string) bool {
	key = strings.ToLower(key)
	for _, part := range []string{"password", "secret", "token", "email", "dsn", "url", "access_key", "content", "config", "credential", "authorization"} {
		if strings.Contains(key, part) {
			return true
		}
	}
	return false
}
