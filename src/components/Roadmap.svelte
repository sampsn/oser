<script lang="ts">
  import { groups, index, intro } from "../lib/curriculum";
  import { html } from "../lib/markdown";
</script>

{@html html(index.file, intro)}
<div class="start">
  <strong>First mini-project · Print a greeting in C</strong>
  <p>Write and run your first program. No experience needed. Already know C? Start with <a href="/unix/echo/">an echo command</a> in Foundation.</p>
  <a href="/first-programs/hello/" data-path="basics">Read the brief →</a>
</div>
{#each groups as group}
  <section>
    <h2 id={group.id}>{group.name}</h2>
    {#each group.entries as entry}
      {#if entry.kind === "text"}
        {@html html(index.file, entry.source)}
      {:else}
        <details open={entry.first}>
          <summary>{entry.label}{#if entry.optional} <small>(optional)</small>{/if}</summary>
          <div class="project-links" data-path={group.id}>
            <a href={entry.project.route}>Project notes and prerequisites</a>
            <ol>
              {#each entry.exercises as exercise}
                <li><a href={exercise.route}>{exercise.title}</a></li>
              {/each}
            </ol>
            <a href={entry.final.route}>Final project · {entry.final.title}</a>
          </div>
        </details>
      {/if}
    {/each}
  </section>
{/each}
