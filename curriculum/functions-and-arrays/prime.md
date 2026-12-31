# Write a function that tests for prime numbers

**Platform** — Any computer with a browser · C17

## Description

Write a function `is_prime` that takes an `int` and returns 1 for a prime number and 0 for anything else. Call it from `main` and print `prime` or `not prime`. A prime is a whole number above 1 that divides evenly only by 1 and itself.

## Example

This program defines a function called `square` and uses its result.

```c
#include <stdio.h>

int square(int n) {
    return n * n;
}

int main(void) {
    int result = square(5);
    printf("%d\n", result);
    return 0;
}
```

The first `int` is the type of the answer. `n` is a parameter, a variable that receives the value from the call. `return` hands the answer back and leaves the function at once.

**Try first** — List the numbers you would divide 9 by to show that it is not prime. As soon as one divides evenly, you have your answer. Then decide what your function should say about 1, 0 and -7.

## Concepts to learn

1. **Defining a function** <!-- use defining-a-function | functions -->

   Give each function one job and a name that says what it does. `main` can then read like a summary. Define a function above the code that calls it, or put a prototype there.\
   **Read** — [*Beej’s Guide to C* · Chapter 4][@beej-functions]

   <details><summary>Review questions</summary>
   <details><summary>What happens to the lines after a return that runs?</summary>They are skipped. The function has ended.</details>
   <details><summary>What is a prototype?</summary>A function’s first line followed by a semicolon. It tells the compiler how to call a function defined later.</details>
   <p><strong>Common misconception</strong> “Returning a value also prints it.”</p>
   </details>

2. **Arguments are copied** <!-- use arguments-are-copied | functions -->

   A call copies each value into the function’s parameter. Changing the parameter does not change the variable the caller used.\
   **Read** — [*Beej’s Guide to C* · §4.1][@beej-functions#passvalue]

   <details><summary>Review questions</summary>
   <details><summary>A function sets its parameter n to 0. The caller passed x. What is x afterward?</summary>Unchanged. Only the copy was set to 0.</details>
   <details><summary>How can a function give a new value back to its caller?</summary>Return it, then store the result in the caller.</details>
   </details>

**Scope** — Assume a number from -1000 through 100000. Trying every smaller divisor is fast enough. Print only from `main`.

## Workshop tests

Read one whole number. Print prime or not prime, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Smallest prime | `2` | `prime` |
| Odd prime | `17` | `prime` |
| Odd but not prime | `9` | `not prime` |
| One | `1` | `not prime` |
| Negative | `-7` | `not prime` |
| Large prime | `99991` | `prime` |

<!-- Generated source links · npm run knowledge:sync -->

[@beej-functions]: https://beej.us/guide/bgc/html/split/functions.html
[@beej-functions#passvalue]: https://beej.us/guide/bgc/html/split/functions.html#passvalue
