# Search an array through a pointer

**Platform** — Any computer with a browser · C17

## Description

Read a count and that many numbers. Print the index of the largest one. If it appears more than once, print the first index. Put the search in a function that receives a pointer to the first number and the count.

## Example

When you pass an array to a function, the function receives a pointer to its first element. It cannot tell how long the array is, so you pass the length too.

```c
#include <stdio.h>

int sum(const int *values, int n) {
    int total = 0;
    for (int i = 0; i < n; i++) {
        total += values[i];
    }
    return total;
}

int main(void) {
    int prices[3] = {5, 10, 20};
    printf("%d\n", sum(prices, 3));
    printf("%d\n", sum(prices + 1, 2));
    return 0;
}
```

It prints 35, then 30. `prices + 1` points to the second element, so the second call never sees the 5. `const` promises that `sum` will not change the values.

**Try first** — Predict the result of `sum(prices + 2, 1)`. Then explain why `sum(prices + 1, 3)` is a mistake even if it prints a number.

## Concepts to learn

1. **Arrays and pointers** <!-- use arrays-and-pointers | pointers arrays -->

   `values[i]` and `*(values + i)` mean the same thing. An array is not a pointer, but in most expressions its name turns into a pointer to its first element.\
   **Read** — [*Beej’s Guide to C* · §6.6][@arrays#arrays-and-pointers]

   <details><summary>Review questions</summary>
   <details><summary>int *p points to a[2]. What is p[1]?</summary>a[3], the next element.</details>
   <details><summary>Inside a function with an int *values parameter, does sizeof values give the array size?</summary>No. It gives the size of a pointer.</details>
   <p><strong>Common misconception</strong> “A function can work out the length of an array it was passed.”</p>
   </details>

2. **Keeping a pointer in range** <!-- use pointer-range | bounds -->

   Adding 1 to a pointer moves it one element, not one byte. A pointer may point just past the last element, but you must not read there.\
   **Read** — [*Beej’s Guide to C* · §6.4][@arrays#out-of-bounds]

   <details><summary>Review questions</summary>
   <details><summary>An int uses four bytes. How many bytes does p + 1 move an int pointer?</summary>Four, the size of one element.</details>
   <details><summary>int a[3]; is it valid to read a[3]?</summary>No. It is one past the end.</details>
   </details>

**Scope** — Accept 1 through 100 numbers. Print `bad count` for any other count. Return the index from the function and print it in `main`.

## Workshop tests

Read a count and that many whole numbers from one line. Print the index of the first largest value, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| In the middle | `4 5 1 7 3` | `2` |
| First of two | `4 2 8 8 1` | `1` |
| Only one | `1 -4` | `0` |
| All negative | `3 -9 -3 -6` | `1` |
| Bad count | `0` | `bad count` |

<!-- Generated source links · npm run knowledge:sync -->

[@arrays#arrays-and-pointers]: https://beej.us/guide/bgc/html/split/arrays.html#arrays-and-pointers
[@arrays#out-of-bounds]: https://beej.us/guide/bgc/html/split/arrays.html#out-of-bounds
