// Package config loads service-specific worker configuration without network access.
package config

import (
	"errors"
	"fmt"
	"net"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode"
)

type Config struct {
	Server   ServerConfig
	Database DatabaseConfig
	NATS     NATSConfig
	Storage  StorageConfig
	ClamAV   ClamAVConfig
	SMTP     SMTPConfig
}
type ServerConfig struct {
	Env, LogLevel, Host, Port                  string
	CORSAllowedOrigins                         []string
	TrustProxy                                 bool
	ReadTimeout, WriteTimeout, ShutdownTimeout time.Duration
}
type DatabaseConfig struct {
	URL                string
	RequireTLS         bool
	MaxConns, MinConns int32
	StatementTimeout   time.Duration
}
type NATSConfig struct {
	URL, StreamName, SubjectPrefix     string
	ConnectTimeout, OutboxPollInterval time.Duration
	OutboxBatchSize                    int
}
type StorageConfig struct {
	Provider, Endpoint, PublicEndpoint, Region                  string
	UseSSL                                                      bool
	AccessKeyID, SecretAccessKey, QuarantineBucket, CleanBucket string
	UploadURLTTL, DownloadURLTTL                                time.Duration
}
type ClamAVConfig struct {
	Addr                     string
	DialTimeout, ScanTimeout time.Duration
	ChunkSize                int
}
type SMTPConfig struct {
	Host                  string
	Port                  int
	Username, Password    string
	UseTLS                bool
	FromAddress, FromName string
}

func (c ServerConfig) Addr() string { return net.JoinHostPort(c.Host, c.Port) }

func Load(serviceName string) (Config, error) {
	var c Config
	var errs []error
	str := func(key, def string) string {
		if v, ok := os.LookupEnv(key); ok {
			return strings.TrimSpace(v)
		}
		return def
	}
	number := func(key string, def int) int {
		v, e := strconv.Atoi(str(key, strconv.Itoa(def)))
		if e != nil {
			errs = append(errs, fmt.Errorf("%s must be an integer", key))
		}
		return v
	}
	boolean := func(key string, def bool) bool {
		v, e := strconv.ParseBool(str(key, strconv.FormatBool(def)))
		if e != nil {
			errs = append(errs, fmt.Errorf("%s must be a boolean", key))
		}
		return v
	}
	duration := func(key string, def time.Duration) time.Duration {
		v, e := time.ParseDuration(str(key, def.String()))
		if e != nil {
			errs = append(errs, fmt.Errorf("%s must be a duration", key))
		}
		return v
	}
	c.Server = ServerConfig{Env: str("APP_ENV", "local"), LogLevel: str("LOG_LEVEL", "info"), Host: str("HOST", "0.0.0.0"), Port: str("PORT", "8080"), ShutdownTimeout: duration("SHUTDOWN_TIMEOUT", 30*time.Second)}
	maxConns, minConns := number("DB_MAX_CONNS", 4), number("DB_MIN_CONNS", 0)
	if maxConns > 2147483647 || minConns > 2147483647 || maxConns < 0 || minConns < 0 {
		errs = append(errs, errors.New("DB_MAX_CONNS/DB_MIN_CONNS out of range"))
	}
	c.Database = DatabaseConfig{URL: str("DATABASE_URL", ""), RequireTLS: boolean("DB_REQUIRE_TLS", c.Server.Env != "local"), MaxConns: int32(maxConns), MinConns: int32(minConns), StatementTimeout: duration("DB_STATEMENT_TIMEOUT", 5*time.Second)}
	c.NATS = NATSConfig{URL: str("NATS_URL", ""), StreamName: str("NATS_STREAM_NAME", "NUSTVERSE_EVENTS"), SubjectPrefix: strings.TrimRight(str("NATS_SUBJECT_PREFIX", "nustverse"), "."), ConnectTimeout: duration("NATS_CONNECT_TIMEOUT", 5*time.Second), OutboxPollInterval: duration("OUTBOX_POLL_INTERVAL", 500*time.Millisecond), OutboxBatchSize: number("OUTBOX_BATCH_SIZE", 50)}
	if serviceName == "file-check-worker" {
		c.Storage = StorageConfig{Provider: str("STORAGE_PROVIDER", "minio"), Endpoint: str("STORAGE_ENDPOINT", ""), Region: str("STORAGE_REGION", "us-east-1"), UseSSL: boolean("STORAGE_USE_SSL", c.Server.Env != "local"), AccessKeyID: str("STORAGE_ACCESS_KEY", ""), SecretAccessKey: os.Getenv("STORAGE_SECRET_KEY"), QuarantineBucket: str("STORAGE_QUARANTINE_BUCKET", "quarantine"), CleanBucket: str("STORAGE_CLEAN_BUCKET", "resources")}
		c.ClamAV = ClamAVConfig{Addr: str("CLAMAV_ADDR", ""), DialTimeout: duration("CLAMAV_DIAL_TIMEOUT", 5*time.Second), ScanTimeout: duration("CLAMAV_SCAN_TIMEOUT", 90*time.Second), ChunkSize: number("CLAMAV_CHUNK_SIZE", 65536)}
	}
	if serviceName == "notification-worker" {
		port := 587
		if c.Server.Env == "local" {
			port = 1025
		}
		c.SMTP = SMTPConfig{Host: str("SMTP_HOST", ""), Port: number("SMTP_PORT", port), Username: str("SMTP_USER", ""), Password: os.Getenv("SMTP_PASS"), UseTLS: boolean("SMTP_USE_TLS", c.Server.Env != "local"), FromAddress: str("SMTP_FROM_ADDR", ""), FromName: str("SMTP_FROM_NAME", "NustVerse")}
	}
	errs = append(errs, c.Validate(serviceName))
	return c, errors.Join(errs...)
}

func validSubject(s string) bool {
	if s == "" || strings.HasPrefix(s, ".") || strings.HasSuffix(s, ".") || strings.Contains(s, "..") {
		return false
	}
	return !strings.ContainsAny(s, "*>") && !strings.ContainsFunc(s, unicode.IsSpace) && !strings.ContainsFunc(s, unicode.IsControl)
}
func validURL(raw string, schemes ...string) bool {
	u, e := url.Parse(raw)
	if e != nil || u.Hostname() == "" {
		return false
	}
	for _, s := range schemes {
		if u.Scheme == s {
			return true
		}
	}
	return false
}
func (c Config) Validate(serviceName string) error {
	var errs []error
	check := func(ok bool, field string) {
		if !ok {
			errs = append(errs, fmt.Errorf("invalid %s", field))
		}
	}
	check(serviceName == "file-check-worker" || serviceName == "notification-worker", "serviceName")
	local := c.Server.Env == "local"
	check(local || c.Server.Env == "staging" || c.Server.Env == "production", "APP_ENV")
	check(c.Server.LogLevel == "debug" || c.Server.LogLevel == "info" || c.Server.LogLevel == "warn" || c.Server.LogLevel == "error", "LOG_LEVEL")
	port, e := strconv.Atoi(c.Server.Port)
	check(e == nil && port > 0 && port <= 65535, "PORT")
	check(c.Server.Host != "" && c.Server.ShutdownTimeout > 0, "HOST/SHUTDOWN_TIMEOUT")
	check(validURL(c.Database.URL, "postgres", "postgresql"), "DATABASE_URL")
	dbURL, dbURLErr := url.Parse(c.Database.URL)
	check(dbURLErr == nil && dbURL.User != nil && dbURL.User.Username() != "", "DATABASE_URL user")
	check(local || c.Database.RequireTLS, "DB_REQUIRE_TLS")
	if c.Database.RequireTLS {
		u, _ := url.Parse(c.Database.URL)
		if u != nil {
			mode := u.Query().Get("sslmode")
			check(mode == "" || mode == "verify-full", "DATABASE_URL TLS mode")
		}
	}
	check(c.Database.MaxConns > 0 && c.Database.MinConns >= 0 && c.Database.MinConns <= c.Database.MaxConns, "DB_MAX_CONNS/DB_MIN_CONNS")
	check(c.Database.StatementTimeout > 0, "DB_STATEMENT_TIMEOUT")
	check(validURL(c.NATS.URL, "nats", "tls"), "NATS_URL")
	if !local {
		check(validURL(c.NATS.URL, "tls"), "NATS_URL TLS")
	}
	check(validSubject(c.NATS.SubjectPrefix), "NATS_SUBJECT_PREFIX")
	check(validSubject(c.NATS.StreamName) && !strings.ContainsAny(c.NATS.StreamName, "./\\"), "NATS_STREAM_NAME")
	check(c.NATS.ConnectTimeout > 0 && c.NATS.OutboxPollInterval > 0, "NATS_CONNECT_TIMEOUT/OUTBOX_POLL_INTERVAL")
	check(c.NATS.OutboxBatchSize >= 1 && c.NATS.OutboxBatchSize <= 500, "OUTBOX_BATCH_SIZE")
	if serviceName == "file-check-worker" {
		s := c.Storage
		check(s.Provider == "minio", "STORAGE_PROVIDER")
		check(validURL("http://"+s.Endpoint, "http") && !strings.ContainsAny(s.Endpoint, "/@?#"), "STORAGE_ENDPOINT")
		check(s.AccessKeyID != "" && s.SecretAccessKey != "", "STORAGE_ACCESS_KEY/STORAGE_SECRET_KEY")
		check(validBucket(s.QuarantineBucket) && validBucket(s.CleanBucket) && s.QuarantineBucket != s.CleanBucket, "STORAGE_QUARANTINE_BUCKET/STORAGE_CLEAN_BUCKET")
		check(local || s.UseSSL, "STORAGE_USE_SSL")
		host, port, e := net.SplitHostPort(c.ClamAV.Addr)
		n, pe := strconv.Atoi(port)
		check(e == nil && host != "" && pe == nil && n > 0 && n <= 65535, "CLAMAV_ADDR")
		check(c.ClamAV.DialTimeout > 0 && c.ClamAV.ScanTimeout > 0, "CLAMAV_DIAL_TIMEOUT/CLAMAV_SCAN_TIMEOUT")
		check(c.ClamAV.ChunkSize >= 4096 && c.ClamAV.ChunkSize <= 1048576, "CLAMAV_CHUNK_SIZE")
	}
	if serviceName == "notification-worker" {
		s := c.SMTP
		check(s.Host != "" && !strings.ContainsAny(s.Host, "/\r\n ") && s.Port > 0 && s.Port <= 65535, "SMTP_HOST/SMTP_PORT")
		a, e := mail.ParseAddress(s.FromAddress)
		check(e == nil && a != nil && a.Address == s.FromAddress && !strings.ContainsAny(s.FromName, "\r\n"), "SMTP_FROM_ADDR/SMTP_FROM_NAME")
		check(local || s.UseTLS, "SMTP_USE_TLS")
		check((s.Username == "") == (s.Password == ""), "SMTP_USER/SMTP_PASS")
	}
	return errors.Join(errs...)
}
func validBucket(s string) bool {
	if len(s) < 3 || len(s) > 63 || net.ParseIP(s) != nil || strings.Contains(s, "..") {
		return false
	}
	for i, r := range s {
		if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || (i > 0 && i < len(s)-1 && (r == '-' || r == '.'))) {
			return false
		}
	}
	return true
}

// Redacted is an allowlist: future credentials cannot accidentally enter startup logs.
func (c Config) Redacted() map[string]any {
	return map[string]any{"environment": c.Server.Env, "log_level": c.Server.LogLevel, "db_max_conns": c.Database.MaxConns, "db_min_conns": c.Database.MinConns, "db_require_tls": c.Database.RequireTLS, "storage_provider": c.Storage.Provider, "storage_tls": c.Storage.UseSSL, "smtp_tls": c.SMTP.UseTLS, "outbox_batch_size": c.NATS.OutboxBatchSize}
}
