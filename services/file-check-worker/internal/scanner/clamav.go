package scanner

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"strings"
	"time"

	"github.com/nustverse/nustverse/services/pkg/config"
)

type AVStatus string

const (
	AVClean            AVStatus = "clean"
	AVInfected         AVStatus = "infected"
	AVError            AVStatus = "error"
	defaultDialTimeout          = 5 * time.Second
	defaultScanTimeout          = 90 * time.Second
	defaultChunkSize            = 65536
	minChunkSize                = 4096
	maxChunkSize                = 1048576
	maxStreamBytes              = 26214400
)

type ScanResult struct {
	Status              AVStatus
	Signature, RawReply string
	Duration            time.Duration
}
type Scanner interface {
	Ping(context.Context) error
	ScanReader(context.Context, io.Reader, int64) (ScanResult, error)
}
type ClamAVClient struct {
	addr                     string
	dialTimeout, scanTimeout time.Duration
	chunkSize                int
	logger                   *slog.Logger
}

var ErrInfected = errors.New("malware detected by clamav")
var ErrScannerUnavailable = errors.New("clamav scanner unavailable")

func NewClamAVClient(cfg config.ClamAVConfig, l *slog.Logger) *ClamAVClient {
	if cfg.DialTimeout <= 0 {
		cfg.DialTimeout = defaultDialTimeout
	}
	if cfg.ScanTimeout <= 0 {
		cfg.ScanTimeout = defaultScanTimeout
	}
	if cfg.ChunkSize == 0 {
		cfg.ChunkSize = defaultChunkSize
	}
	if l == nil {
		l = slog.Default()
	}
	return &ClamAVClient{cfg.Addr, cfg.DialTimeout, cfg.ScanTimeout, max(minChunkSize, min(maxChunkSize, cfg.ChunkSize)), l}
}
func (c *ClamAVClient) dial(ctx context.Context) (net.Conn, error) {
	return (&net.Dialer{Timeout: c.dialTimeout}).DialContext(ctx, "tcp", c.addr)
}
func boundedConn(ctx context.Context, conn net.Conn, timeout time.Duration) func() {
	deadline := time.Now().Add(timeout)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	_ = conn.SetDeadline(deadline)
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	return func() { stop(); _ = conn.Close() }
}
func readNullTerminatedLine(conn net.Conn) (string, error) {
	r := bufio.NewReader(io.LimitReader(conn, 4097))
	line, e := r.ReadString(0)
	if e != nil || len(line) > 4096 {
		return "", ErrScannerUnavailable
	}
	return strings.TrimSuffix(line, "\x00"), nil
}
func (c *ClamAVClient) Ping(ctx context.Context) error {
	conn, e := c.dial(ctx)
	if e != nil {
		return ErrScannerUnavailable
	}
	defer boundedConn(ctx, conn, c.dialTimeout)()
	if _, e = io.WriteString(conn, "zPING\x00"); e != nil {
		return ErrScannerUnavailable
	}
	s, e := readNullTerminatedLine(conn)
	if e != nil || strings.TrimSpace(s) != "PONG" {
		return ErrScannerUnavailable
	}
	return nil
}
func parseInstreamReply(reply string) (ScanResult, error) {
	out := ScanResult{Status: AVError, RawReply: reply}
	if reply == "stream: OK" {
		out.Status = AVClean
		return out, nil
	}
	if strings.HasPrefix(reply, "stream: ") && strings.HasSuffix(reply, " FOUND") {
		out.Status = AVInfected
		out.Signature = strings.TrimSuffix(strings.TrimPrefix(reply, "stream: "), " FOUND")
		return out, ErrInfected
	}
	return out, ErrScannerUnavailable
}
func (c *ClamAVClient) ScanReader(ctx context.Context, r io.Reader, sizeHint int64) (out ScanResult, err error) {
	start := time.Now()
	out.Status = AVError
	defer func() { out.Duration = time.Since(start) }()
	if sizeHint < 0 || sizeHint > maxStreamBytes {
		return out, fmt.Errorf("%w: invalid stream size", ErrScannerUnavailable)
	}
	conn, e := c.dial(ctx)
	if e != nil {
		return out, ErrScannerUnavailable
	}
	defer boundedConn(ctx, conn, c.scanTimeout)()
	if _, e = io.WriteString(conn, "zINSTREAM\x00"); e != nil {
		return out, ErrScannerUnavailable
	}
	b := make([]byte, c.chunkSize)
	var total int64
	empty := 0
	for {
		n, re := r.Read(b)
		if n > 0 {
			empty = 0
			total += int64(n)
			if total > maxStreamBytes {
				return out, ErrScannerUnavailable
			}
			if e = binary.Write(conn, binary.BigEndian, uint32(n)); e != nil {
				return out, ErrScannerUnavailable
			}
			if _, e = io.CopyN(conn, bytes.NewReader(b[:n]), int64(n)); e != nil {
				return out, ErrScannerUnavailable
			}
		} else {
			empty++
			if empty > 100 {
				return out, ErrScannerUnavailable
			}
		}
		if re == io.EOF {
			break
		}
		if re != nil {
			return out, ErrScannerUnavailable
		}
		if ctx.Err() != nil {
			return out, ErrScannerUnavailable
		}
	}
	if e = binary.Write(conn, binary.BigEndian, uint32(0)); e != nil {
		return out, ErrScannerUnavailable
	}
	reply, e := readNullTerminatedLine(conn)
	if e != nil {
		return out, ErrScannerUnavailable
	}
	return parseInstreamReply(reply)
}
