// Package extractor extracts bounded text from verified documents without OCR.
package extractor

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/ledongthuc/pdf"
)

const (
	DefaultMaxPages       = 50
	DefaultMaxOutputBytes = 100000
	MaxXMLPartBytes       = 10 << 20
	MaxInputBytes         = 26214400
)

type Extractor interface {
	Extract(io.ReadSeeker, string, int) (string, int, error)
}
type TextExtractor struct {
	maxPages, maxOutputBytes int
	maxXMLPartBytes          int64
}

var ErrUnsupportedExtractFormat = errors.New("format does not support text extraction")
var pptxSlidePattern = regexp.MustCompile(`^ppt/slides/slide([0-9]+)\.xml$`)

func NewTextExtractor() *TextExtractor {
	return &TextExtractor{DefaultMaxPages, DefaultMaxOutputBytes, MaxXMLPartBytes}
}
func readerAtAndSize(r io.ReadSeeker) (io.ReaderAt, int64, error) {
	n, e := r.Seek(0, io.SeekEnd)
	if e != nil {
		return nil, 0, e
	}
	if n <= 0 || n > MaxInputBytes {
		return nil, 0, errors.New("invalid extraction input size")
	}
	if _, e = r.Seek(0, io.SeekStart); e != nil {
		return nil, 0, e
	}
	if ra, ok := r.(io.ReaderAt); ok {
		return ra, n, nil
	}
	b, e := io.ReadAll(io.LimitReader(r, MaxInputBytes+1))
	if e != nil {
		return nil, 0, e
	}
	if len(b) > MaxInputBytes {
		return nil, 0, errors.New("extraction input too large")
	}
	return bytes.NewReader(b), int64(len(b)), nil
}
func (e *TextExtractor) Extract(r io.ReadSeeker, format string, maxPages int) (text string, pages int, err error) {
	defer func() {
		if recover() != nil {
			text = ""
			pages = 0
			err = errors.New("document parser failed")
		}
	}()
	format = strings.ToLower(strings.TrimSpace(format))
	switch format {
	case "xlsx", "jpg", "png", "zip":
		return "", 0, nil
	case "pdf", "docx", "pptx":
	default:
		return "", 0, ErrUnsupportedExtractFormat
	}
	maxPages = max(1, min(min(e.maxPages, DefaultMaxPages), maxPages))
	ra, n, err := readerAtAndSize(r)
	if err != nil {
		return "", 0, err
	}
	switch format {
	case "pdf":
		return e.extractPDF(ra, n, maxPages)
	case "docx":
		return e.extractDOCX(ra, n, maxPages)
	default:
		return e.extractPPTX(ra, n, maxPages)
	}
}
func (e *TextExtractor) extractPDF(ra io.ReaderAt, size int64, maxPages int) (text string, pages int, err error) {
	defer func() {
		if recover() != nil {
			text = ""
			pages = 0
			err = errors.New("PDF parser failed")
		}
	}()
	r, err := pdf.NewReader(ra, size)
	if err != nil {
		return "", 0, err
	}
	var b strings.Builder
	for i := 1; i <= min(r.NumPage(), maxPages); i++ {
		p := r.Page(i)
		s, er := p.GetPlainText(nil)
		if er != nil {
			return "", 0, er
		}
		remain := e.maxOutputBytes - b.Len()
		if remain <= 0 {
			break
		}
		b.WriteString(sanitizeExtractedText(s, remain))
		b.WriteByte('\n')
		pages = i
		if b.Len() >= e.maxOutputBytes {
			break
		}
	}
	text = sanitizeExtractedText(b.String(), e.maxOutputBytes)
	if text == "" {
		pages = 0
	}
	return text, pages, nil
}
func (e *TextExtractor) xmlPart(f *zip.File, textName string, breaks map[string]bool, pageBreak func(xml.StartElement) bool, maxPages, maxBytes int) (string, int, error) {
	if f.UncompressedSize64 > uint64(e.maxXMLPartBytes) {
		return "", 0, errors.New("XML part exceeds extraction limit")
	}
	rc, err := f.Open()
	if err != nil {
		return "", 0, err
	}
	defer rc.Close()
	return extractXMLText(io.LimitReader(rc, e.maxXMLPartBytes+1), textName, breaks, pageBreak, maxPages, maxBytes)
}
func (e *TextExtractor) extractDOCX(ra io.ReaderAt, size int64, maxPages int) (string, int, error) {
	z, err := zip.NewReader(ra, size)
	if err != nil {
		return "", 0, err
	}
	for _, f := range z.File {
		if f.Name == "word/document.xml" {
			return e.xmlPart(f, "t", map[string]bool{"p": true, "tr": true, "tab": true, "br": true}, func(t xml.StartElement) bool {
				if t.Name.Local == "lastRenderedPageBreak" {
					return true
				}
				if t.Name.Local == "br" {
					for _, a := range t.Attr {
						if a.Name.Local == "type" && a.Value == "page" {
							return true
						}
					}
				}
				return false
			}, maxPages, e.maxOutputBytes)
		}
	}
	return "", 0, errors.New("DOCX document part missing")
}
func (e *TextExtractor) extractPPTX(ra io.ReaderAt, size int64, maxPages int) (string, int, error) {
	z, err := zip.NewReader(ra, size)
	if err != nil {
		return "", 0, err
	}
	type slide struct {
		n int
		f *zip.File
	}
	var slides []slide
	for _, f := range z.File {
		m := pptxSlidePattern.FindStringSubmatch(f.Name)
		if m != nil {
			n, err := strconv.Atoi(m[1])
			if err != nil {
				return "", 0, err
			}
			slides = append(slides, slide{n, f})
		}
	}
	sort.Slice(slides, func(i, j int) bool { return slides[i].n < slides[j].n })
	var b strings.Builder
	pages := 0
	for _, s := range slides[:min(len(slides), maxPages)] {
		remain := e.maxOutputBytes - b.Len()
		if remain <= 0 {
			break
		}
		text, _, err := e.xmlPart(s.f, "t", map[string]bool{"p": true, "br": true}, nil, 1, remain)
		if err != nil {
			return "", 0, err
		}
		b.WriteString(text)
		b.WriteByte('\n')
		pages++
	}
	text := sanitizeExtractedText(b.String(), e.maxOutputBytes)
	if text == "" {
		pages = 0
	}
	return text, pages, nil
}
func extractXMLText(r io.Reader, textLocalName string, breakElements map[string]bool, pageBreakFunc func(xml.StartElement) bool, maxPages, maxBytes int) (string, int, error) {
	d := xml.NewDecoder(r)
	var b strings.Builder
	pages := 1
	depth := 0
	for {
		tok, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", 0, fmt.Errorf("extract XML: %w", err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			if pageBreakFunc != nil && pageBreakFunc(t) {
				if pages >= maxPages {
					goto done
				}
				pages++
			}
			if t.Name.Local == textLocalName {
				depth++
			}
			if breakElements[t.Name.Local] {
				b.WriteByte(' ')
			}
		case xml.EndElement:
			if t.Name.Local == textLocalName {
				depth--
			}
			if breakElements[t.Name.Local] {
				b.WriteByte('\n')
			}
		case xml.CharData:
			if depth > 0 {
				remaining := maxBytes - b.Len()
				if remaining > 0 {
					raw := strings.ReplaceAll(strings.ToValidUTF8(string(t), ""), "\x00", "")
					if len(raw) > remaining {
						raw = raw[:remaining]
						for !utf8.ValidString(raw) {
							raw = raw[:len(raw)-1]
						}
					}
					b.WriteString(raw)
				}
			}
		}
		if b.Len() >= maxBytes {
			break
		}
	}
done:
	text := sanitizeExtractedText(b.String(), maxBytes)
	if text == "" {
		pages = 0
	}
	return text, pages, nil
}
func sanitizeExtractedText(raw string, maxBytes int) string {
	if maxBytes <= 0 {
		return ""
	}
	s := strings.Join(strings.Fields(strings.ReplaceAll(strings.ToValidUTF8(raw, ""), "\x00", "")), " ")
	if len(s) > maxBytes {
		s = s[:maxBytes]
		for !utf8.ValidString(s) {
			s = s[:len(s)-1]
		}
	}
	return s
}
