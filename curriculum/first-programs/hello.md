# Print a greeting in C

**Platform** — Any computer with a browser · C17

## Description

Write a program that prints `Hello, world!` and moves to a new line. A program is a list of instructions. C runs the ones inside `main` from top to bottom.

## Example

This program prints two lines. Type it into the editor and press **Run**.

```c
#include <stdio.h>

int main(void) {
    printf("One\n");
    printf("Two\n");
    return 0;
}
```

| Part | What it does |
| --- | --- |
| `#include <stdio.h>` | Tells the compiler about `printf` and other input and output tools |
| `int main(void)` | Marks where the program starts. The braces hold its instructions |
| `printf("One\n");` | Prints the text between the quotes. `\n` means start a new line |
| `return 0;` | Ends the program and reports success |

**Try first** — Remove one `\n` and predict where the word Two appears. Put it back, then delete a semicolon and read the first error. It names a line near the mistake. Now change the program so it prints only the greeting.

## Concepts to learn

1. **Statements run in order** <!-- use statements | control -->

   A statement is one complete instruction. Most end with a semicolon. The computer finishes one before it starts the next.\
   **Read** — [*Beej’s Guide to C* · §2.2][@hello#hello-world-1]

   <details><summary>Review questions</summary>
   <details><summary>Two printf calls have no \n between them. Where does the second text appear?</summary>On the same line, directly after the first.</details>
   <details><summary>Where does a C program begin running your code?</summary>At the start of main.</details>
   <p><strong>Common misconception</strong> “Each printf call starts a new line automatically.”</p>
   </details>

2. **Calling a function** <!-- use calling-a-function | functions -->

   A function is a named piece of work. `printf` is a function someone else wrote. You call it by writing its name, then the values it needs inside parentheses.\
   **Read** — [*Beej’s Guide to C* · §2.2][@hello#hello-world-1] · [printf(3)][@man7-printf-3]

   <details><summary>Review questions</summary>
   <details><summary>What do the parentheses after printf contain?</summary>The values passed to the function, such as the text to print.</details>
   <details><summary>Why does the program include stdio.h?</summary>It declares printf so the compiler can check the call.</details>
   </details>

3. **From source code to a running program** <!-- use source-to-program | build terminal -->

   You write source code. A compiler translates it into a program the computer can run. The Workshop does both when you press Run. In a terminal, `cc hello.c -o hello` compiles the file and `./hello` runs the result.\
   **Read** — [*Beej’s Guide to C* · §2.3][@hello#compilation-details]

   <details><summary>Review questions</summary>
   <details><summary>You edit hello.c and run ./hello without compiling. Which version runs?</summary>The old one. Compile again to include the edit.</details>
   <details><summary>Does a missing semicolon show up while compiling or while running?</summary>While compiling, so no new program is produced.</details>
   <p><strong>Common misconception</strong> “A program that compiles must be correct.”</p>
   </details>

**Scope** — One call to `printf` is enough. Match the capital letter, comma and exclamation mark exactly.

<!-- Generated source links · npm run knowledge:sync -->

[@hello#hello-world-1]: https://beej.us/guide/bgc/html/split/hello-world.html#hello-world-1
[@man7-printf-3]: https://man7.org/linux/man-pages/man3/printf.3.html
[@hello#compilation-details]: https://beej.us/guide/bgc/html/split/hello-world.html#compilation-details
