# Recognize a palindrome

**Platform** — Any computer with a browser · C17

## Description

Read a line of text and print `palindrome` if its letters read the same in both directions. Otherwise print `not a palindrome`. Ignore spaces, punctuation and the difference between capital and small letters.

Split the work into functions. One could copy only the letters into a second array. Another could compare the two ends of that array.

## Expected behavior

`Never odd or even` is a palindrome. `Almost there` is not. A single letter is a palindrome.

**Try first** — `scanf` with `%s` stops at a space, so read the whole line with `fgets`.

```c
char line[128];
if (fgets(line, sizeof line, stdin) == NULL) {
    return 1;
}
```

`fgets` never writes past the size you give it. It keeps the newline at the end, which your letter filter will drop. Test the comparison on `abba`, `aba` and `ab` before you add the filter.

## Concepts to learn

1. **Building a program from small functions** <!-- use small-functions | functions arrays -->

   Write one function, test it, then write the next. A function that receives an array can change the caller’s array, so say in its name or a comment whether it does.\
   **Read** — [*Beej’s Guide to C* · §§6.6.2–6.6.3][@arrays#passing1darrays]

   <details><summary>Review questions</summary>
   <details><summary>A function fills an array it was passed. Does the caller see the new values?</summary>Yes. The function works on the caller’s array, not a copy of its contents.</details>
   <details><summary>Why test the comparison before adding the letter filter?</summary>If something fails, there is only one place it can be.</details>
   </details>

2. **Reading a line of text** <!-- use reading-a-line | strings streams -->

   `fgets` stores up to one less than the size and always adds the ending zero. `isalpha` from `ctype.h` tells you whether a character is a letter. Your copied text needs its own ending zero, unless you track its length separately.\
   **Read** — [fgets(3)][@man7-fgets-3] · [*Beej’s Guide to C* · §9.3.1][@io#reading-a-line-at-a-time]

   <details><summary>Review questions</summary>
   <details><summary>fgets gets a 128-slot array. How many characters can it read at once?</summary>127, leaving a slot for the ending zero.</details>
   <details><summary>You copy letters one at a time into a new array. What must you add before printing it with %s?</summary>An ending zero after the last letter.</details>
   <p><strong>Common misconception</strong> “Copying the letters of a string copies its ending zero too.”</p>
   </details>

**Scope** — Assume a line of at most 120 plain English characters. If it has no letters at all, print `not a palindrome`.

**Next** — See where values live in memory in [Pointers, structs and memory](../pointers-and-memory/README.md).

## Workshop tests

Read one line. Print palindrome or not a palindrome, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Even length | `abba` | `palindrome` |
| Phrase | `Never odd or even` | `palindrome` |
| Punctuation | `Madam, I'm Adam.` | `palindrome` |
| Different ends | `Almost there` | `not a palindrome` |
| Differs in the middle | `abcdba` | `not a palindrome` |
| One letter | `Z` | `palindrome` |
| No letters | `12321` | `not a palindrome` |

<!-- Generated source links · npm run knowledge:sync -->

[@arrays#passing1darrays]: https://beej.us/guide/bgc/html/split/arrays.html#passing1darrays
[@man7-fgets-3]: https://man7.org/linux/man-pages/man3/fgets.3.html
[@io#reading-a-line-at-a-time]: https://beej.us/guide/bgc/html/split/file-inputoutput.html#reading-a-line-at-a-time
