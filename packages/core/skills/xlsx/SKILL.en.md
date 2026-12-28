---
name: xlsx
description: Create or edit an Excel spreadsheet (xlsx) — an estimate, report, calculation with formulas
---

## When to Use
You need a new .xlsx file or an edit of an existing one. read_file can read xlsx by itself, no skill is needed for that.

## Procedure
The `docpy` command in bash is Python with the openpyxl library and our docs_kit module. Everything is already installed, there is no need to search the disk: just run `docpy`. Plain python3 does not have the docs_kit module.

**A new workbook.** Save the script with write_file to `make_book.py`, run `docpy make_book.py`, then delete the script.

```python
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

wb = Workbook()
ws = wb.active
ws.title = "Data"
ws.append(["Region", "Amount"])
ws.append(["Almaty", 210000])                  # numbers as numbers, dates as datetime.date
for c in ws[1]:
    c.font = Font(bold=True)
    c.fill = PatternFill("solid", fgColor="DDE7F3")
ws.freeze_panes = "A2"
ws.column_dimensions["A"].width = 20           # otherwise long text is cut off

out = wb.create_sheet("Totals")
out["A1"], out["B1"] = "Region", "Amount"
out["A2"] = "Almaty"
out["B2"] = "=SUMIF(Data!A:A,A2,Data!B:B)"  # calculations are formulas
out["B2"].number_format = "#,##0"
wb.save("new.xlsx")
```

**An edit.**
1. `cp estimate.xlsx "$TMPDIR/before.xlsx"` — a copy to compare with.
2. Open it and change only the cells you need:

```python
from openpyxl import load_workbook
from docs_kit import insert_row

wb = load_workbook("estimate.xlsx")            # without data_only: otherwise the formulas are lost
ws = wb["Estimate"]
ws["C2"] = 460
insert_row(ws, 6)                              # a new row 6, formulas in the whole workbook are shifted
ws["A6"], ws["B6"], ws["C6"] = "Installation", 2, 45000
ws["D6"] = "=B6*C6"
ws["D7"] = "=SUM(D2:D6)"                       # extend the range of the total yourself
wb.save("estimate.xlsx")
```

insert_row copies the formatting of the row above and prints which ranges do not include the new row: fix them.

## Pitfalls
- `ws.insert_rows` does not shift formulas, so the totals become wrong. Use insert_row from docs_kit.
- Function names in formulas are in English, the separator is a comma: `=SUM(A1:A5)`, `=IF(A1>0,1,0)`.
- A sheet name with a space goes in quotes: `='Sheet 1'!A1`.
- Open an .xlsm file with `keep_vba=True`.
- openpyxl can lose complex charts, pivot tables and slicers. If the comparison prints “LOST”, put the copy back and tell the user.

## Verification
1. An edit: `docpy -m docs_kit diff "$TMPDIR/before.xlsx" estimate.xlsx` — the list has only the intended changes. “value not saved” next to formulas is fine: Excel will calculate them when the file is opened.
2. read_file on the finished file: every formula refers to the right cells, the range of the total includes all the rows.
3. Work out the total separately in docpy and compare it with the meaning of the task; give the user that number.
4. read_file with `"view": true` — column widths and number formats. Without LibreOffice the values of formulas may be empty.
