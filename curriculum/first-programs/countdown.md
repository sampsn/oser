# Count down with a loop

**Platform** — Any computer with a browser · C17

## Description

Read a number and count down from it to 1 on one line. Finish with the word `liftoff`. Use a loop so the same code works for any starting number.

## Example

This program counts up. The loop repeats its block while the condition in the middle is true.

```c
#include <stdio.h>

int main(void) {
    for (int i = 1; i <= 3; i++) {
        printf("%d ", i);
    }
    printf("done\n");
    return 0;
}
```

It prints `1 2 3 done`. The three parts of `for` are the start, the condition to keep going and the change after each turn. `i++` adds one to `i`. This `while` loop does the same work.

```c
int i = 1;
while (i <= 3) {
    printf("%d ", i);
    i++;
}
```

**Try first** — Make a table with one row per turn. Write the value of `i`, whether the condition holds and what is printed. Include the last row, where the condition is false. If a program never stops, press **Stop** and check that something in the condition changes.

## Concepts to learn

1. **Loops** <!-- use loops | control -->

   A loop checks its condition before every turn. If the condition is false at the start, the block never runs. Something inside the loop must move it toward ending.\
   **Read** — [*Beej’s Guide to C* · §§3.3.2–3.3.4][@beej-variables#whilestat]

   <details><summary>Review questions</summary>
   <details><summary>How many times does for (int i = 0; i &lt; 5; i++) run its block?</summary>Five times, with i from 0 through 4.</details>
   <details><summary>What is printed by the block when the condition starts out false?</summary>Nothing. The block is skipped.</details>
   <p><strong>Common misconception</strong> “A for loop always runs at least once.”</p>
   </details>

2. **Tracking state through a loop** <!-- use tracking-state | state control -->

   The variables a loop changes are its state. When a loop is off by one, write down the state at the start of each turn and find the first row that is wrong.\
   **Read** — [*Beej’s Guide to C* · §3.3.4][@beej-variables#forstat]

   <details><summary>Review questions</summary>
   <details><summary>A countdown from 3 prints 3 2 1 0. Which part should you check first?</summary>The condition. It lets the loop run once too often.</details>
   <details><summary>What happens if a countdown loop uses i++ instead of i--?</summary>The value moves away from the end, so the loop runs far too long.</details>
   </details>

**Scope** — Assume a number from 0 through 100. Put one space after each number and none after `liftoff`.

## Workshop tests

Read a whole number. Print each value down to 1 followed by one space, then liftoff and a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Five | `5` | `5 4 3 2 1 liftoff` |
| One | `1` | `1 liftoff` |
| Nothing to count | `0` | `liftoff` |
| Two digits | `11` | `11 10 9 8 7 6 5 4 3 2 1 liftoff` |

<!-- Generated source links · npm run knowledge:sync -->

[@beej-variables#whilestat]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#whilestat
[@beej-variables#forstat]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#forstat
