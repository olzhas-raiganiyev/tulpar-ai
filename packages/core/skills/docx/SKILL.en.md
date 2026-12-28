---
name: docx
description: Create or edit a Word document (docx) — a letter, CV, report, contract
---

## When to Use
You need a new .docx file or an edit of an existing one. read_file can read docx by itself, no skill is needed for that.

## Procedure
The `docpy` command in bash is Python with the python-docx library and our docs_kit module. Everything is already installed, there is no need to search the disk: just run `docpy`. Plain python3 does not have the docs_kit module.

**A new document.** Save the script with write_file to `make_doc.py`, run `docpy make_doc.py`, then delete the script.

```python
from docx import Document
from docx.shared import Pt, Cm

doc = Document()
doc.styles["Normal"].font.name = "Arial"
doc.styles["Normal"].font.size = Pt(11)

doc.add_heading("Title", level=0)             # the title of the document
doc.add_paragraph("A plain paragraph.")
doc.add_heading("Section", level=1)           # a section is a style, not bold text
doc.add_paragraph("A list item", style="List Bullet")
p = doc.add_paragraph("Deadline: ")
p.add_run("30 April").bold = True

rows = [("Item", "Price"), ("Desk", "68,000")]
t = doc.add_table(rows=0, cols=2, style="Table Grid")
for row in rows:
    for cell, text in zip(t.add_row().cells, row):
        cell.text = text
for cell in t.rows[0].cells:
    cell.paragraphs[0].runs[0].bold = True

doc.add_picture("logo.png", width=Cm(4))      # only if there is a picture
doc.save("new.docx")
```

**An edit.** Change only what was asked for.
1. `cp letter.docx "$TMPDIR/before.docx"` — a copy to compare with.
2. A script with the replacements:

```python
from docx import Document
from docs_kit import replace_text

doc = Document("letter.docx")
print(replace_text(doc, "Vector Ltd", "Horizon Ltd"))   # how many places were replaced
doc.save("letter.docx")
```

replace_text changes text in paragraphs, tables, headers and footers, footnotes and text boxes and keeps the formatting. 0 means there is no such text: read the file and copy it exactly.

A new paragraph after one you found: `copy.deepcopy(p._p)`, insert it with `p._p.addnext(new)`, then replace the text in it.

## Pitfalls
- `p.text = "..."` wipes the bold text, links and pictures of the paragraph. Use replace_text for edits.
- Do not rebuild someone else's document from scratch: the logo, headers and styles will be lost.
- Do not make up data that is not in the source files.

## Verification
1. An edit: `docpy -m docs_kit diff "$TMPDIR/before.docx" letter.docx` — the list has only the intended changes and no “LOST” lines.
2. read_file on the finished file: nothing is missing, sections are headings.
3. read_file with `"view": true` — how the page looks: nothing is cut off or out of place.
