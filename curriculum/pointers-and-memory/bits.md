# Print a byte in binary and hexadecimal

**Platform** — Any computer with a browser · C17

## Description

Read a number from 0 through 255. Print it as eight binary digits, a space and two hexadecimal digits. The number itself never changes. You are printing the same value in two other ways.

## Example

Computers store numbers as bits, and each bit is 0 or 1. From the right, the bits are worth 1, 2, 4, 8 and so on, doubling each time. So `101` in binary is 4 + 1, which is 5. This program checks which of the lowest three bits are set in 5.

```c
#include <stdio.h>

int main(void) {
    unsigned int n = 5;

    for (int bit = 0; bit < 3; bit++) {
        printf("bit %d is %u\n", bit, (n >> bit) & 1u);
    }
    return 0;
}
```

- `n >> bit` slides every bit to the right by `bit` places.
- `& 1u` keeps only the lowest bit. The `u` marks an unsigned number, one that is never negative.
- `%u` prints an unsigned number.

Hexadecimal uses sixteen digits, `0` to `9` and then `a` to `f`. One of its digits stands for exactly four bits, so two of them describe a byte.

| Decimal | Binary | Hexadecimal |
| --- | --- | --- |
| 9 | `1001` | `9` |
| 10 | `1010` | `a` |
| 15 | `1111` | `f` |
| 16 | `0001 0000` | `10` |

**Try first** — Write 5 and 200 in binary by hand. Split each into two groups of four bits and look up the hexadecimal digits. The example starts at the lowest bit. You need to print the highest one first.

## Concepts to learn

1. **Bits, shifts and masks** <!-- use bits-shifts-masks | bits -->

   A mask is a number whose bits choose what to keep. `&` gives a 1 only where both numbers have a 1. This is not `&&`, which works on whole true or false values.\
   **Read** — [*Beej’s Guide to C* · Chapter 24][@bits]

   <details><summary>Review questions</summary>
   <details><summary>What is 6 &amp; 3?</summary>Two. 110 and 011 share only the middle bit.</details>
   <details><summary>What does n &gt;&gt; 1 do to a positive number?</summary>It halves it and drops any remainder.</details>
   <p><strong>Common misconception</strong> “The &amp; and &amp;&amp; operators do the same job.”</p>
   </details>

2. **One value, several spellings** <!-- use hexadecimal | bits integers -->

   Decimal, binary and hexadecimal are ways to write a number. Start a hexadecimal number with `0x` in your code. In `printf`, `%x` prints hexadecimal, and `%02x` adds a leading zero when there is only one digit.\
   **Read** — [*Beej’s Guide to C* · §14.5.1][@beej-types-ii-way-more-types#hexadecimal-and-octal]

   <details><summary>Review questions</summary>
   <details><summary>Is 0x10 the same number as 10?</summary>No. 0x10 is sixteen.</details>
   <details><summary>Why do programmers write addresses and bytes in hexadecimal?</summary>Each digit matches four bits, so it is short and easy to turn into bits.</details>
   </details>

**Scope** — Assume a valid number. Use an `unsigned int` and read it with `%u`. Work out the binary digits yourself. You may use `printf` for the hexadecimal ones.

## Workshop tests

Read one number from 0 through 255. Print eight binary digits, one space, two lowercase hexadecimal digits and a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Zero | `0` | `00000000 00` |
| Lowest bit | `1` | `00000001 01` |
| Letter digit | `10` | `00001010 0a` |
| Highest bit | `128` | `10000000 80` |
| Both groups | `200` | `11001000 c8` |
| All bits | `255` | `11111111 ff` |

<!-- Generated source links · npm run knowledge:sync -->

[@bits]: https://beej.us/guide/bgc/html/split/bitwise-operations.html
[@beej-types-ii-way-more-types#hexadecimal-and-octal]: https://beej.us/guide/bgc/html/split/types-ii-way-more-types.html#hexadecimal-and-octal
