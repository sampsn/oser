# Measure and capitalize a word

**Platform** — Any computer with a browser · C17

## Description

Read one word. Print its length, a space and the word in capital letters. Write your own function to find the length instead of calling `strlen`.

## Example

Text in C is an array of characters with a zero at the end. The zero, written `'\0'`, marks where the text stops. This program prints a word one letter per line.

```c
#include <stdio.h>

int main(void) {
    char word[] = "cat";

    for (int i = 0; word[i] != '\0'; i++) {
        printf("%c\n", word[i]);
    }
    return 0;
}
```

The array has four slots: `c`, `a`, `t` and `'\0'`. Use `%c` to print one character and `%s` to print the whole word.

To read a word of up to 63 letters, use an array of 64 and no `&`.

```c
char word[64];
if (scanf("%63s", word) != 1) {
    return 1;
}
```

**Try first** — Draw the array for `hi` with one box per slot. Count the boxes and count the letters. The two answers differ by one.

## Concepts to learn

1. **Strings end with a zero** <!-- use strings-end | strings arrays -->

   Functions that work with strings start at the first character and stop at `'\0'`. A string needs one more slot than it has letters.\
   **Read** — [*Beej’s Guide to C* · §§7.3–7.6][@strings#string-variables-as-arrays]

   <details><summary>Review questions</summary>
   <details><summary>How many slots does the text "hello" need?</summary>Six. Five letters and the ending zero.</details>
   <details><summary>Why does %63s go with an array of 64?</summary>scanf stores up to 63 letters and then adds the ending zero.</details>
   <p><strong>Common misconception</strong> “The ending zero is the same as the character '0'.”</p>
   </details>

2. **Characters are small numbers** <!-- use characters-are-numbers | text bits -->

   Each letter is stored as a number. In ASCII, `'a'` is 97 and `'A'` is 65. `toupper` from `ctype.h` converts a letter and leaves other characters alone. Pass it `(unsigned char)word[i]`, which keeps the value in the range it accepts.\
   **Read** — [*Beej’s Guide to C* · §14.2][@beej-types-ii-way-more-types#character-types]

   <details><summary>Review questions</summary>
   <details><summary>What is the difference between 'a' and "a"?</summary>'a' is one character. "a" is a string of two slots, the letter and the ending zero.</details>
   <details><summary>What does toupper return for the character 7?</summary>The same character. It only changes lowercase letters.</details>
   </details>

**Scope** — Assume one word of at most 63 plain English characters. Digits and punctuation count toward the length and stay as they are.

## Workshop tests

Read one word. Print its length, one space, the word in capitals and a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Lowercase | `banana` | `6 BANANA` |
| Mixed case | `McDuck` | `6 MCDUCK` |
| One letter | `x` | `1 X` |
| Digits | `area51` | `6 AREA51` |

<!-- Generated source links · npm run knowledge:sync -->

[@strings#string-variables-as-arrays]: https://beej.us/guide/bgc/html/split/strings.html#string-variables-as-arrays
[@beej-types-ii-way-more-types#character-types]: https://beej.us/guide/bgc/html/split/types-ii-way-more-types.html#character-types
