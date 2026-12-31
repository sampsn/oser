# Find two bugs in a broken program

**Platform** — Any computer with a browser · C17

## Description

This program should read a count from 1 to 10, then that many numbers, and print the largest. It compiles, and it often prints the right answer. It has two bugs. Find both, explain each in one sentence and fix them.

```c
#include <stdio.h>

int largest(int values[], int n) {
    int best = 0;
    for (int i = 0; i <= n; i++) {
        if (values[i] > best) {
            best = values[i];
        }
    }
    return best;
}

int main(void) {
    int n;
    int values[10];
    if (scanf("%d", &n) != 1 || n < 1 || n > 10) {
        printf("bad count\n");
        return 1;
    }
    for (int i = 0; i < n; i++) {
        if (scanf("%d", &values[i]) != 1) {
            printf("bad number\n");
            return 1;
        }
    }
    printf("%d\n", largest(values, n));
    return 0;
}
```

## Expected behavior

For `3 4 9 2` it prints `9`. For `3 -5 -2 -9` it should print `-2`. Run the broken version on both before you change anything.

**Try first** — Copy the program into the editor. Set a breakpoint on the `if` inside `largest` and start the debugger. Step through each turn and watch `i`, `values[i]` and `best`. Compare them with what you expected. You can do the same by adding a `printf` inside the loop.

## Concepts to learn

1. **Finding where a program goes wrong** <!-- use finding-a-bug | debug build -->

   Start with an input that gives the wrong answer. Predict what each variable should hold, then look at what it does hold. The first difference is where the bug is, or just after it.\
   **Read** — [GDB · Breakpoints][@gdb]

   <details><summary>Review questions</summary>
   <details><summary>What does a breakpoint do?</summary>It pauses the program at a chosen line so you can look at its variables.</details>
   <details><summary>You change three things and the bug disappears. What is the problem?</summary>You do not know which change fixed it, or whether another one hid it.</details>
   <p><strong>Common misconception</strong> “No compiler errors means no bugs.”</p>
   </details>

2. **Choosing test inputs** <!-- use choosing-tests | testing arrays -->

   A test is an input with a known answer. Pick ones that could break the program, such as a single value, all negative numbers or a full array. Keep every input that ever failed and run it again after each change.\
   **Read** — [MIT 6.031 · Testing][@mit-testing] · Choosing test cases by partitioning. Its examples use another language, but the method is the same

   <details><summary>Review questions</summary>
   <details><summary>Why does 3 4 9 2 fail to reveal the bad starting value?</summary>Its numbers are above zero, so the starting value never wins.</details>
   <details><summary>Why can a loop that reads one slot too many still print the right answer?</summary>The extra slot may happen to hold a small number.</details>
   </details>

**Scope** — Change as little as possible. Two short edits are enough, and `main` is correct.

## Workshop tests

Read a count and that many whole numbers from one line. Print the largest, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Positive numbers | `3 4 9 2` | `9` |
| All negative | `3 -5 -2 -9` | `-2` |
| One negative | `1 -8` | `-8` |
| Largest first | `4 7 1 1 1` | `7` |
| Full array | `10 1 2 3 4 5 6 7 8 9 10` | `10` |

<!-- Generated source links · npm run knowledge:sync -->

[@gdb]: https://sourceware.org/gdb/current/onlinedocs/gdb.html/Breakpoints.html
[@mit-testing]: https://web.mit.edu/6.031/www/sp22/classes/03-testing/
