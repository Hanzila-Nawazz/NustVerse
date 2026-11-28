package middleware

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

func TestLoggerLevelsContextAndRedaction(t *testing.T) {
	for _, level := range []string{"debug", "info", "warn", "error", "invalid"} {
		t.Run(level, func(t *testing.T) {
			var out bytes.Buffer
			l := newLogger(&out, "notification-worker", "local", level).With("event_id", "synthetic-event")
			l.Debug("debug")
			if (level == "debug") != (out.Len() > 0) {
				t.Fatal("level filtering")
			}
			out.Reset()
			l.Error("delivery failed", "password", "private-value", "database_url", "private-value", "email", "private-value", "error", errors.New("private-value"), "config", map[string]string{"dsn": "private-value"}, slog.Group("nested", "token", "private-value"), slog.Group("credentials", "value", "private-value"))
			if strings.Contains(out.String(), "private-value") {
				t.Fatal("secret leaked")
			}
			var record map[string]any
			if err := json.Unmarshal(out.Bytes(), &record); err != nil {
				t.Fatal(err)
			}
			if record["service"] != "notification-worker" || record["environment"] != "local" || record["event_id"] != "synthetic-event" {
				t.Fatal(record)
			}
		})
	}
	if NewLogger("file-check-worker", "local", "info") == nil {
		t.Fatal("nil logger")
	}
}
