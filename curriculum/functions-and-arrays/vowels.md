# Count vowels one character at a time

**Platform** — Any computer with a browser · C17

## Description

Read all the text you are given and print how many vowels it contains. Count `a`, `e`, `i`, `o` and `u`, both small and capital. Read one character at a time, so the text can be any length and you never need to store it.

## Example

This program counts the full stops in its input.

```c
#include <stdio.h>

int main(void) {
    int ch;
    int stops = 0;

    while ((ch = getchar()) != EOF) {
        if (ch == '.') {
            stops++;
        }
    }
    printf("%d\n", stops);
    return 0;
}
```

`getchar` reads the next character and returns it as an `int`. When there is nothing left, it returns `EOF`, short for end of file. The condition does two things. It stores the character in `ch`, then checks whether that was the end.

**Try first** — Run the example, send a few sentences, then choose **EOF** to end the input. On Linux or a Mac, press Ctrl+D on an empty line instead. Now remove the inner parentheses around `ch = getchar()` and read the warning. Without them, C compares first and stores the answer to the comparison.

## Concepts to learn

1. **Reading until the end** <!-- use until-eof | stdio streams -->

   Every character has a value from 0 through 255 on ordinary computers. `EOF` is a negative number, so it can never be mistaken for one of them. A `char` cannot reliably hold all of those values and `EOF` too, so store the result in an `int`.\
   **Read** — [getchar(3)][@man7-getchar-3] · [*Beej’s Guide to C* · §9.3][@io#end-of-file-eof]

   <details><summary>Review questions</summary>
   <details><summary>Why is ch an int rather than a char?</summary>It must hold every character and also EOF, which is not a character.</details>
   <details><summary>Does pressing Enter send EOF?</summary>No. It sends a newline, which is an ordinary character.</details>
   <p><strong>Common misconception</strong> “EOF is a special character stored at the end of every file.”</p>
   </details>

2. **One pass, little memory** <!-- use one-pass | state control -->

   Keep only what you need to answer the question. Here that is one counter, whether the text has ten characters or ten million.\
   **Read** — [*Beej’s Guide to C* · §3.3.2][@beej-variables#whilestat]

   <details><summary>Review questions</summary>
   <details><summary>What does this program need to remember between characters?</summary>Only the count so far.</details>
   <details><summary>Could you print the text backward this way without storing it?</summary>No. The last character has to come out first, so you must keep the others.</details>
   </details>

**Scope** — Plain English letters only. Do not use an array for the text. Input with no characters at all has zero vowels.

## Workshop tests

Read characters until the input ends. Print the number of vowels, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| One word | `banana` | `3` |
| Capitals | `AEIOU aeiou` | `10` |
| Several words | `Reading one character at a time` | `12` |
| No vowels | `rhythm` | `0` |
| Digits | `2048` | `0` |

<!-- Generated source links · npm run knowledge:sync -->

[@man7-getchar-3]: https://man7.org/linux/man-pages/man3/getchar.3.html
[@io#end-of-file-eof]: https://beej.us/guide/bgc/html/split/file-inputoutput.html#end-of-file-eof
[@beej-variables#whilestat]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#whilestat
