---
name: code-review
description: Check code changes before a commit or merge — bugs, missed requirements, broken project rules; no edits
---

## When to Use
The user asks you to look at code, a branch or recent changes. Fix what you find only if they asked for that.

## Procedure
1. Decide what to look at. By default it is everything uncommitted: `git status --short`, `git diff HEAD`, new files in full. If a branch or commit is named, use `git diff main...HEAD`. If there are no changes, say so.
2. Find out what was wanted: the user's request, commit messages, the task description. And the project rules: AGENTS.md, README, linter settings.
3. Read every changed piece together with what is around it: who calls the function, what it receives. From the diff alone it is easy to invent a bug or to miss one.
4. Look in order of importance:
   - **it breaks**: a wrong condition, an empty value, the edge of a range, an unhandled failure, a race, a forgotten call site;
   - **it is dangerous**: outside input in a command, SQL or a path, a secret in the code, extra permissions, data loss;
   - **it is not what was asked**: a requirement is missed or something extra was done;
   - **it is against the project rules**: only written rules, not your own taste.
5. Check every finding: name the input that shows it and run it if you can. If you cannot name one, it is a doubt, not a bug.
6. Write the report: first the result in one sentence (“safe to merge”, “do not merge: it loses data”), then the findings from important to minor. For each one give the file and line, what will happen and how to fix it.

## Pitfalls
- Three real bugs are more useful than twenty remarks about style. Do not list what the linter catches.
- If there are no bugs, say so; do not make them up.

## Verification
Every file from `git status` has been looked at. Each line you refer to exists in the file and contains what you wrote about.
