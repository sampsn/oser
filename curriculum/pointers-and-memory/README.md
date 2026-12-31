# Pointers, structs and memory in C

**Path** — Basics\
**Builds on** — [Functions, arrays and strings](../functions-and-arrays/README.md)

See the bits behind a number, then find out what `&` has been doing all along. Use addresses to let a function change its caller’s variables, group related values in a struct and ask for memory while the program runs. The final project keeps a grade book that grows as you add to it.

**Before you start** — Write a function that takes an array and its length and returns the sum. If the loop is unclear, repeat [the reversed list](../functions-and-arrays/reverse.md).

**Read alongside** — Chapters 5, 8 and 12 of [*Beej’s Guide to C*][@beej]. Pointers take most people a few tries. Draw boxes for variables and arrows for pointers whenever the code stops making sense.

**First pass** — Predict what each program prints before you run it. In the Workshop debugger, compare the address a pointer holds with the variable it points to. Pass every case in the Workshop’s **Tests** tab before you move on.

1. [Print a byte in binary and hexadecimal](bits.md)
1. [Swap two numbers through pointers](order.md)
1. [Search an array through a pointer](position.md)
1. [Group a name and a score in a struct](top-score.md)
1. [Request memory with `malloc`](above-average.md)
1. [Split a program into several files](files.md)

**[Final project · Keep a grade book that grows](gradebook.md)**

**Read and investigate** — Look at `char **argv` in [the first Foundation exercise](../01-unix-tools/01a.md). Describe it in your own words using the ideas from this project.

<!-- Generated source links · npm run knowledge:sync -->

[@beej]: https://beej.us/guide/bgc/html/split/
