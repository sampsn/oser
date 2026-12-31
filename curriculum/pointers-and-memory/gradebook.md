# Keep a grade book that grows

**Platform** — Any computer with a browser · C17

## Description

Build a grade book that takes commands. Store the entries in an array of structs that grows when it is full, so there is no fixed limit on how many people you can add.

| Command | What it does |
| --- | --- |
| `add NAME SCORE` | Store the score. If the name is already there, replace its score |
| `find NAME` | Print the score, or `missing` if there is no such name |
| `count` | Print how many names are stored |
| `end` | Free everything and exit |

## Expected behavior

For `add ada 90 add ben 72 find ben end`, print `72`. Commands can sit on one line or on separate lines, because `scanf` with `%s` skips spaces and newlines alike.

**Try first** — Get all four commands working with a fixed array of 100 entries. Then start with room for two and double it when it fills up. Add five names to check that the first ones survive. `strcmp` from `string.h` returns 0 when two strings are equal.

## Concepts to learn

1. **Growing an array** <!-- use growing-an-array | allocation fail -->

   `realloc` changes the size of a block and may move it. Store its result in a second pointer and check it. If you overwrite your only pointer with `NULL`, the old block is lost.\
   **Read** — [*Beej’s Guide to C* · §12.5][@alloc#changing-allocated-size-with-realloc]

   <details><summary>Review questions</summary>
   <details><summary>realloc fails. What happened to the old block?</summary>It is still there with its contents, and you still have to free it.</details>
   <details><summary>You kept a pointer to entry 0 before growing the array. Is it still safe to use?</summary>No. The array may have moved. Use an index instead.</details>
   <p><strong>Common misconception</strong> “realloc always keeps the block at the same address.”</p>
   </details>

2. **Comparing strings** <!-- use comparing-strings | strings pointers -->

   `==` on two strings compares addresses, not letters. `strcmp` walks through both until they differ or end.\
   **Read** — [*Beej’s Guide to C* · §7.7][@strings#copying-a-string]

   <details><summary>Review questions</summary>
   <details><summary>Two arrays both hold "ada". Is a == b true?</summary>No. They are different arrays with different addresses.</details>
   <details><summary>What does if (strcmp(a, b)) test?</summary>That the strings are different, because equal strings give 0.</details>
   </details>

3. **Checking memory use** <!-- use checking-memory | sanitize testing -->

   Some memory mistakes give the right output anyway. The Workshop runs your C code with checkers called sanitizers. On your own computer, turn them on with `cc -g -fsanitize=address,undefined`. A report names the line to look at.\
   **Read** — [Clang · AddressSanitizer][@asanc] and [UndefinedBehaviorSanitizer][@ubsan]

   <details><summary>Review questions</summary>
   <details><summary>All tests pass but a sanitizer reports a bad read. Is the program correct?</summary>No. It depends on behavior C does not define.</details>
   <details><summary>Which test is most likely to reveal a bug in growing the array?</summary>One that adds more entries than the first size and then reads an early one.</details>
   </details>

**Scope** — Assume valid commands, names of at most 31 letters and scores that fit in an `int`. Stop cleanly if input ends without `end`. Searching from the start each time is fine. A [hash table](../03-cache/README.md) comes later.

**Next** — Meet three ideas that later projects rely on in [Recursion, sorting and linked lists](../recursion-and-lists/README.md).

## Workshop tests

Read commands from one line until end. Print the result of each find or count on its own line. Each case here prints one line.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Find a score | `add ada 90 add ben 72 find ben end` | `72` |
| Missing name | `add ada 90 find cal end` | `missing` |
| Replace a score | `add ada 90 add ada 95 find ada end` | `95` |
| Count without repeats | `add ada 1 add ada 2 add ben 3 count end` | `2` |
| Survives growth | `add a 1 add b 2 add c 3 add d 4 add e 5 find a end` | `1` |
| Empty book | `count end` | `0` |

<!-- Generated source links · npm run knowledge:sync -->

[@alloc#changing-allocated-size-with-realloc]: https://beej.us/guide/bgc/html/split/manual-memory-allocation.html#changing-allocated-size-with-realloc
[@strings#copying-a-string]: https://beej.us/guide/bgc/html/split/strings.html#copying-a-string
[@asanc]: https://clang.llvm.org/docs/AddressSanitizer.html
[@ubsan]: https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html
