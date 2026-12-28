---
name: verify
description: Check what was done before saying “done” — file edits, code, documents, calculations; open the result and compare it with the request
---

## When to Use
Any work after which something should have changed: a file, code, a document, a spreadsheet, a folder. Open the skill at the start, do the check before the final answer.

## Procedure
1. List from the request everything that should come out of it, item by item. Conditions such as “do not touch”, “only”, “up to 2 pages” are items too.
2. Do the work.
3. For every item choose a check that could fail, and run it afresh, after the last edit:

| What you say | How to check it | What is not enough |
|---|---|---|
| the file is changed | open it, find the new text and make sure the old one is gone | the tool answered “ok” |
| the tests pass | run them all and read the result | they passed before the edit |
| the bug is fixed | repeat what caused it | the code looks right |
| the document is ready | open and read it: headings, tables, figures | the file was created |
| the total is right | work it out another way | the formula is written |
| nothing else was touched | compare the list of files or `git diff` | “I did not change that” |

4. If a check fails, fix it and start the check over. If you cannot make it work, say so.
5. In the answer say what was done and how it was checked. Name plainly what you could not check.

## Pitfalls
- “Should work” or “most likely” in the final answer is a sign that there was no check.
- One passed check does not prove the other items.
- Never weaken a test or a condition to make the check pass.

## Verification
For every item from step 1 there is a tool call with a result in this chat, made after the last edit.
