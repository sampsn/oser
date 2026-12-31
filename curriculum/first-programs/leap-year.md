# Test for a leap year with `if` and `else`

**Platform** — Any computer with a browser · C17

## Description

Read a year and print `leap` or `common`. A year is a leap year when it divides evenly by 4. Years that divide by 100 are the exception, unless they also divide by 400.

## Example

This program sorts a temperature into three groups.

```c
#include <stdio.h>

int main(void) {
    int degrees;
    scanf("%d", &degrees);

    if (degrees < 10) {
        printf("cold\n");
    } else if (degrees < 25) {
        printf("mild\n");
    } else {
        printf("hot\n");
    }
    return 0;
}
```

Only one branch runs. With `10`, the first test is false and the second is true, so it prints `mild`.

**Try first** — Decide by hand whether 1900, 2000, 2023 and 2024 are leap years. Write down which rule settled each one. A number divides evenly when the remainder from `%` is zero.

## Concepts to learn

1. **Branches and comparisons** <!-- use branches | control -->

   `if` runs a block only when its condition is true. `==` compares two values, while `=` stores one. C treats zero as false and anything else as true.\
   **Read** — [*Beej’s Guide to C* · §3.3.1][@beej-variables#ifstat]

   <details><summary>Review questions</summary>
   <details><summary>What does if (x = 5) do?</summary>It stores 5 in x and always runs the block, because 5 is not zero.</details>
   <details><summary>Two conditions in an else if chain are true. Which block runs?</summary>Only the first one that is true.</details>
   <p><strong>Common misconception</strong> “A single equals sign compares two values.”</p>
   </details>

2. **Combining conditions** <!-- use combining-conditions | control -->

   `&&` means and. `||` means or. `!` means not. Add parentheses when you mix them so the grouping is clear to a reader.\
   **Read** — [*Beej’s Guide to C* · §3.2.6][@beej-variables#boolean-operators]

   <details><summary>Review questions</summary>
   <details><summary>When is a &amp;&amp; b true?</summary>Only when both a and b are true.</details>
   <details><summary>Does 1 &lt; x &lt; 5 check that x is between 1 and 5?</summary>No. C compares 1 and x first, then compares that 0 or 1 with 5. Write 1 &lt; x &amp;&amp; x &lt; 5.</details>
   </details>

**Scope** — Assume a year from 1 through 9999. Several separate `if` tests are fine. Make it correct before you make it short.

## Workshop tests

Read one year. Print leap or common in lowercase, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Divides by four | `2024` | `leap` |
| Odd year | `2023` | `common` |
| Century | `1900` | `common` |
| Fourth century | `2000` | `leap` |
| Early year | `4` | `leap` |

<!-- Generated source links · npm run knowledge:sync -->

[@beej-variables#ifstat]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#ifstat
[@beej-variables#boolean-operators]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#boolean-operators
