# Reverse a list with an array

**Platform** — Any computer with a browser · C17

## Description

Read a count, then that many whole numbers. Print the numbers in reverse order. You cannot print the last number first until you have stored them all, so keep them in an array.

## Example

An array holds several values of one type. This program stores four temperatures and prints each with its position.

```c
#include <stdio.h>

int main(void) {
    int temps[4] = {18, 21, 19, 24};

    for (int i = 0; i < 4; i++) {
        printf("%d: %d\n", i, temps[i]);
    }
    return 0;
}
```

Positions, called indexes, start at zero. Four values use indexes 0, 1, 2 and 3. There is no `temps[4]`.

To read into one slot, write `scanf("%d", &temps[i]);`.

**Try first** — For three numbers, write down the index of the last one. Write the same thing using the count `n`. Your second loop starts there and ends at zero.

## Concepts to learn

1. **Arrays and indexes** <!-- use array-indexes | arrays -->

   An array has a fixed size. Keep a separate count of how many slots you filled, and loop over that count rather than the size.\
   **Read** — [*Beej’s Guide to C* · §§6.1–6.3][@arrays#easy-example]

   <details><summary>Review questions</summary>
   <details><summary>What is the last valid index of int a[10]?</summary>Nine.</details>
   <details><summary>An array has 100 slots and you read 3 numbers. Which slots should you print?</summary>Indexes 0, 1 and 2. The rest were never filled.</details>
   <p><strong>Common misconception</strong> “An array of ten values goes up to index ten.”</p>
   </details>

2. **Staying inside the array** <!-- use staying-inside | arrays -->

   C does not check an index for you. Reading or writing past the end is undefined behavior, which means anything may happen. The program might crash, or quietly change another variable. The Workshop adds checks that report many of these mistakes. A plain compiler does not.\
   **Read** — [*Beej’s Guide to C* · §6.4][@arrays#out-of-bounds]

   <details><summary>Review questions</summary>
   <details><summary>A program writes to a[10] in a ten-slot array and seems to work. Is it correct?</summary>No. The behavior is undefined and may fail on another run or computer.</details>
   <details><summary>When should you check a count that came from input?</summary>Before using it to fill the array.</details>
   </details>

**Scope** — Make an array of 100 numbers. If the count is missing, below 1 or above 100, print `bad count` instead. Print one space between numbers and none at the end.

## Workshop tests

Read a count and that many whole numbers from one line. Print them in reverse, separated by one space, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Three numbers | `3 10 20 30` | `30 20 10` |
| One number | `1 5` | `5` |
| Negative values | `4 -1 0 1 -2` | `-2 1 0 -1` |
| Count of zero | `0` | `bad count` |
| Too many | `101 1 2 3` | `bad count` |

<!-- Generated source links · npm run knowledge:sync -->

[@arrays#easy-example]: https://beej.us/guide/bgc/html/split/arrays.html#easy-example
[@arrays#out-of-bounds]: https://beej.us/guide/bgc/html/split/arrays.html#out-of-bounds
