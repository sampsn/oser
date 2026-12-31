# Build and free a linked list

**Platform** — Any computer with a browser · C17

## Description

Read whole numbers until there are none left. Add each one to the front of a linked list, then walk the list and print it. The numbers come out in reverse order. Free every node before the program ends.

## Example

An array keeps its values side by side. A linked list keeps each value in its own block of memory, called a node, along with a pointer to the next one. The last node points to `NULL`.

```text
head -> [3 | next] -> [8 | next] -> [5 | NULL]
```

This program links three nodes by hand and walks along them.

```c
#include <stdio.h>

struct node {
    int value;
    struct node *next;
};

int main(void) {
    struct node c = {5, NULL};
    struct node b = {8, &c};
    struct node a = {3, &b};

    for (struct node *p = &a; p != NULL; p = p->next) {
        printf("%d\n", p->value);
    }
    return 0;
}
```

It prints 3, 8 and 5. In your program, create each node with `malloc`, because you do not know how many you will need.

**Try first** — Draw a list that holds 8 and 5. Add 3 to the front by drawing a new box and two arrows. The new node must point to the old first node before `head` moves. Then work out which line of the loop above would break if you freed `p` first.

## Concepts to learn

1. **Nodes and links** <!-- use nodes-and-links | list pointers -->

   Adding to the front changes two pointers, however long the list is. There is no index. To reach the tenth value you must follow the links from the start.\
   **Read** — [*Open Data Structures* · Chapter 3][@list] · Section 3.1

   <details><summary>Review questions</summary>
   <details><summary>What does head hold when the list is empty?</summary>NULL.</details>
   <details><summary>Which is faster for reading the hundredth value, an array or a linked list?</summary>An array. It goes straight there, while the list follows 99 links.</details>
   <p><strong>Common misconception</strong> “Nodes of a list sit next to each other in memory.”</p>
   </details>

2. **Freeing a list** <!-- use freeing-a-list | lifetime allocation -->

   Free each node once. Copy its `next` pointer before you free it, because you must not read a node afterward.\
   **Read** — [*Beej’s Guide to C* · §12.1][@alloc#allocating-and-deallocating-malloc-and-free]

   <details><summary>Review questions</summary>
   <details><summary>You call free(head) and nothing else on a list of five nodes. What happens to the other four?</summary>They leak. Nothing points to them any more.</details>
   <details><summary>Why is free(p); p = p-&gt;next; a mistake?</summary>It reads from the node after giving it back.</details>
   </details>

**Scope** — Links go in one direction. If there are no numbers, print `empty`. If `malloc` fails, free what you have and return 1. The Tests tab checks only what you print, so also press **Run** and look for a memory leak report under the output.

## Workshop tests

Read whole numbers until one cannot be read. Print the list from the front, separated by one space, then a newline. Print empty if there are none.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Three numbers | `5 8 3` | `3 8 5` |
| One number | `42` | `42` |
| Repeated values | `1 1 2` | `2 1 1` |
| No numbers | `none` | `empty` |

<!-- Generated source links · npm run knowledge:sync -->

[@list]: https://opendatastructures.org/ods-cpp/3_Linked_Lists.html
[@alloc#allocating-and-deallocating-malloc-and-free]: https://beej.us/guide/bgc/html/split/manual-memory-allocation.html#allocating-and-deallocating-malloc-and-free
