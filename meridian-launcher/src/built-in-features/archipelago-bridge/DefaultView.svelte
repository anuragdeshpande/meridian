<script lang="ts">
  import { archipelagoBridgeManager } from './manager.svelte';
  import { feedbackService } from '../../services/feedback/feedbackService.svelte';
  import type { ActionIntentResultItem } from './types';

  let filterText = $state('');

  const result = $derived(archipelagoBridgeManager.activeResult);
  const ctx = $derived(archipelagoBridgeManager.activeResultContext);
  const items = $derived<ActionIntentResultItem[]>(result?.items ?? []);
  const filteredItems = $derived(
    filterText.trim().length === 0
      ? items
      : items.filter((item) => {
          const q = filterText.trim().toLowerCase();
          return (
            item.title.toLowerCase().includes(q) ||
            (item.subtitle?.toLowerCase().includes(q) ?? false) ||
            (item.accessory?.toLowerCase().includes(q) ?? false)
          );
        }),
  );

  async function copyItem(item: ActionIntentResultItem) {
    const value = item.copyText ?? item.copy_text ?? item.subtitle ?? item.title;
    try {
      await navigator.clipboard.writeText(value);
      void feedbackService.report({
        source: 'frontend',
        kind: 'info',
        severity: 'info',
        retryable: false,
        context: { message: `Copied ${value}` },
      });
    } catch {
      // Clipboard unavailable in test/headless mode
    }
  }
</script>

<div class="intent-view" data-testid="archipelago-intent-view">
  <div class="intent-header">
    <div>
      <h2>{result?.title ?? ctx?.title ?? 'Archipelago Result'}</h2>
      {#if result?.message}
        <p class="intent-subtitle">{result.message}</p>
      {/if}
    </div>
    <input
      type="search"
      class="intent-filter"
      placeholder="Filter results…"
      bind:value={filterText}
      aria-label="Filter results"
    />
  </div>

  {#if filteredItems.length === 0}
    <div class="intent-empty">No matching items.</div>
  {:else}
    <ul class="intent-list custom-scrollbar" role="listbox">
      {#each filteredItems as item (item.id)}
        <li>
          <button type="button" class="intent-row" onclick={() => void copyItem(item)}>
            <div class="intent-row-main">
              <span class="intent-row-title">{item.title}</span>
              {#if item.subtitle}
                <span class="intent-row-sub">{item.subtitle}</span>
              {/if}
            </div>
            {#if item.accessory}
              <span class="intent-row-accessory">{item.accessory}</span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .intent-view {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-5) var(--space-6);
    height: 100%;
    box-sizing: border-box;
  }
  .intent-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-5);
  }
  .intent-header h2 {
    margin: 0;
    font-size: var(--font-size-base);
    font-weight: var(--font-weight-semibold);
  }
  .intent-subtitle {
    margin: var(--space-0-5) 0 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }
  .intent-filter {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-sm);
    border: var(--border-width-thin) solid var(--border-color);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: var(--font-size-sm);
  }
  .intent-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    overflow-y: auto;
  }
  .intent-row {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-3) var(--space-5);
    border-radius: var(--radius-md);
    border: none;
    background: var(--bg-secondary);
    color: var(--text-primary);
    text-align: left;
    cursor: default;
  }
  .intent-row:hover {
    background: var(--bg-hover);
  }
  .intent-row-main {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
  }
  .intent-row-title {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
  }
  .intent-row-sub {
    font-size: var(--font-size-sm);
    font-family: var(--font-mono);
    color: var(--text-secondary);
  }
  .intent-row-accessory {
    font-size: var(--font-size-xs);
    color: var(--text-tertiary);
    white-space: nowrap;
  }
  .intent-empty {
    padding: var(--space-8);
    text-align: center;
    color: var(--text-secondary);
    font-size: var(--font-size-md);
  }
</style>
