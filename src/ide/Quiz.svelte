<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { Studio } from "./studio.svelte";
  import { dailyPlan, localDay, type Card, type Rating } from "./review";
  import Question from "./Question.svelte";
  import Icon from "./Icon.svelte";
  let {studio: s}: {studio: Studio} = $props();
  const daily = $derived(s.view === "review");
  const study = $derived(s.practice);
  const deck = $derived(study.deck(s.route));
  const reviewed = $derived(deck.filter(c => study.recall(c)?.rating).length);
  const pool = $derived(study.pool(s.done));
  let day = $state(localDay());
  const plan = $derived(dailyPlan(pool.cards, study.recall, day, study.goal));
  // Keep the explanation on screen after rating, even when the queue changes.
  let held = $state.raw<Card>();
  let retry = $state.raw<Card>();
  const card = $derived(daily ? retry ?? held ?? plan.queue[0] : deck[s.quizIndex]);
  let attempt = $state(0);
  let panel: HTMLDivElement;
  onMount(() => {
    if (!daily) return;
    const timer = setInterval(() => day = localDay(), 30000);
    return () => clearInterval(timer);
  });
  function rate(rating: Rating) {
    if (daily && !retry) held = card;
    if (!daily) s.markWorking();
    study.rate(card, rating, daily && !retry);
  }
  function move(index: number, practice?: Card) {
    held = undefined;
    retry = practice;
    attempt++;
    if (!daily) {
      s.quizIndex = index;
      history.replaceState(history.state, "", "#q" + (index + 1));
    }
    void tick().then(() => {
      panel.focus({preventScroll:true});
      panel.parentElement!.scrollTop = 0;
    });
  }
  // Step between questions with ←/→ unless the reader is typing.
  function keys(e: KeyboardEvent) {
    if (daily || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.target as HTMLElement;
    if (target !== document.body && !panel.contains(target)) return;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const index = s.quizIndex + step;
    if (!step || index < 0 || index >= deck.length) return;
    e.preventDefault();
    move(index);
  }
  // Jump to a typed question number, clamped to the deck.
  function jump(input: HTMLInputElement) {
    const n = Number.parseInt(input.value, 10);
    const index = Number.isNaN(n) ? s.quizIndex : Math.min(deck.length, Math.max(1, n)) - 1;
    input.value = String(index + 1);
    if (index !== s.quizIndex) move(index);
  }
  function advance() {
    if (daily) move(0);
    else if (s.quizIndex < deck.length - 1) move(s.quizIndex + 1);
    else s.open("review");
  }
</script>

{#snippet list(title: string, cards: Card[], empty: string)}
  <section class="queue">
    <h2>{title} <span>{cards.length}</span></h2>
    {#if !cards.length}<p>{empty}</p>{/if}
    {#each cards as item}
      {@const h = study.recall(item)}
      <button onclick={() => move(0,item)}>
        <small>{item.topic}{h?.misses ? " · " + h.misses + (h.misses === 1 ? " miss" : " misses") : ""}</small>
        {item.prompt}
      </button>
    {/each}
  </section>
{/snippet}

<svelte:window onkeydown={keys} />

<div class="quiz" tabindex="-1" bind:this={panel}>
  {#if daily}
    <h1>Daily review</h1>
    <div class="summary">
      <label>Daily goal
        <select value={study.goal} onchange={e => study.setGoal(Number(e.currentTarget.value))}>
          {#each [1,2,3,4,5] as n}<option value={n}>{n}</option>{/each}
        </select>
      </label>
      <span>{plan.today} of {study.goal} today · {plan.due} due</span>
    </div>
    {#if retry}
      <button class="link" onclick={() => move(0)}>← Back to daily review</button>
    {:else if pool.starter}
      <p>Try a question from the first exercise. Your quizzes and completed exercises shape the next review.</p>
    {/if}
    {#if card}
      {@const route = study.routes.get(card.exercise)!}
      <a class="source" href={"/split"+route} data-dest={route}>{s.catalog.pages[route].title} ↗</a>
    {:else}
      <h2>{plan.today >= study.goal ? "Daily goal reached" : "You’re caught up"}</h2>
      <p>Come back tomorrow or practice a saved question below.</p>
    {/if}
  {:else}
    <div class="summary">
      <div class="step">
        {#if deck.length > 1}
          <button aria-label="Previous question" title="Previous question (←)"
            disabled={s.quizIndex === 0} onclick={() => move(s.quizIndex - 1)}><Icon name="left" /></button>
        {/if}
        {#if deck.length > 1}
          <label>Question
            <input class="num" inputmode="numeric" pattern="[0-9]*" enterkeyhint="go"
              aria-label={"Question number, 1 to " + deck.length} value={s.quizIndex + 1}
              style:width={String(deck.length).length + 1.6 + "ch"}
              maxlength={String(deck.length).length}
              onfocus={e => e.currentTarget.select()}
              oninput={e => {
                const input = e.currentTarget;
                const digits = input.value.replace(/\D/g, "").replace(/^0+/, "");
                input.value = digits && Number(digits) > deck.length ? String(deck.length) : digits;
              }}
              onchange={e => jump(e.currentTarget)}
              onkeydown={e => {
                const input = e.currentTarget;
                if (e.key === "Enter") jump(input);
                else if (e.key === "Escape") { input.value = String(s.quizIndex + 1); input.blur(); }
                else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  input.value = String(s.quizIndex + 1 + (e.key === "ArrowUp" ? 1 : -1));
                  jump(input);
                }
              }} />
            of {deck.length}</label>
        {:else}
          <span>Question <b>1</b> of 1</span>
        {/if}
        {#if deck.length > 1}
          <button aria-label="Next question" title="Next question (→)"
            disabled={s.quizIndex === deck.length - 1} onclick={() => move(s.quizIndex + 1)}><Icon name="right" /></button>
        {/if}
      </div>
      <button class="link" onclick={() => s.open("review")}>Daily review →</button>
    </div>
    <div class="progress" aria-label={reviewed + " of " + deck.length + " reviewed"}>
      {#each deck as item, i}
        <button aria-label={"Question " + (i+1)} title={item.topic} onclick={() => move(i)}
          aria-current={i === s.quizIndex ? "step" : undefined}
          class:done={study.recall(item)?.rating === "good"}
          class:again={!!study.recall(item)?.rating && study.recall(item)?.rating !== "good"}></button>
      {/each}
    </div>
  {/if}
  {#if card}
    {#key card.exercise + card.key + ":" + attempt}
      <Question studio={s} {card} {rate} {advance}
        next={daily ? retry ? "Back to review" : plan.queue.length ? "Next question" : "Finish review"
          : s.quizIndex === deck.length - 1 ? "Daily review" : "Next question"} />
    {/key}
  {/if}
  {#if daily}
    {@render list("Needs practice",plan.trouble,"Incorrect answers and questions rated Missed it or Unsure appear here.")}
    {@render list("Saved for review",plan.saved,"Use Save for review on any quiz question to revisit it here.")}
    <p class="info">Missed questions return tomorrow and uncertain ones in two days. Correct answers return after three days, then at longer intervals up to 60 days.</p>
  {:else}
    <div class="foot">
      <span>{reviewed} of {deck.length} reviewed</span>
      <button class="link" onclick={() => s.open("lesson")}>Back to exercise</button>
    </div>
  {/if}
</div>

<style>
  .quiz:focus {outline:none}
  .summary, .foot {display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:5px; font-size:13px; color:var(--soft);}
  .summary {margin-bottom:12px}
  .summary label {display:flex; align-items:center; gap:6px;}
  select {padding:5px 6px; border-radius:5px; background:var(--panel); border:1px solid var(--border); color:var(--text);}
  .step {display:flex; align-items:center; gap:2px; margin-left:-6px;}
  .step span, .step label {display:flex; align-items:center; gap:5px; padding:0 4px;}
  .step .num {padding:2px 0; text-align:center; border-radius:5px; background:var(--panel);
    color:var(--text); font:600 13px var(--mono); border:1px solid var(--border);}
  .step .num:hover {border-color:var(--soft);}
  .step b {color:var(--text); font:600 13px var(--mono);}
  .step button {height:26px; min-width:26px; padding:0;}
  .step button :global(svg) {width:16px; height:16px;}
  .link {color:var(--link); font-size:13px; padding:0 2px}
  .source {display:inline-block; font-size:13px; margin:4px 0 12px;}
  .progress {display:flex; gap:3px; margin:0 0 12px;}
  .progress button {height:18px; min-width:0; flex:1; padding:0; border-radius:2px;}
  .progress button::before {content:""; height:4px; border-radius:2px; width:100%; background:var(--border);}
  .progress .done::before {background:var(--green)}
  .progress .again::before {background:var(--gold)}
  .progress [aria-current]::before {background:var(--link); height:7px;}
  .queue, .foot, .info {border-top:1px solid var(--line); padding-top:14px; margin-top:20px;}
  .queue h2 {display:flex; justify-content:space-between; color:var(--text); margin:0 0 8px;}
  .queue h2 span {font:13px var(--mono); color:var(--muted)}
  .queue p,.quiz .info,.foot span {color:var(--muted); font-size:13px;}
  .queue button {width:100%; height:auto; display:block; text-align:left; line-height:1.5; padding:9px 6px; white-space:normal; color:var(--text);}
  small {display:block; color:var(--muted); margin-bottom:3px}
</style>
