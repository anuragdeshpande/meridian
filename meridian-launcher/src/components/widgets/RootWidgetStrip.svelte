<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import WidgetCard from './WidgetCard.svelte';
  import { widgetService } from '../../built-in-features/widgets/widgetService.svelte';
  import { viewManager } from '../../services/extension/viewManager.svelte';

  let {
    onopenactions,
  }: {
    onopenactions?: (slotId: string) => void;
  } = $props();

  const slots = $derived(widgetService.slots);
  const focusActive = $derived(widgetService.focusActive);
  const selectedSlotId = $derived(widgetService.selectedSlotId);
  const selectedItemIndex = $derived(widgetService.selectedItemIndex);
  const modifierMode = $derived(widgetService.modifierNumberMode);
  const selectedTitle = $derived.by(() => {
    if (!focusActive || !selectedSlotId) return '';
    const slot = slots.find((s) => s.id === selectedSlotId);
    if (!slot) return '';
    return widgetService.getDefinition(slot.widgetId)?.title ?? slot.widgetId;
  });

  onMount(() => {
    void widgetService.init();
    widgetService.onPanelReveal();
  });

  onDestroy(() => {
    widgetService.setVisible(false);
  });
</script>

{#if widgetService.enabled && slots.length > 0}
  <section class="root-widgets-strip" aria-label="Widgets">
    <div class="root-widgets-header">
      <span class="root-widgets-title">Widgets</span>
      <button
        type="button"
        class="root-widgets-manage"
        onclick={() => viewManager.navigateToView('widgets/WidgetManagerView')}
      >
        Manage
      </button>
    </div>

    <div class="root-widgets-grid" role="group" aria-label="Pinned widgets">
      {#each slots as slot, idx (slot.id)}
        {@const isCardSelected = focusActive && selectedSlotId === slot.id}
        <WidgetCard
          {slot}
          definition={widgetService.getDefinition(slot.widgetId)}
          snapshot={widgetService.snapshots[slot.widgetId]}
          selected={isCardSelected}
          selectedItemIndex={isCardSelected ? selectedItemIndex : -1}
          showLocalNumbers={isCardSelected && modifierMode === 'local'}
          globalNumber={modifierMode === 'global' && idx < 9 ? idx + 1 : undefined}
          canMoveLeft={idx > 0}
          canMoveRight={idx < slots.length - 1}
          onselect={() => widgetService.enterFocus(slot.id)}
          onopenactions={() => onopenactions?.(slot.id)}
          onrefresh={() => void widgetService.refreshSlot(slot.widgetId)}
          onmove={(delta) => void widgetService.moveSlot(slot.id, delta)}
          onresize={(size) => void widgetService.resizeSlot(slot.id, size)}
          onremove={() => void widgetService.removeSlot(slot.id)}
          onmanage={() => viewManager.navigateToView('widgets/WidgetManagerView')}
        />
      {/each}
    </div>

    <span class="sr-only" aria-live="polite">
      {selectedTitle ? `${selectedTitle} widget selected` : ''}
    </span>
  </section>
{/if}

<style>
  .root-widgets-strip {
    padding: var(--space-2) var(--space-5) var(--space-1);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .root-widgets-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .root-widgets-title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    letter-spacing: var(--tracking-normal);
    color: var(--text-secondary);
  }

  .root-widgets-manage {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-xs);
    color: var(--text-tertiary);
    background: transparent;
    border: none;
    cursor: default;
    transition:
      background var(--dur-instant) var(--ease-travel),
      color var(--dur-instant) var(--ease-travel);
  }

  .root-widgets-manage:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .root-widgets-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
</style>
