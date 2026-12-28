---
name: pptx
description: Create or edit a PowerPoint presentation (pptx) — slides and speaker notes
---

## When to Use
You need a new .pptx file or an edit of an existing one. read_file can read pptx by itself, no skill is needed for that.

## Procedure
The `docpy` command in bash is Python with the python-pptx library and our docs_kit module. Everything is already installed, there is no need to search the disk: just run `docpy`. Plain python3 does not have the docs_kit module.

**A new presentation.** First write down a title, 2–6 short lines and notes for every slide. Save the script with write_file to `make_deck.py`, run `docpy make_deck.py`, then delete the script.

```python
from docs_kit import new_presentation

deck = new_presentation()                      # 16:9
s = deck.slides.add_slide(deck.slide_layouts[0])   # title slide
s.shapes.title.text = "The topic of the talk"
s.placeholders[1].text = "Who and when"

slides = [
    ("The problem", ["18% of orders are late", "Losses: 31 million a year"], "Details for the speaker."),
]
for title, lines, notes in slides:
    s = deck.slides.add_slide(deck.slide_layouts[1])   # title and list
    s.shapes.title.text = title
    s.placeholders[1].text = "\n".join(lines)          # each line is a separate item
    s.notes_slide.notes_text_frame.text = notes
deck.save("new.pptx")
```

A table or a picture goes on layout 5 (title only):

```python
from pptx.util import Inches
t = s.shapes.add_table(3, 2, Inches(1), Inches(2), Inches(11), Inches(2)).table
t.cell(0, 0).text = "Year"
s.shapes.add_picture("chart.png", Inches(1), Inches(2), height=Inches(4.5))
```

**An edit.**
1. `cp talk.pptx "$TMPDIR/before.pptx"` — a copy to compare with.
2. A script with the replacements:

```python
from pptx import Presentation
from docs_kit import replace_text

deck = Presentation("talk.pptx")
print(replace_text(deck, "2025", "2026"))      # how many places were replaced, formatting is kept
deck.save("talk.pptx")
```

## Pitfalls
- The title goes only in `shapes.title`, not in a separate text box.
- More than 6 lines or long sentences do not fit: put the details in the notes.
- An empty placeholder shows as “Click to add text”: fill it or remove it with `ph._element.getparent().remove(ph._element)`.
- Someone else's presentation has its own layouts: look at `[l.name for l in deck.slide_layouts]`.

## Verification
1. An edit: `docpy -m docs_kit diff "$TMPDIR/before.pptx" talk.pptx` — only the intended changes and no “LOST” lines.
2. read_file on the finished file: the number of slides, titles, lines, notes.
3. read_file with `"view": true` — the text does not run off the edge or overlap.
