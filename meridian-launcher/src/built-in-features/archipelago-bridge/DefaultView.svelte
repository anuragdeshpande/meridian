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
    <ul class="intent-list" role="listbox">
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
    gap: 12px;
    padding: 12px 16px;
    height: 100%;
    box-sizing: border-box;
  }
  .intent-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .intent-header h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .intent-subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    opacity: 0.7;
  }
  .intent-filter {
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.06);
    color: inherit;
    font-size: 12px;
  }
  .intent-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
  }
  .intent-row {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border-radius: 8px;
    border: none;
    background: rgba(255, 255, 255, 0.04);
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .intent-row:hover {
    background: rgba(255, 255, 255, 0.09);
  }
  .intent-row-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .intent-row-title {
    font-size: 13px;
    font-weight: 500;
  }
  .intent-row-sub {
    font-size: 12px;
    font-family: ui-monospace, SFMono-Regular, monospace;
    opacity: 0.78;
  }
  .intent-row-accessory {
    font-size: 11px;
    opacity: 0.68;
    white-space: nowrap;
  }
  .intent-empty {
    padding: 24px;
    text-align: center;
    opacity: 0.65;
    font-size: 13px;
  }
</style>
