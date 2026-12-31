# Keep a linked list in order

**Platform** — Any computer with a browser · C17

## Description

Build a linked list that is sorted at all times. Read commands and change the list as they arrive.

| Command | What it does |
| --- | --- |
| `add N` | Insert the number in its place, so the list stays in increasing order |
| `del N` | Remove the first node that holds the number. Do nothing if there is none |
| `show` | Print the list on one line, or `empty` |
| `end` | Free every node and exit |

## Expected behavior

For `add 5 add 2 add 9 del 5 show end`, print `2 9`.

**Try first** — Draw the list `2 5 9`. Insert 1, then 7, then 12, and mark which pointers change each time. Remove 2, then 9. The first node is the awkward one, because `head` itself has to change. Write `add` and `show` first and pass the tests that use only those.

## Concepts to learn

1. **Changing links safely** <!-- use changing-links | list pointers -->

   To insert or remove a node you need the one before it. Either keep a second pointer that follows one step behind, or keep a `struct node **` that points to the link you may need to change. The second way treats the first node like any other.\
   **Read** — [*Open Data Structures* · Chapter 3][@list] · Section 3.1

   <details><summary>Review questions</summary>
   <details><summary>You insert a node between 2 and 5. Which link should you set first?</summary>The new node’s next. Then make 2 point to the new node, so the rest is never lost.</details>
   <details><summary>Removing which node changes head?</summary>The first one.</details>
   <p><strong>Common misconception</strong> “Freeing a node also removes it from the list.”</p>
   </details>

2. **Choosing an array or a list** <!-- use array-or-list | cost arrays -->

   Inserting into a sorted array means moving everything after it. A list only changes two links, but it must walk to the right place first. Neither is best for every job.\
   **Read** — [Open Data Structures · Introduction][@cost] · Compare the operations of a list

   <details><summary>Review questions</summary>
   <details><summary>You already have a pointer to the node before the gap. How much work is an insertion?</summary>A fixed amount, however long the list is.</details>
   <details><summary>Would you use a linked list to look up the middle value often?</summary>No. An array reaches it at once.</details>
   </details>

3. **Testing the edges** <!-- use list-edges | testing sanitize -->

   Lists break at the edges. Test an empty list, the first node, the last node and a list with only one node. Add your own cases in the Workshop’s **Tests** tab with **+ Case**.\
   **Read** — [MIT 6.031 · Testing][@mit-testing] · Choosing test cases by partitioning

   <details><summary>Review questions</summary>
   <details><summary>Which test shows that removing the only node leaves a usable list?</summary>Remove it, add another number, then show the list.</details>
   <details><summary>Output is correct but the Workshop reports a leak. Where do you look?</summary>At the code that removes a node and the code that runs at the end.</details>
   </details>

**Scope** — Assume valid commands and whole numbers. Keep repeated numbers. If input stops without `end`, free the list and exit normally.

**Next** — You have the C you need for [Foundation](../01-unix-tools/README.md). Set up [a compiler on your own computer](../toolchain.md), then write [your first Unix command](../01-unix-tools/01a.md). When you reach [the LRU cache](../03-cache/README.md), you will meet linked lists again and put them to work.

## Workshop tests

Read commands from one line until end. Each case here shows the list once.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Insert in order | `add 5 add 2 add 9 show end` | `2 5 9` |
| Remove the middle | `add 5 add 2 add 9 del 5 show end` | `2 9` |
| Remove the first | `add 1 add 2 add 3 del 1 show end` | `2 3` |
| Remove the last | `add 1 add 2 add 3 del 3 show end` | `1 2` |
| Repeated values | `add 4 add 4 add 4 del 4 show end` | `4 4` |
| Missing value | `add 1 del 7 show end` | `1` |
| Empty then reused | `add 1 del 1 add 6 show end` | `6` |
| Nothing left | `add 1 del 1 show end` | `empty` |

<!-- Generated source links · npm run knowledge:sync -->

[@list]: https://opendatastructures.org/ods-cpp/3_Linked_Lists.html
[@cost]: https://opendatastructures.org/ods-cpp/1_Introduction.html
[@mit-testing]: https://web.mit.edu/6.031/www/sp22/classes/03-testing/
