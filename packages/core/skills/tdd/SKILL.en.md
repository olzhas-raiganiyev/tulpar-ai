---
name: tdd
description: Write code through tests — first a test that fails, then the code; for a new feature or a fix when tests are asked for
---

## When to Use
The user asks for tests or for test-first work, and the project has something to run them with. Not needed for a one-off script.

## Procedure
1. Find how the project runs its tests and how they are written, and run them: does everything pass before your work?
2. Write down the behaviour you need as “input → output” examples. The usual case first, then the edges: empty, zero, wrong input.
3. Repeat for one example at a time:
   - write one test through what is used from outside, not through internal functions;
   - run it and make sure it fails, and for the right reason, not because of a typo or an import;
   - write the simplest code that makes it pass;
   - run all the tests.
4. When everything passes, tidy the code without changing its behaviour and run the tests again.

## Pitfalls
- Take the expected value from the task or work it out separately. If the test computes it the same way as the code, it checks nothing.
- Do not write all the tests at once and then all the code: the first examples change your idea of the task.
- If a test you did not write fails, find out why. Change or delete it only with the user's consent.

## Verification
Every new test in this chat first failed, then passed. The final run of all the tests was made after the last edit.
