# Convert seconds with variables and arithmetic

**Platform** — Any computer with a browser · C17

## Description

Read a number of seconds and print it as hours, minutes and seconds. Use variables to hold the values and arithmetic to split them.

## Example

This program converts days to weeks. It shows every tool you need for the exercise.

```c
#include <stdio.h>

int main(void) {
    int days;
    scanf("%d", &days);

    int weeks = days / 7;
    int left = days % 7;
    printf("%d weeks and %d days\n", weeks, left);
    return 0;
}
```

Run it, type `17` as standard input and send it. It prints `2 weeks and 3 days`.

- `int days;` creates a variable, a named place for a whole number.
- `scanf("%d", &days);` reads a whole number and stores it in `days`. Copy the `&` for now. It tells `scanf` where the variable is, and [the pointer exercises](../pointers-and-memory/order.md) explain it properly.
- `%d` inside `printf` marks where a whole number goes. The values follow in the same order.
- `/` divides and drops the remainder. `%` gives the remainder.

**Try first** — Work out 3661 seconds on paper. Take out the full hours first, then split what is left.

## Concepts to learn

1. **Variables and assignment** <!-- use variables | control -->

   A variable has a type, a name and a value. `=` stores the value on the right in the variable on the left. It is an instruction, not a statement that two things are equal.\
   **Read** — [*Beej’s Guide to C* · §3.1][@beej-variables#variables]

   <details><summary>Review questions</summary>
   <details><summary>After int x = 3; x = x + 1; what is x?</summary>Four. The right side is worked out first, then stored.</details>
   <details><summary>What does a new int variable hold before you give it a value?</summary>Nothing you can rely on. Set it before you read it.</details>
   <p><strong>Common misconception</strong> “A new variable always starts at zero.”</p>
   </details>

2. **Whole numbers and their limits** <!-- use whole-numbers | integers bits -->

   An `int` uses a fixed number of bits, so it has a largest and a smallest value. On most computers today the largest is 2147483647. Dividing one `int` by another drops the fraction.\
   **Read** — [*Beej’s Guide to C* · §3.1.2][@beej-variables#variable-types] and [§3.2.1][@beej-variables#arithmetic]

   <details><summary>Review questions</summary>
   <details><summary>What is 7 / 2 when both are int values?</summary>Three. The fraction is dropped.</details>
   <details><summary>What is 7 % 2?</summary>One, the remainder.</details>
   <p><strong>Common misconception</strong> “Storing 7 / 2 in a double gives 3.5.”</p>
   </details>

3. **Reading input** <!-- use reading-input | streams -->

   A program can read what someone types. This is called standard input. `scanf` skips spaces before a number and returns how many values it managed to read.\
   **Read** — [scanf(3)][@man7-scanf-3] · Start with the description and the `d` conversion

   <details><summary>Review questions</summary>
   <details><summary>What does scanf("%d", &amp;n) return if the input is the word cat?</summary>Zero, because no number could be read.</details>
   <details><summary>What happens to n in that case?</summary>It keeps whatever it held before.</details>
   </details>

**Scope** — Assume one whole number from 0 through 1000000. Print three numbers, even when some are zero.

## Workshop tests

Read a whole number of seconds. Print the hours, minutes and seconds in the form shown, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Zero | `0` | `0h 0m 0s` |
| Under a minute | `59` | `0h 0m 59s` |
| Exactly one minute | `60` | `0h 1m 0s` |
| One of each | `3661` | `1h 1m 1s` |
| More than a day | `90000` | `25h 0m 0s` |

<!-- Generated source links · npm run knowledge:sync -->

[@beej-variables#variables]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#variables
[@beej-variables#variable-types]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#variable-types
[@beej-variables#arithmetic]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#arithmetic
[@man7-scanf-3]: https://man7.org/linux/man-pages/man3/scanf.3.html
