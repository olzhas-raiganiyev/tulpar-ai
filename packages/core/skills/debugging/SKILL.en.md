---
name: debugging
description: Find the cause of a bug — a program crashes, gives wrong results, is slow or fails now and then; reproduce the failure first, then fix
---

## When to Use
Something is broken and the cause is not obvious at first glance. If the error message points straight at a typo, just fix it.

## Procedure
1. **Reproduce the failure.** Read the whole error message and find one command that shows exactly what the user complains about. Run it. Do not change the code until you have such a command. Read what the right behaviour is in the README, the tests or the user's words; do not invent it.
   If it does not reproduce, say what you tried and ask for what is missing: a file, steps, a version.
2. **Make it smaller.** Remove input data and steps one at a time while the failure stays. The smaller the example, the fewer the suspects.
3. **Guess.** Write 2–4 possible causes, the most likely first. For each one write what you will see if it is true: “if it is the encoding, a file with plain ASCII will not fail”.
4. **Check one at a time.** One change or one printed value at a time. If it is not confirmed, put things back and take the next one. Do not fix several places at once: you will not know what helped.
5. **Go to the source.** A wrong value came from somewhere else: find where it appeared and fix it there, not where it crashed.
6. **Fix the cause.** If there are tests, add one that fails without the fix. Look for the same mistake in the code nearby.
7. **Check.** The command from step 1 passes, and so do the existing tests. Remove your debug output and temporary files.

## Pitfalls
- Three fixes did not help: stop, the guess is wrong. Go back to step 2.
- A `try/except` around the crash, a skipped test or a retry “just in case” hides the bug instead of fixing it.
- A failure that comes and goes: repeat the command 20–50 times and compare the share of failures before and after the fix.

## Verification
The same command failed before the fix and passes after it, and you ran it both times. The answer names the cause in one sentence, not only the fix.
