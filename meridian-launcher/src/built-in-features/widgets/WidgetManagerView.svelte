<script lang="ts">
  import { onMount } from 'svelte';
  import { Badge, Button, Icon, Toggle } from '../../components';
  import { t } from '../../services/i18n';
  import type { WidgetSize } from '../../services/settings/types/AppSettingsType';
  import { MAX_ROOT_WIDGET_SLOTS, widgetService } from './widgetService.svelte';

  const slots = $derived(widgetService.slots);
  const catalog = $derived(widgetService.catalog);
  const canAddMore = $derived(slots.length < MAX_ROOT_WIDGET_SLOTS);

  onMount(() => {
    void widgetService.init();
    void widgetService.refreshVisibleSlots();
  });

  function sizeLabel(sz: WidgetSize): string {
    return sz === 'small' ? 'Small' : sz === 'medium' ? 'Medium' : 'Large';
  }
</script>

<div class="widget-manager custom-scrollbar">
  <div class="wm-top-bar">
    <div class="wm-top-copy">
      <div class="wm-title">Root Search Widgets</div>
      <div class="wm-subtitle">
        Pin live built-in or Raycast extension widgets at the top of Meridian.
      </div>
    </div>
    <div class="wm-top-actions">
      <Toggle
        checked={widgetService.enabled}
        onchange={() => void widgetService.setEnabled(!widgetService.enabled)}
      />
      <Button onclick={() => void widgetService.resetToDefaults()}>
        {t('features.widgets.reset_defaults')}
      </Button>
    </div>
  </div>

  <section class="wm-section">
    <div class="wm-section-head">
      <span class="wm-section-label">Pinned ({slots.length}/{MAX_ROOT_WIDGET_SLOTS})</span>
    </div>

    {#if slots.length === 0}
      <div class="wm-empty">No widgets pinned. Add a widget from the catalog below.</div>
    {:else}
      <div class="wm-list">
        {#each slots as slot, idx (slot.id)}
          {@const def = widgetService.getDefinition(slot.widgetId)}
          {@const allowed = def?.supportedSizes ?? ['small', 'medium', 'large']}
          <div class="wm-row">
            <div class="wm-row-info">
              <Icon name={def?.icon ?? 'store'} size={16} />
              <div class="wm-row-text">
                <div class="wm-row-title">{def?.title ?? slot.widgetId}</div>
                <div class="wm-row-sub">
                  {def?.source === 'raycast' ? 'Raycast Extension Widget' : 'Built-in Widget'} • {sizeLabel(
                    slot.size,
                  )}
                </div>
              </div>
            </div>

            <div class="wm-row-controls">
              <div class="wm-size-group">
                {#each allowed as sz}
                  <button
                    type="button"
                    class="wm-chip"
                    class:wm-chip-active={slot.size === sz}
                    onclick={() => void widgetService.resizeSlot(slot.id, sz)}
                  >
                    {sz === 'small' ? 'S' : sz === 'medium' ? 'M' : 'L'}
                  </button>
                {/each}
              </div>

              <button
                type="button"
                class="wm-icon-btn"
                disabled={idx === 0}
                aria-label="Move left"
                onclick={() => void widgetService.moveSlot(slot.id, -1)}
              >
                <Icon name="chevron-left" size={14} />
              </button>
              <button
                type="button"
                class="wm-icon-btn"
                disabled={idx === slots.length - 1}
                aria-label="Move right"
                onclick={() => void widgetService.moveSlot(slot.id, 1)}
              >
                <Icon name="chevron-right" size={14} />
              </button>
              <button
                type="button"
                class="wm-icon-btn wm-icon-danger"
                aria-label="Remove widget"
                onclick={() => void widgetService.removeSlot(slot.id)}
              >
                <Icon name="trash" size={14} />
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <section class="wm-section">
    <div class="wm-section-head">
      <span class="wm-section-label">Available Widgets</span>
    </div>

    <div class="wm-list">
      {#each catalog as item (item.id)}
        {@const pinCount = slots.filter((s) => s.widgetId === item.id).length}
        <div class="wm-row">
          <div class="wm-row-info">
            <Icon name={item.icon} size={16} />
            <div class="wm-row-text">
              <div class="wm-row-title-line">
                <span class="wm-row-title">{item.title}</span>
                {#if item.source === 'raycast'}
                  <Badge text="Raycast" />
                {/if}
                {#if pinCount > 0}
                  <Badge text={`${pinCount} pinned`} />
                {/if}
              </div>
              <div class="wm-row-sub">{item.description}</div>
            </div>
          </div>

          <Button disabled={!canAddMore} onclick={() => void widgetService.addWidget(item.id)}>
            {t('features.widgets.add_widget')}
          </Button>
        </div>
      {/each}
    </div>
  </section>
</div>

<style>
  .widget-manager {
    height: 100%;
    overflow-y: auto;
    padding: var(--space-5) var(--space-6);
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  .wm-top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
    border: var(--border-width-thin) solid var(--separator);
  }

  .wm-top-copy {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .wm-title {
    font-size: var(--font-size-base);
    font-weight: var(--font-weight-semibold);
    color: var(--text-primary);
  }

  .wm-subtitle {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .wm-top-actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-shrink: 0;
  }

  .wm-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .wm-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .wm-section-label {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: var(--tracking-wide);
    text-transform: uppercase;
    color: var(--text-tertiary);
  }

  .wm-empty {
    padding: var(--space-5);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
    font-size: var(--font-size-sm);
    color: var(--text-tertiary);
    text-align: center;
  }

  .wm-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .wm-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
    border: var(--border-width-thin) solid var(--separator);
  }

  .wm-row-info {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1;
  }

  .wm-row-text {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }

  .wm-row-title-line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .wm-row-title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--text-primary);
  }

  .wm-row-sub {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .wm-row-controls {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
  }

  .wm-size-group {
    display: flex;
    gap: var(--space-1);
    margin-right: var(--space-1);
  }

  .wm-chip {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
    background: var(--bg-tertiary);
    color: var(--text-secondary);
    border: var(--border-width-thin) solid var(--separator);
    cursor: default;
  }

  .wm-chip-active {
    background: var(--accent-primary-fill);
    color: var(--text-on-accent);
    border-color: transparent;
  }

  .wm-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--size-lg);
    height: var(--size-lg);
    border-radius: var(--radius-xs);
    background: var(--bg-tertiary);
    color: var(--text-secondary);
    border: var(--border-width-thin) solid var(--separator);
    cursor: default;
  }

  .wm-icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .wm-icon-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .wm-icon-danger:hover:not(:disabled) {
    color: var(--accent-danger);
  }
</style>
