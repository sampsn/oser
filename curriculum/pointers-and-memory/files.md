# Split a program into several files

**Platform** — The Workshop for step 1 · Your own computer for step 2 · C17

## Description

Read a count and that many numbers, then print the lowest and the highest. Put the search in its own function so that other programs could use it.

**Step 1, in the Workshop.** Write everything in `main.c` and pass the tests. Put the struct and a prototype at the top, `main` next and the function last.

**Step 2, on your own computer.** Move the code into three files and build them together. The Workshop compiles only `main.c`, so this step needs a real compiler. Follow [the toolchain guide](../toolchain.md) if you do not have one yet.

## Example

This small program is already split. The header says what exists, one source file says how it works and the other uses it.

`area.h`

```c
#ifndef AREA_H
#define AREA_H

int area(int width, int height);

#endif
```

`area.c`

```c
#include "area.h"

int area(int width, int height) {
    return width * height;
}
```

`main.c`

```c
#include <stdio.h>
#include "area.h"

int main(void) {
    printf("%d\n", area(3, 4));
    return 0;
}
```

Build it with `cc -Wall -Wextra main.c area.c -o area`. A `Makefile` saves you from typing that every time. Start the indented line with a tab, not spaces.

```makefile
area: main.c area.c area.h
	cc -Wall -Wextra main.c area.c -o area
```

Now `make` rebuilds the program only when one of those three files has changed.

**Try first** — Build the example without `area.c` and read the error. Then put it back and run `make` twice. The second run has nothing to do.

## Concepts to learn

1. **Headers and source files** <!-- use headers-and-sources | linkage build -->

   A header holds what other files need to know, such as structs and prototypes. The matching `.c` file holds the function bodies. Compile the `.c` files. Include the headers.\
   **Read** — [*Beej’s Guide to C* · §17.1][@headers#includes-func-protos]

   <details><summary>Review questions</summary>
   <details><summary>You call area but leave area.c out of the build. Which stage reports the problem?</summary>The linker. The compiler was satisfied by the prototype.</details>
   <details><summary>Why does area.c include its own header?</summary>So the compiler can check that the function matches its prototype.</details>
   <p><strong>Common misconception</strong> “Including area.h also brings in the code from area.c.”</p>
   </details>

2. **Include guards** <!-- use include-guards | macros -->

   `#include` pastes one file into another before compiling. If a header is pasted twice, its structs are defined twice, which is an error. The `#ifndef` lines skip the second copy.\
   **Read** — [*Beej’s Guide to C* · §17.2][@headers#dealing-with-repeated-includes]

   <details><summary>Review questions</summary>
   <details><summary>What is the difference between #include &lt;stdio.h&gt; and #include "area.h"?</summary>Angle brackets look in the system’s folders. Quotes look beside your own file first.</details>
   <details><summary>What happens the second time a guarded header is included in one file?</summary>Its name is already defined, so everything inside is skipped.</details>
   </details>

3. **Building with Make** <!-- use building-with-make | build -->

   A rule names a target, the files it depends on and the command that builds it. Make compares their dates and runs the command only when something is newer.\
   **Read** — [GNU Make manual][@gnu-html-node] · An Introduction to Makefiles

   <details><summary>Review questions</summary>
   <details><summary>You edit area.h, but the rule does not list it. What does make do?</summary>Nothing. It does not know the program depends on that file.</details>
   <details><summary>Which character must start the command line in a rule?</summary>A tab.</details>
   </details>

**Scope** — Accept 1 through 100 numbers and print `bad count` for any other count. Return the lowest and highest together in a struct called `range`. The finished split has `range.h`, `range.c` and `main.c`. It should behave exactly like the single file.

## Workshop tests

These check step 1. Read a count and that many whole numbers from one line. Print the lowest and highest in the form shown, then a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Mixed order | `3 4 9 2` | `low 2 high 9` |
| One number | `1 7` | `low 7 high 7` |
| All negative | `3 -5 -2 -9` | `low -9 high -2` |
| Bad count | `0` | `bad count` |

<!-- Generated source links · npm run knowledge:sync -->

[@headers#includes-func-protos]: https://beej.us/guide/bgc/html/split/multifile-projects.html#includes-func-protos
[@headers#dealing-with-repeated-includes]: https://beej.us/guide/bgc/html/split/multifile-projects.html#dealing-with-repeated-includes
[@gnu-html-node]: https://www.gnu.org/software/make/manual/html_node/
