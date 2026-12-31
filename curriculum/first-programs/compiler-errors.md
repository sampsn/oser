# Fix five compiler errors

**Platform** — Any computer with a browser · C17

## Description

This program should read a width and a height, then print the area and the distance around the edge. It has five mistakes and does not compile. Use the compiler’s messages to find and fix them.

```c
#include <stdio.h>

int main(void) {
    int width
    int height;
    scanf("%d %d", &width, &height);

    int area = width * hieght;
    printf("area %d , area);
    print("edge %d\n", 2 * (width + height));
    return 0
}
```

## Expected behavior

For `3 4` the fixed program prints `area 12 edge 14`.

**Try first** — Copy the program into the editor and press **Run**. Read only the first message. Fix that one mistake and run again. One mistake can cause several messages, so the rest of the list may change or disappear.

A message has three useful parts. This one comes from a different program.

```text
main.c:7:15: error: use of undeclared identifier 'totl'
```

The problem was noticed in `main.c` on line 7, at character 15. The compiler does not know the name `totl`. Look for a spelling mistake, or a variable you never declared.

## Concepts to learn

1. **Reading a compiler message** <!-- use reading-messages | debug build -->

   The compiler reports where it got confused, which can be just after the real mistake. If the line it names looks fine, check the end of the line before it.\
   **Read** — [*Beej’s Guide to C* · §2.3][@hello#compilation-details]

   <details><summary>Review questions</summary>
   <details><summary>The first message names line 5, but line 5 looks correct. Where do you look next?</summary>At the end of the line before it, often for a missing semicolon.</details>
   <details><summary>You see twelve errors. Which one should you fix first?</summary>The first. Later ones may only be side effects.</details>
   <p><strong>Common misconception</strong> “Twelve error messages mean twelve mistakes.”</p>
   </details>

2. **Errors and warnings** <!-- use errors-and-warnings | build -->

   An error stops the compiler from producing a program. A warning lets it continue, but tells you something looks wrong. Read warnings too, because they often point at a real bug.\
   **Read** — [Clang · Command guide][@clang]

   <details><summary>Review questions</summary>
   <details><summary>A program compiles with one warning. Can you run it?</summary>Yes, but find out what the warning means before you trust the result.</details>
   <details><summary>What do -Wall and -Wextra do?</summary>They ask the compiler for more warnings.</details>
   </details>

**Scope** — Fix the five mistakes and change nothing else. You do not need to reorganize the program.

## Workshop tests

Read a width and a height from one line. Print the area and the edge length in the form shown, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Rectangle | `3 4` | `area 12 edge 14` |
| Square | `5 5` | `area 25 edge 20` |
| No height | `6 0` | `area 0 edge 12` |

<!-- Generated source links · npm run knowledge:sync -->

[@hello#compilation-details]: https://beej.us/guide/bgc/html/split/hello-world.html#compilation-details
[@clang]: https://clang.llvm.org/docs/CommandGuide/clang.html
