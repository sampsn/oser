# Sort a list of numbers

**Platform** — Any computer with a browser · C17

## Description

Read a count and that many numbers. Print them from smallest to largest. Write the sort yourself.

Use this method, called selection sort. Find the smallest number and swap it into the first position. Then find the smallest of the rest and swap it into the second. Carry on until everything is in place.

## Example

Follow the method on four numbers. The bar separates the finished part from the rest.

```text
| 7 3 9 1    smallest is 1, swap it with 7
1 | 3 9 7    smallest is 3, already in place
1 3 | 9 7    smallest is 7, swap it with 9
1 3 7 | 9    one number left, so it is done
```

A check like this one is useful while you work.

```c
#include <stdio.h>

int is_sorted(const int *values, int n) {
    for (int i = 1; i < n; i++) {
        if (values[i - 1] > values[i]) {
            return 0;
        }
    }
    return 1;
}

int main(void) {
    int a[4] = {1, 3, 9, 7};
    printf("%d\n", is_sorted(a, 4));
    return 0;
}
```

It prints 0, because 9 comes before 7.

**Try first** — Sort `5 2 4` on paper and write the whole list after each swap. You already have both tools you need, [a search for one position](../pointers-and-memory/position.md) and [a swap](../pointers-and-memory/order.md).

## Concepts to learn

1. **Selection sort** <!-- use selection-sort | sort arrays state -->

   After each round, the front of the array is finished and never changes again. A fact that stays true on every turn of a loop is called an invariant. It is a good thing to check when a sort goes wrong.\
   **Read** — [Princeton · Elementary sorts][@algs4-21elementary] · Selection sort

   <details><summary>Review questions</summary>
   <details><summary>After three rounds of selection sort, what do you know about the first three positions?</summary>They hold the three smallest numbers, in order.</details>
   <details><summary>Does selection sort need a second array?</summary>No. It swaps values inside the one it was given.</details>
   </details>

2. **How the work grows** <!-- use work-grows | cost -->

   For every position, the sort looks through the rest of the list. Twice as many numbers means about four times as many comparisons. Other methods grow far more slowly, and you will meet some later.\
   **Read** — [Open Data Structures · Introduction][@cost] · The part on asymptotic notation, when you want the formal version

   <details><summary>Review questions</summary>
   <details><summary>Sorting 1000 numbers takes about 500000 comparisons. Roughly how many for 2000?</summary>About two million, four times as many.</details>
   <details><summary>Is selection sort faster when the list is already sorted?</summary>Not in comparisons. It still searches the rest of the list for every position.</details>
   <p><strong>Common misconception</strong> “Twice as much data always takes twice as long.”</p>
   </details>

**Scope** — Accept 1 through 100 numbers and print `bad count` for any other count. Do not call `qsort`, the sort in the C library. Try it afterward and compare.

## Workshop tests

Read a count and that many whole numbers from one line. Print them in increasing order, separated by one space, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Mixed order | `4 7 3 9 1` | `1 3 7 9` |
| Already sorted | `3 1 2 3` | `1 2 3` |
| Reversed | `5 5 4 3 2 1` | `1 2 3 4 5` |
| Repeated values | `5 2 1 2 1 2` | `1 1 2 2 2` |
| Negative values | `3 0 -4 4` | `-4 0 4` |
| One number | `1 8` | `8` |
| Bad count | `0` | `bad count` |

<!-- Generated source links · npm run knowledge:sync -->

[@algs4-21elementary]: https://algs4.cs.princeton.edu/21elementary/
[@cost]: https://opendatastructures.org/ods-cpp/1_Introduction.html
