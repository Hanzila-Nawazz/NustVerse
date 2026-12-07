package scanner

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/nustverse/nustverse/services/pkg/config"
)

func clamd(t *testing.T, fn func(net.Conn)) *ClamAVClient {
	t.Helper()
	ln, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		conn, e := ln.Accept()
		if e == nil {
			defer conn.Close()
			fn(conn)
		}
	}()
	t.Cleanup(func() {
		ln.Close()
		select {
		case <-done:
		case <-time.After(time.Second):
			t.Error("clamd did not stop")
		}
	})
	return NewClamAVClient(config.ClamAVConfig{Addr: ln.Addr().String(), ScanTimeout: 50 * time.Millisecond}, nil)
}
func TestClamProtocol(t *testing.T) {
	for _, reply := range []string{"stream: OK", "stream: Test.Signature FOUND", "stream: unavailable ERROR", "bad"} {
		t.Run(reply, func(t *testing.T) {
			c := clamd(t, func(conn net.Conn) {
				r := bufio.NewReader(conn)
				cmd, _ := r.ReadString(0)
				if cmd != "zINSTREAM\x00" {
					t.Error("wrong command")
				}
				var b strings.Builder
				for {
					var n uint32
					if binary.Read(r, binary.BigEndian, &n) != nil {
						return
					}
					if n == 0 {
						break
					}
					if _, e := io.CopyN(&b, r, int64(n)); e != nil {
						return
					}
				}
				if b.String() != "synthetic payload" {
					t.Error("payload changed")
				}
				io.WriteString(conn, reply+"\x00")
			})
			out, e := c.ScanReader(context.Background(), strings.NewReader("synthetic payload"), 17)
			switch reply {
			case "stream: OK":
				if e != nil || out.Status != AVClean {
					t.Fatal(out, e)
				}
			case "stream: Test.Signature FOUND":
				if !errors.Is(e, ErrInfected) || out.Signature != "Test.Signature" {
					t.Fatal(out, e)
				}
			default:
				if !errors.Is(e, ErrScannerUnavailable) {
					t.Fatal(out, e)
				}
			}
		})
	}
}
func TestClamPingAndTimeout(t *testing.T) {
	for _, reply := range []string{"PONG", "bad"} {
		c := clamd(t, func(conn net.Conn) {
			cmd, _ := bufio.NewReader(conn).ReadString(0)
			if cmd != "zPING\x00" {
				t.Error(cmd)
			}
			io.WriteString(conn, reply+"\x00")
		})
		e := c.Ping(context.Background())
		if (e == nil) != (reply == "PONG") {
			t.Fatal(e)
		}
	}
	c := clamd(t, func(conn net.Conn) { io.Copy(io.Discard, conn) })
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(10*time.Millisecond, cancel)
	start := time.Now()
	if _, e := c.ScanReader(ctx, strings.NewReader("a"), 1); !errors.Is(e, ErrScannerUnavailable) {
		t.Fatal(e)
	}
	if time.Since(start) > time.Second {
		t.Fatal("cancellation did not close socket")
	}
	c = NewClamAVClient(config.ClamAVConfig{Addr: "127.0.0.1:1", DialTimeout: time.Millisecond}, nil)
	if c.Ping(context.Background()) == nil {
		t.Fatal("closed port healthy")
	}
	if _, e := c.ScanReader(context.Background(), strings.NewReader(""), maxStreamBytes+1); e == nil {
		t.Fatal("oversized hint")
	}
}
