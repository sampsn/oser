# Group a name and a score in a struct

**Platform** — Any computer with a browser · C17

## Description

Read a count, then that many pairs of a name and a score. Print the name and score of the person with the highest score. If two people tie, print the one who came first. Keep each pair together in a struct.

## Example

A struct is a type you define by grouping other values. Each value inside is a field with its own name.

```c
#include <stdio.h>

struct pet {
    char name[32];
    int age;
};

void birthday(struct pet *p) {
    p->age++;
}

int main(void) {
    struct pet pets[2] = {{"Rex", 3}, {"Tibbs", 9}};

    birthday(&pets[0]);
    printf("%s is %d\n", pets[0].name, pets[0].age);
    return 0;
}
```

It prints `Rex is 4`. Use a dot to reach a field of a struct. Use an arrow when you have a pointer to one. `p->age` is short for `(*p).age`.

**Try first** — Write the `scanf` call that reads one name and one score into `pets[i]`. One of them needs `&` and the other does not. Explain why, using what you know about arrays.

## Concepts to learn

1. **Structs and fields** <!-- use structs | layout -->

   One array of structs is safer than two separate arrays, because a name can never lose its score. The fields sit next to each other in memory, sometimes with unused bytes between them.\
   **Read** — [*Beej’s Guide to C* · §§8.1–8.2][@beej-structs#declaring-a-struct]

   <details><summary>Review questions</summary>
   <details><summary>What does b = a do when both are the same kind of struct?</summary>It copies every field, including arrays inside the struct.</details>
   <details><summary>Can you compare two structs with ==?</summary>No. Compare the fields that matter one by one.</details>
   <p><strong>Common misconception</strong> “A struct is always exactly as big as its fields added together.”</p>
   </details>

2. **Pointers to structs** <!-- use pointers-to-structs | pointers -->

   Pass a pointer when a function should change a struct or when copying it would be wasteful. Add `const` if it should only read.\
   **Read** — [*Beej’s Guide to C* · §§8.3–8.4][@beej-structs#passing-structs-to-functions]

   <details><summary>Review questions</summary>
   <details><summary>p is a struct pet *. How do you read its age?</summary>p-&gt;age.</details>
   <details><summary>A function receives a struct pet, not a pointer, and changes its age. Does the caller see it?</summary>No. The function changed a copy.</details>
   </details>

**Scope** — Accept 1 through 50 people and print `bad count` for any other count. Assume names of at most 31 letters with no spaces.

## Workshop tests

Read a count and that many name and score pairs from one line. Print the top name, one space, the score and a newline.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Last is highest | `3 ada 90 ben 72 cal 95` | `cal 95` |
| Tie | `2 ada 80 ben 80` | `ada 80` |
| One person | `1 ada 0` | `ada 0` |
| Negative scores | `2 ada -5 ben -3` | `ben -3` |
| Bad count | `0` | `bad count` |

<!-- Generated source links · npm run knowledge:sync -->

[@beej-structs#declaring-a-struct]: https://beej.us/guide/bgc/html/split/structs.html#declaring-a-struct
[@beej-structs#passing-structs-to-functions]: https://beej.us/guide/bgc/html/split/structs.html#passing-structs-to-functions
