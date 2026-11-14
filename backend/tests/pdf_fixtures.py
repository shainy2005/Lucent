from __future__ import annotations


def make_text_pdf(*pages: str) -> bytes:
    """Build a tiny PDF 1.4 file with extractable Helvetica text on each page."""

    def escape(value: str) -> str:
        cleaned = "".join(ch if 32 <= ord(ch) < 127 else " " for ch in value)
        return cleaned.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    page_ids = list(range(3, 3 + len(pages)))
    font_id = 3 + len(pages)
    objects: dict[int, bytes] = {}
    kids = " ".join(f"{page_id} 0 R" for page_id in page_ids)
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode("ascii")
    objects[font_id] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"

    content_id = font_id + 1
    for offset, page_id in enumerate(page_ids):
        text = escape(pages[offset][:1200] or " ")
        stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode("ascii")
        objects[content_id] = (
            f"<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream"
        )
        objects[page_id] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Contents {content_id} 0 R /Resources << /Font << /F1 {font_id} 0 R >> >> >>"
        ).encode("ascii")
        content_id += 1

    output = bytearray(b"%PDF-1.4\n")
    offsets = {0: 0}
    for object_id in range(1, content_id):
        offsets[object_id] = len(output)
        output.extend(f"{object_id} 0 obj\n".encode("ascii"))
        output.extend(objects[object_id])
        output.extend(b"\nendobj\n")
    xref_pos = len(output)
    output.extend(f"xref\n0 {content_id}\n".encode("ascii"))
    output.extend(b"0000000000 65535 f \n")
    for object_id in range(1, content_id):
        output.extend(f"{offsets[object_id]:010d} 00000 n \n".encode("ascii"))
    output.extend(
        f"trailer << /Size {content_id} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(output)
