---
name: pdf
description: Create a PDF, or merge, split or rotate PDF pages
---

## When to Use
You need a new .pdf file or work with the pages of an existing one. read_file can read PDF by itself, no skill is needed for that.

## Procedure
The `docpy` command in bash is Python with the reportlab and pypdfium2 libraries and our docs_kit module. Everything is already installed, there is no need to search the disk: just run `docpy`. Plain python3 does not have the docs_kit module.

**A new PDF.** Save the script with write_file to `make_pdf.py`, run `docpy make_pdf.py`, then delete the script.

```python
from docs_kit import pdf_font
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

font = pdf_font()                              # a font with Latin and Cyrillic letters
text = ParagraphStyle("text", fontName=font, fontSize=11, leading=15, spaceAfter=6)
head = ParagraphStyle("head", parent=text, fontName=font + "-Bold", fontSize=16, leading=20, spaceBefore=10)

table = Table([[Paragraph(str(c), text) for c in row] for row in [["Item", "Price"], ["Desk", "68,000"]]])
table.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.grey), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
story = [Paragraph("Title", head), Paragraph("A paragraph with <b>bold</b>.", text), Spacer(1, 0.4 * cm), table]
doc = SimpleDocTemplate("new.pdf", pagesize=A4, title="Title", leftMargin=2 * cm, rightMargin=2 * cm)
doc.build(story)
```

**Pages of existing PDFs** (numbers start at 0):

```python
import pypdfium2 as pdfium

out = pdfium.PdfDocument.new()
for path, pages in [("a.pdf", None), ("b.pdf", [0, 2])]:   # None means all pages
    out.import_pages(pdfium.PdfDocument(path), pages)
out[0].set_rotation(90)
out.save("result.pdf")
```

## Pitfalls
- Without pdf_font() any letters outside basic Latin turn into black squares.
- In Paragraph escape `&` and `<` that come from data: `xml.sax.saxutils.escape(s)`.
- The text inside an existing PDF cannot be edited. If there is a Word source, edit that; if not, tell the user.
- Do not overwrite the original PDF: save to a new file unless asked otherwise.

## Verification
1. read_file on the finished file: the number of pages, the text can be read.
2. read_file with `"view": true` — the letters are in place, the table does not run off the edge.
