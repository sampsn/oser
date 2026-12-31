# Swap two numbers through pointers

**Platform** — Any computer with a browser · C17

## Description

Read two numbers and print the smaller one first. Write a function `swap` that exchanges the values of two variables that belong to `main`.

## Example

Every variable lives at an address in memory. A pointer is a variable that holds an address. This function uses one to change a variable it does not own.

```c
#include <stdio.h>

void add_ten(int *p) {
    *p = *p + 10;
}

int main(void) {
    int score = 5;
    add_ten(&score);
    printf("%d\n", score);
    return 0;
}
```

It prints 15.

- `&score` means the address of `score`.
- `int *p` declares `p` as a pointer to an `int`.
- `*p` means the `int` that `p` points to. You can read it or change it.

This is why `scanf` needs `&`. It has to know where to put the number.

**Try first** — Draw two boxes labeled `a` and `b`. Write `*x = *y; *y = *x;` and follow it by hand. One value is lost. Decide where to keep it safe.

## Concepts to learn

1. **Addresses and pointers** <!-- use addresses | pointers -->

   A pointer’s type says what it points to. `NULL` is a special value that points to nothing. Following a null pointer, or one you never set, is undefined behavior.\
   **Read** — [*Beej’s Guide to C* · §§5.1–5.3][@pointers#ptmem]

   <details><summary>Review questions</summary>
   <details><summary>After int n = 3; int *p = &amp;n; *p = 8; what is n?</summary>Eight. *p is another way to reach n.</details>
   <details><summary>What is the difference between p and *p?</summary>p is an address. *p is the value stored at that address.</details>
   <p><strong>Common misconception</strong> “Declaring a pointer also creates something for it to point to.”</p>
   </details>

2. **Letting a function change its caller’s variables** <!-- use change-the-caller | functions pointers -->

   C copies arguments. When the argument is an address, the copy still leads to the same variable, so the function can change it.\
   **Read** — [*Beej’s Guide to C* · §5.4][@pointers#ptpass]

   <details><summary>Review questions</summary>
   <details><summary>Why does void swap(int a, int b) have no effect on the caller?</summary>It exchanges two copies that disappear when the function ends.</details>
   <details><summary>How do you call swap(int *a, int *b) with variables x and y?</summary>swap(&amp;x, &amp;y).</details>
   </details>

**Scope** — Do the exchange inside `swap` and print from `main`. Assume two whole numbers.

## Workshop tests

Read two whole numbers. Print the smaller, one space, the larger and a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Needs a swap | `9 4` | `4 9` |
| Already in order | `4 9` | `4 9` |
| Equal | `6 6` | `6 6` |
| Negative | `1 -1` | `-1 1` |

<!-- Generated source links · npm run knowledge:sync -->

[@pointers#ptmem]: https://beej.us/guide/bgc/html/split/pointers.html#ptmem
[@pointers#ptpass]: https://beej.us/guide/bgc/html/split/pointers.html#ptpass
