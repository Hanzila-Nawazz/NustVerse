package extractor

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"
)

func zipped(t *testing.T, entries map[string]string) []byte {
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
func TestDOCXBoundaries(t *testing.T) {
	doc := `<w:document xmlns:w="word"><w:p><w:t>Hello </w:t><w:t>world</w:t></w:p><w:p><w:t>first</w:t><w:br w:type="page"/><w:t>second</w:t><w:lastRenderedPageBreak/><w:t>third</w:t></w:p></w:document>`
	b := zipped(t, map[string]string{"word/document.xml": doc})
	for n := 1; n <= 3; n++ {
		s, p, e := NewTextExtractor().Extract(bytes.NewReader(b), "docx", n)
		if e != nil || p != n || !strings.Contains(s, "Hello world") {
			t.Fatal(s, p, e)
		}
		if n == 1 && strings.Contains(s, "second") || n == 2 && strings.Contains(s, "third") {
			t.Fatal("exceeded pages", s)
		}
	}
	if _, _, e := NewTextExtractor().Extract(bytes.NewReader(zipped(t, map[string]string{"word/document.xml": "<bad>"})), "docx", 50); e == nil {
		t.Fatal("corrupt XML accepted")
	}
	e := NewTextExtractor()
	e.maxXMLPartBytes = 3
	if _, _, err := e.Extract(bytes.NewReader(b), "docx", 50); err == nil {
		t.Fatal("oversized XML accepted")
	}
}
func TestPPTXAndOtherFormats(t *testing.T) {
	parts := map[string]string{}
	for i := 1; i <= 60; i++ {
		parts[fmt.Sprintf("ppt/slides/slide%d.xml", i)] = fmt.Sprintf(`<a:p xmlns:a="drawing"><a:t>slide%d </a:t></a:p>`, i)
	}
	s, p, e := NewTextExtractor().Extract(bytes.NewReader(zipped(t, parts)), "pptx", 50)
	if e != nil || p != 50 || strings.Contains(s, "slide51") || strings.Index(s, "slide2 ") > strings.Index(s, "slide10 ") {
		t.Fatal(s, p, e)
	}
	for _, f := range []string{"xlsx", "jpg", "png", "zip"} {
		s, p, e := NewTextExtractor().Extract(strings.NewReader(""), f, 50)
		if e != nil || s != "" || p != 0 {
			t.Fatal(f, s, p, e)
		}
	}
	if _, _, e = NewTextExtractor().Extract(strings.NewReader(""), "exe", 50); !errors.Is(e, ErrUnsupportedExtractFormat) {
		t.Fatal(e)
	}
	for _, f := range []string{"pdf", "docx", "pptx"} {
		if _, _, e = NewTextExtractor().Extract(strings.NewReader("broken"), f, 50); e == nil {
			t.Fatal("malformed accepted", f)
		}
	}
}
func pdfFixture(pages int, text bool) []byte {
	objects := []string{"<< /Type /Catalog /Pages 2 0 R >>", ""}
	kids := []string{}
	font := 3 + 2*pages
	for i := 0; i < pages; i++ {
		id := 3 + 2*i
		kids = append(kids, fmt.Sprintf("%d 0 R", id))
		stream := ""
		if text {
			stream = fmt.Sprintf("BT /F1 12 Tf 10 100 Td (page%d) Tj ET", i+1)
		}
		objects = append(objects, fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 %d 0 R >> >> /Contents %d 0 R >>", font, id+1), fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream))
	}
	objects[1] = fmt.Sprintf("<< /Type /Pages /Count %d /Kids [%s] >>", pages, strings.Join(kids, " "))
	objects = append(objects, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n")
	offsets := []int{}
	for i, o := range objects {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, off := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, xref)
	return b.Bytes()
}
func TestPDFAndSanitization(t *testing.T) {
	s, p, e := NewTextExtractor().Extract(bytes.NewReader(pdfFixture(60, true)), "pdf", 50)
	if e != nil || p != 50 || !strings.Contains(s, "page50") || strings.Contains(s, "page51") {
		t.Fatal(s, p, e)
	}
	s, _, e = NewTextExtractor().Extract(bytes.NewReader(pdfFixture(1, false)), "pdf", 50)
	if e != nil || s != "" {
		t.Fatal(s, e)
	}
	s = sanitizeExtractedText(" a\x00 \xff دنیا  hello ", 12)
	if !utf8.ValidString(s) || strings.ContainsRune(s, 0) || len(s) > 12 {
		t.Fatal(s)
	}
	if sanitizeExtractedText("x", 0) != "" {
		t.Fatal("zero cap")
	}
}
