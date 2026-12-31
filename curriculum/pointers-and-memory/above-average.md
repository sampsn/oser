# Request memory with `malloc`

**Platform** — Any computer with a browser · C17

## Description

Read a count and that many numbers. Print how many of them are above the average. This time the list can be long, so ask for exactly the memory you need while the program runs, and give it back when you are done.

## Example

`malloc` reserves a number of bytes and returns a pointer to them. If it cannot, it returns `NULL`.

```c
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    int n = 5;
    int *squares = malloc(n * sizeof *squares);
    if (squares == NULL) {
        fprintf(stderr, "out of memory\n");
        return 1;
    }
    for (int i = 0; i < n; i++) {
        squares[i] = i * i;
    }
    printf("%d\n", squares[4]);
    free(squares);
    return 0;
}
```

It prints 16. `sizeof *squares` is the size of one element, so the whole expression is room for `n` of them. After `free`, the memory is no longer yours.

**Try first** — Remove the `free` and run it again. The program still prints 16, but the Workshop reports a possible memory leak and the line that asked for the memory. Without such a check, this mistake is easy to miss. [Valgrind][@valgrind-mc-manual] is another tool that finds it.

## Concepts to learn

1. **Asking for memory** <!-- use asking-for-memory | allocation fail -->

   A normal array disappears when its function ends. Memory from `malloc` stays until you free it. Its contents start out unknown. Check the pointer before the first use, because a request can fail.\
   **Read** — [*Beej’s Guide to C* · §§12.1–12.3][@alloc#allocating-and-deallocating-malloc-and-free]

   <details><summary>Review questions</summary>
   <details><summary>What does new memory from malloc contain?</summary>Nothing you can rely on. Write a value before reading it.</details>
   <details><summary>What should a program do when malloc returns NULL?</summary>Report the problem and stop using that pointer.</details>
   <p><strong>Common misconception</strong> “malloc fills the memory with zeros.”</p>
   </details>

2. **Giving it back once** <!-- use giving-it-back | lifetime -->

   Every successful `malloc` needs one `free`. Using memory after freeing it, or freeing it twice, is undefined behavior. Decide which part of the program is responsible for each block.\
   **Read** — [malloc(3)][@man7-malloc-3] · [*Beej’s Guide to C* · §12.1][@alloc#allocating-and-deallocating-malloc-and-free]

   <details><summary>Review questions</summary>
   <details><summary>What is a memory leak?</summary>Memory the program no longer uses but never freed.</details>
   <details><summary>Does free(p) change the value of p?</summary>No. p still holds the old address, which you must not use.</details>
   </details>

3. **Checking a size first** <!-- use checking-a-size | checked integers -->

   A size that comes from input could be negative or enormous. Check its range before you multiply. Also check that a total fits its type. `long long` holds much larger sums than `int`.\
   **Read** — [*Beej’s Guide to C* · §14.3][@beej-types-ii-way-more-types#more-integer-types-short-long-long-long]

   <details><summary>Review questions</summary>
   <details><summary>Why check that n is positive before calling malloc?</summary>A negative int turns into a huge size when it is converted.</details>
   <details><summary>How can you test x above the average without dividing?</summary>Compare x times n with the sum, using a type wide enough for both.</details>
   </details>

**Scope** — Accept 1 through 1000000 numbers and print `bad count` for any other count. Assume each number is between -1000 and 1000. The average can have a fraction, so whole number division can give the wrong answer.

## Workshop tests

Read a count and that many whole numbers from one line. Print how many are strictly above the average, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| One above | `4 1 2 3 10` | `1` |
| All equal | `3 5 5 5` | `0` |
| Average has a fraction | `2 1 2` | `1` |
| Negative fraction | `3 -1 -1 0` | `1` |
| Fraction cut toward zero | `3 -2 -1 -1` | `2` |
| Bad count | `-1` | `bad count` |

<!-- Generated source links · npm run knowledge:sync -->

[@valgrind-mc-manual]: https://valgrind.org/docs/manual/mc-manual.html
[@alloc#allocating-and-deallocating-malloc-and-free]: https://beej.us/guide/bgc/html/split/manual-memory-allocation.html#allocating-and-deallocating-malloc-and-free
[@man7-malloc-3]: https://man7.org/linux/man-pages/man3/malloc.3.html
[@beej-types-ii-way-more-types#more-integer-types-short-long-long-long]: https://beej.us/guide/bgc/html/split/types-ii-way-more-types.html#more-integer-types-short-long-long-long
