"""Small synthetic documents for the real scanner/extractor acceptance. Standard library only."""
import base64
import io
import struct
import zipfile
import zlib


def archive(parts):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as zipped:
        for name, value in parts.items():
            zipped.writestr(name, value)
    return buffer.getvalue()


def pdf(marker, pages=55):
    objects = ['<< /Type /Catalog /Pages 2 0 R >>', '']
    font = 3 + 2 * pages
    kids = []
    for page in range(1, pages + 1):
        identity = 3 + 2 * (page - 1)
        kids.append(f'{identity} 0 R')
        text = f'BT /F1 12 Tf 10 100 Td ({marker} page{page}) Tj ET'
        objects.extend([f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 {font} 0 R >> >> /Contents {identity + 1} 0 R >>',
                        f'<< /Length {len(text)} >>\nstream\n{text}\nendstream'])
    objects[1] = f'<< /Type /Pages /Count {pages} /Kids [{" ".join(kids)}] >>'
    objects.append('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    result = b'%PDF-1.4\n'
    offsets = []
    for index, obj in enumerate(objects, 1):
        offsets.append(len(result))
        result += f'{index} 0 obj\n{obj}\nendobj\n'.encode()
    xref = len(result)
    result += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode()
    result += b''.join(f'{offset:010d} 00000 n \n'.encode() for offset in offsets)
    return result + f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()


def documents(marker):
    content_types = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
    docx = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    docx += ''.join(f'<w:p><w:r><w:t>{marker} page{page}</w:t>' + ('<w:br w:type="page"/>' if page < 55 else '') + '</w:r></w:p>' for page in range(1, 56))
    docx += '</w:body></w:document>'
    pptx = {'[Content_Types].xml': content_types}
    pptx.update({f'ppt/slides/slide{page}.xml': f'<a:p xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:r><a:t>{marker} page{page}</a:t></a:r></a:p>' for page in range(1, 56)})
    jpeg = base64.b64decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDy6iiivaPLP//Z')
    # A legal JPEG comment makes the hash distinct across repeated acceptance runs.
    comment = marker.encode()
    jpeg = jpeg[:2] + b'\xff\xfe' + (len(comment) + 2).to_bytes(2, 'big') + comment + jpeg[2:]
    return [('notes.pdf', pdf(marker)),
            ('notes.docx', archive({'[Content_Types].xml': content_types, 'word/document.xml': docx})),
            ('notes.pptx', archive(pptx)),
            ('notes.xlsx', archive({'[Content_Types].xml': content_types, 'xl/workbook.xml': f'<workbook><name>{marker}</name></workbook>'})),
            ('notes.jpg', jpeg), ('notes.zip', archive({'notes.txt': marker}))]


def infected_archive(marker):
    # Standard harmless antivirus test string inside a valid supported container.
    eicar = b'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
    return archive({'eicar.com': eicar, 'marker.txt': marker})


def marked_png(data, marker):
    # An ancillary chunk keeps runs distinct without changing the decoded pixels.
    assert data.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')
    chunk = b'tEXt' + b'Run\x00' + marker.encode('ascii')
    return data[:33] + struct.pack('>I', len(chunk) - 4) + chunk + struct.pack('>I', zlib.crc32(chunk)) + data[33:]
