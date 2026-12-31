# Summarize a list of numbers

**Platform** — Any computer with a browser · C17

## Description

Read whole numbers until there are no more to read. Print how many there were, the smallest, the largest and the sum. If the first thing you read is not a number, print `no numbers`.

Combine the previous exercises. You need variables to remember the results so far, a loop to read each number and branches to update the smallest and largest.

## Expected behavior

For `4 -2 9`, print `count 3 min -2 max 9 sum 11`. A list with a single number has the same smallest and largest value.

**Try first** — `scanf` returns 1 each time it reads a number. That makes it a good loop condition.

```c
int n;
int count = 0;
while (scanf("%d", &n) == 1) {
    count++;
}
```

In the Workshop, send your numbers and then choose **EOF** to say there is no more input. Run `-5 -2 -9` early. If the largest comes out as zero, look at the value your variable started with.

## Concepts to learn

1. **Running results** <!-- use running-results | state control -->

   After each number, your variables should describe everything read so far. The first number needs care because there is nothing earlier to compare it with.\
   **Read** — [*Beej’s Guide to C* · §3.3][@beej-variables#flow-control]

   <details><summary>Review questions</summary>
   <details><summary>Why is zero a poor starting value for the largest number?</summary>If every number is negative, zero wins without ever being in the input.</details>
   <details><summary>What is a safe starting value for both the smallest and the largest?</summary>The first number that was read.</details>
   <p><strong>Common misconception</strong> “If a program works on three positive numbers, it works on any list.”</p>
   </details>

2. **Reading until the input ends** <!-- use until-the-end | streams -->

   Input can end, or it can contain something you did not expect. Checking the value `scanf` returns covers both, so check it before using the number.\
   **Read** — [scanf(3)][@man7-scanf-3] · Return value

   <details><summary>Review questions</summary>
   <details><summary>A program ignores what scanf returns and the input holds a word. What can go wrong?</summary>It keeps using an old value, and a loop may never end.</details>
   <details><summary>What does scanf return when input ends before any number?</summary>EOF, a negative value.</details>
   </details>

**Scope** — Assume the sum fits in an `int`. Stop at the first thing that is not a number. You do not need to store the list.

**Next** — Split programs into your own functions in [Functions, arrays and strings](../functions-and-arrays/README.md).

## Workshop tests

Read whole numbers until one cannot be read. Print one summary line, or no numbers if there were none.

| Case | Standard input | Expected output |
| --- | --- | --- |
| Mixed signs | `4 -2 9` | `count 3 min -2 max 9 sum 11` |
| One number | `7` | `count 1 min 7 max 7 sum 7` |
| All negative | `-5 -2 -9` | `count 3 min -9 max -2 sum -16` |
| Repeated values | `3 3 3` | `count 3 min 3 max 3 sum 9` |
| Not a number | `none` | `no numbers` |

<!-- Generated source links · npm run knowledge:sync -->

[@beej-variables#flow-control]: https://beej.us/guide/bgc/html/split/variables-and-statements.html#flow-control
[@man7-scanf-3]: https://man7.org/linux/man-pages/man3/scanf.3.html
