package scanner

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func archive(t *testing.T, entries map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for name, s := range entries {
		f, e := w.Create(name)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = f.Write([]byte(s)); e != nil {
			t.Fatal(e)
		}
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}
func TestInspectFormats(t *testing.T) {
	png := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"), make([]byte, 8)...)
	cases := []struct {
		name   string
		b      []byte
		format FileFormat
	}{{"notes.pdf", []byte("%PDF-1.4\n%%EOF"), FormatPDF}, {"a.png", png, FormatPNG}, {"a.jpeg", []byte{0xff, 0xd8, 0xff, 0xe0}, FormatJPG}, {"a.JPG", []byte{0xff, 0xd8, 0xff, 0xdb}, FormatJPG}, {"a.docx", archive(t, map[string]string{"[Content_Types].xml": "<Types/>", "word/document.xml": "<document/>"}), FormatDOCX}, {"a.pptx", archive(t, map[string]string{"[Content_Types].xml": "<Types/>", "ppt/slides/slide1.xml": "<slide/>"}), FormatPPTX}, {"a.xlsx", archive(t, map[string]string{"[Content_Types].xml": "<Types/>", "xl/workbook.xml": "<workbook/>"}), FormatXLSX}, {"a.zip", archive(t, map[string]string{"notes": "hello"}), FormatZIP}, {"empty.zip", archive(t, nil), FormatZIP}}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := bytes.NewReader(c.b)
			out, e := NewSignatureInspector().Inspect(r, c.name)
			if e != nil || out.Format != c.format || out.MIMEType == "" {
				t.Fatalf("%+v %v", out, e)
			}
			if n, _ := r.Seek(0, io.SeekCurrent); n != 0 {
				t.Fatal("not rewound")
			}
		})
	}
}
func TestRejectUnsafeFiles(t *testing.T) {
	for _, name := range []string{"a.exe", "a.sh", "a.html", "a.txt", "a"} {
		if _, e := NewSignatureInspector().Inspect(strings.NewReader("hello"), name); !errors.Is(e, ErrUnsupportedFormat) {
			t.Fatal(e)
		}
	}
	for _, b := range []string{"MZbinary", "\x7fELF", "<svg>payload", "<?php code", "#!/bin/sh", "before %PDF-1.4\n%%EOF", "plain text"} {
		if _, e := NewSignatureInspector().Inspect(strings.NewReader(b), "notes.pdf"); !errors.Is(e, ErrSpoofedType) {
			t.Fatal(e)
		}
	}
	for _, b := range [][]byte{nil, []byte("%PDF-1.4"), []byte("\x89PNG\r\n\x1a\n"), []byte{0xff, 0xd8, 0xff}, archive(t, map[string]string{"../bad": "x"}), archive(t, map[string]string{"/bad": "x"}), archive(t, map[string]string{"C:/bad": "x"}), []byte("PK\x03\x04broken")} {
		if _, e := NewSignatureInspector().Inspect(bytes.NewReader(b), "notes.zip"); !errors.Is(e, ErrCorruptFile) {
			t.Fatalf("expected corrupt: %v", e)
		}
	}
	if _, e := NewSignatureInspector().Inspect(bytes.NewReader(archive(t, map[string]string{"x": "a"})), "a.docx"); !errors.Is(e, ErrSpoofedType) {
		t.Fatal(e)
	}
	s := NewSignatureInspector()
	s.maxZipEntries = 1
	if _, e := s.Inspect(bytes.NewReader(archive(t, map[string]string{"x": "a", "y": "b"})), "a.zip"); !errors.Is(e, ErrCorruptFile) {
		t.Fatal(e)
	}
	s = NewSignatureInspector()
	s.maxZipUncompressedBytes = 1
	if _, e := s.Inspect(bytes.NewReader(archive(t, map[string]string{"x": "aa"})), "a.zip"); !errors.Is(e, ErrCorruptFile) {
		t.Fatal(e)
	}
}

type brokenReader struct{}

func (brokenReader) Read([]byte) (int, error) { return 0, io.ErrUnexpectedEOF }

type brokenWriter struct{}

func (brokenWriter) Write([]byte) (int, error) { return 0, io.ErrClosedPipe }
func TestHashAndPathWrappers(t *testing.T) {
	sum, n, e := HashSHA256Reader(strings.NewReader("abc"), nil, 3)
	if e != nil || n != 3 || sum != "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" {
		t.Fatal(sum, n, e)
	}
	if _, _, e = HashSHA256Reader(strings.NewReader("abcd"), nil, 3); !errors.Is(e, ErrCorruptFile) {
		t.Fatal(e)
	}
	if _, _, e = HashSHA256Reader(brokenReader{}, nil, 3); e == nil {
		t.Fatal("read failure lost")
	}
	if _, _, e = HashSHA256Reader(strings.NewReader("abc"), brokenWriter{}, 3); e == nil {
		t.Fatal("write failure lost")
	}
	dir := t.TempDir()
	p := filepath.Join(dir, "a.pdf")
	if e = os.WriteFile(p, []byte("%PDF-1.4\n%%EOF"), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e = HashSHA256(p); e != nil {
		t.Fatal(e)
	}
	if mime, e := DetectMIMEType(p); e != nil || mime != "application/pdf" {
		t.Fatal(mime, e)
	}
	if _, e = HashSHA256(p + "missing"); e == nil {
		t.Fatal("missing path")
	}
	if _, e = DetectMIMEType(p + "missing"); e == nil {
		t.Fatal("missing path")
	}
}
