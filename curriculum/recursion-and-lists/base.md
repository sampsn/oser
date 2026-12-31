# Print a number in any base with recursion

**Platform** — Any computer with a browser · C17

## Description

Read a number and a base from 2 to 10. Print the number in that base. Write a function that prints the digits by calling itself.

## Example

A function that calls itself is recursive. This one adds up the numbers from 1 to `n`.

```c
#include <stdio.h>

int sum_to(int n) {
    if (n == 0) {
        return 0;
    }
    return n + sum_to(n - 1);
}

int main(void) {
    printf("%d\n", sum_to(4));
    return 0;
}
```

It prints 10. Every recursive function needs two parts.

- A case it can answer at once. Here that is `n == 0`. It is called the base case, which has nothing to do with number bases.
- A smaller version of the same problem. `sum_to(4)` waits for `sum_to(3)`, which waits for `sum_to(2)`, and so on.

**Try first** — Take 13 in base 2. `13 % 2` is 1, which is the last digit. `13 / 2` is 6, which holds all the digits before it. So print 6 in base 2 first, then print the 1. Decide when there are no digits left to print first.

## Concepts to learn

1. **Solving a smaller problem first** <!-- use smaller-problem | functions control -->

   Trust that the smaller call works, then ask what is left to do. Each call must get closer to the base case, or the calls never stop.\
   **Read** — [MIT 6.031 · Recursion][@mit-recursion] · Start with the opening example. It uses another language, but the idea is the same

   <details><summary>Review questions</summary>
   <details><summary>What happens if sum_to has no base case?</summary>It keeps calling itself until the program runs out of space and fails.</details>
   <details><summary>Why does sum_to(-1) never reach the base case above?</summary>Each call moves further below zero, away from it.</details>
   <p><strong>Common misconception</strong> “A function has to finish before it can be called again.”</p>
   </details>

2. **The call stack** <!-- use call-stack | stack arrays -->

   Each call gets its own parameters and local variables. Unfinished calls pile up on the stack, and the newest one finishes first. This is why printing after the inner call puts the digits in the right order.\
   **Read** — [Princeton · Stacks][@algs4-13stacks] · Read how a stack hands back the newest item first

   <details><summary>Review questions</summary>
   <details><summary>Do all the unfinished calls share one variable n?</summary>No. Each call has its own.</details>
   <details><summary>You print the digit before making the inner call. What changes?</summary>The digits come out backward.</details>
   </details>

**Scope** — Assume a number from 0 through 1000000000 and a valid base. Print each digit with `%d` and add the newline in `main`. In the debugger, stop inside the function and look at the list of calls.

## Workshop tests

Read a number and a base from one line. Print the number in that base, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Binary | `13 2` | `1101` |
| Same base | `905 10` | `905` |
| Octal | `64 8` | `100` |
| Zero | `0 2` | `0` |
| One digit | `6 7` | `6` |
| Large number | `1000000000 10` | `1000000000` |

<!-- Generated source links · npm run knowledge:sync -->

[@mit-recursion]: https://web.mit.edu/6.031/www/sp22/classes/14-recursion/
[@algs4-13stacks]: https://algs4.cs.princeton.edu/13stacks/
