// Package scanner validates file containers and streams bytes to clamd.
package scanner

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

type FileFormat string

const (
	FormatPDF                      FileFormat = "pdf"
	FormatDOCX                     FileFormat = "docx"
	FormatPPTX                     FileFormat = "pptx"
	FormatXLSX                     FileFormat = "xlsx"
	FormatJPG                      FileFormat = "jpg"
	FormatPNG                      FileFormat = "png"
	FormatZIP                      FileFormat = "zip"
	defaultMaxZipEntries                      = 4096
	defaultMaxZipUncompressedBytes            = 256 << 20
	maxInspectFileBytes                       = 26214400
)

type InspectionResult struct {
	Format              FileFormat
	MIMEType, Extension string
	ZipEntryCount       int
}
type Inspector interface {
	Inspect(io.ReadSeeker, string) (InspectionResult, error)
}
type SignatureInspector struct {
	maxZipEntries           int
	maxZipUncompressedBytes int64
}

var (
	ErrUnsupportedFormat = errors.New("unsupported file format")
	ErrSpoofedType       = errors.New("file content does not match claimed extension")
	ErrCorruptFile       = errors.New("file header or container is empty or corrupt")
)

func NewSignatureInspector() *SignatureInspector {
	return &SignatureInspector{defaultMaxZipEntries, defaultMaxZipUncompressedBytes}
}
func normalizeExtension(name string) string {
	return strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
}
func isAllowedExtension(ext string) bool {
	return ext == "jpeg" || expectedMIMEType(FileFormat(ext)) != ""
}
func expectedMIMEType(f FileFormat) string {
	return map[FileFormat]string{FormatPDF: "application/pdf", FormatDOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", FormatPPTX: "application/vnd.openxmlformats-officedocument.presentationml.presentation", FormatXLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", FormatJPG: "image/jpeg", FormatPNG: "image/png", FormatZIP: "application/zip"}[f]
}
func extensionMatchesFormat(ext string, f FileFormat) bool {
	return ext == string(f) || ext == "jpeg" && f == FormatJPG
}
func matchesExecutableOrScriptSignature(h []byte) bool {
	for _, sig := range [][]byte{[]byte("MZ"), {0x7f, 'E', 'L', 'F'}, {0xfe, 0xed, 0xfa, 0xce}, {0xfe, 0xed, 0xfa, 0xcf}, {0xcf, 0xfa, 0xed, 0xfe}, {0xca, 0xfe, 0xba, 0xbe}} {
		if bytes.HasPrefix(h, sig) {
			return true
		}
	}
	s := strings.ToLower(strings.TrimSpace(string(h)))
	for _, sig := range []string{"#!", "<!doctype", "<html", "<svg", "<?php", "<script", "<?xml"} {
		if strings.HasPrefix(s, sig) {
			return true
		}
	}
	return false
}
func (s *SignatureInspector) Inspect(r io.ReadSeeker, name string) (out InspectionResult, err error) {
	defer func() {
		if _, e := r.Seek(0, io.SeekStart); e != nil {
			err = fmt.Errorf("rewind inspection: %w", e)
		}
	}()
	ext := normalizeExtension(name)
	if !isAllowedExtension(ext) {
		return out, ErrUnsupportedFormat
	}
	size, e := r.Seek(0, io.SeekEnd)
	if e != nil {
		return out, e
	}
	if size <= 0 || size > maxInspectFileBytes {
		return out, ErrCorruptFile
	}
	if _, e = r.Seek(0, io.SeekStart); e != nil {
		return out, e
	}
	h := make([]byte, min(size, 512))
	if _, e = io.ReadFull(r, h); e != nil {
		return out, e
	}
	if matchesExecutableOrScriptSignature(h) {
		return out, ErrSpoofedType
	}
	var f FileFormat
	var count int
	switch {
	case bytes.HasPrefix(h, []byte("%PDF-1.")) || bytes.HasPrefix(h, []byte("%PDF-2.")):
		f = FormatPDF
		e = inspectPDF(r, size, h)
	case bytes.HasPrefix(h, []byte("\x89PNG\r\n\x1a\n")):
		f = FormatPNG
		e = inspectPNG(h, size)
	case bytes.HasPrefix(h, []byte{0xff, 0xd8, 0xff}):
		f = FormatJPG
		e = inspectJPEG(h, size)
	case bytes.HasPrefix(h, []byte("PK\x03\x04")) || bytes.HasPrefix(h, []byte("PK\x05\x06")):
		f, count, e = s.inspectZipOrOOXML(r, size)
	default:
		return out, ErrSpoofedType
	}
	if e != nil {
		return out, e
	}
	if !extensionMatchesFormat(ext, f) {
		return out, ErrSpoofedType
	}
	return InspectionResult{f, expectedMIMEType(f), ext, count}, nil
}
func inspectPDF(r io.ReadSeeker, size int64, _ []byte) error {
	if _, e := r.Seek(max(0, size-2048), io.SeekStart); e != nil {
		return e
	}
	b, e := io.ReadAll(io.LimitReader(r, 2048))
	if e != nil {
		return e
	}
	if !bytes.Contains(b, []byte("%%EOF")) {
		return ErrCorruptFile
	}
	return nil
}
func inspectPNG(h []byte, size int64) error {
	if size < 24 || string(h[12:16]) != "IHDR" {
		return ErrCorruptFile
	}
	return nil
}
func inspectJPEG(h []byte, size int64) error {
	if size < 4 || h[3] < 0xc0 {
		return ErrCorruptFile
	}
	return nil
}
func (s *SignatureInspector) inspectZipOrOOXML(r io.ReadSeeker, size int64) (FileFormat, int, error) {
	ra, ok := r.(io.ReaderAt)
	if !ok {
		if _, e := r.Seek(0, io.SeekStart); e != nil {
			return "", 0, e
		}
		b, e := io.ReadAll(io.LimitReader(r, maxInspectFileBytes+1))
		if e != nil {
			return "", 0, e
		}
		ra = bytes.NewReader(b)
	}
	z, e := zip.NewReader(ra, size)
	if e != nil {
		return "", 0, ErrCorruptFile
	}
	if len(z.File) > s.maxZipEntries {
		return "", 0, ErrCorruptFile
	}
	var total uint64
	types := false
	var formats []FileFormat
	names := map[string]bool{}
	for _, f := range z.File {
		if strings.Contains(f.Name, "..") || strings.HasPrefix(f.Name, "/") || strings.ContainsAny(f.Name, "\\:") || names[f.Name] || f.Mode()&os.ModeSymlink != 0 || f.Flags&1 != 0 {
			return "", 0, ErrCorruptFile
		}
		names[f.Name] = true
		if f.UncompressedSize64 > uint64(s.maxZipUncompressedBytes)-total {
			return "", 0, ErrCorruptFile
		}
		total += f.UncompressedSize64
		if f.Name == "[Content_Types].xml" {
			types = true
		}
	}
	for _, p := range []struct {
		name   string
		format FileFormat
	}{{"word/document.xml", FormatDOCX}, {"ppt/presentation.xml", FormatPPTX}, {"xl/workbook.xml", FormatXLSX}} {
		if names[p.name] {
			formats = append(formats, p.format)
		}
	}
	// Some minimal PPTX producers omit presentation.xml, but a slide still identifies the family.
	if !names["ppt/presentation.xml"] {
		for name := range names {
			if strings.HasPrefix(name, "ppt/slides/slide") && strings.HasSuffix(name, ".xml") {
				formats = append(formats, FormatPPTX)
				break
			}
		}
	}
	if types && len(formats) > 1 {
		return "", 0, ErrCorruptFile
	}
	if types && len(formats) == 1 {
		return formats[0], len(z.File), nil
	}
	return FormatZIP, len(z.File), nil
}
func HashSHA256Reader(r io.Reader, dst io.Writer, maxBytes int64) (string, int64, error) {
	if maxBytes <= 0 || maxBytes > maxInspectFileBytes {
		return "", 0, ErrCorruptFile
	}
	h := sha256.New()
	if dst == nil {
		dst = io.Discard
	}
	n, e := io.Copy(io.MultiWriter(dst, h), io.LimitReader(r, maxBytes+1))
	if e != nil {
		return "", n, e
	}
	if n > maxBytes {
		return "", n, ErrCorruptFile
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}
func HashSHA256(path string) (string, error) {
	f, e := os.Open(path)
	if e != nil {
		return "", e
	}
	defer f.Close()
	sum, _, e := HashSHA256Reader(f, nil, maxInspectFileBytes)
	return sum, e
}
func DetectMIMEType(path string) (string, error) {
	f, e := os.Open(path)
	if e != nil {
		return "", e
	}
	defer f.Close()
	out, e := NewSignatureInspector().Inspect(f, path)
	return out.MIMEType, e
}
