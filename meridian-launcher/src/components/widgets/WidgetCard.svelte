<script lang="ts">
  import Icon from '../base/Icon.svelte';
  import type { WidgetSize, WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';
  import type {
    WidgetDefinition,
    WidgetSnapshot,
    WidgetTone,
  } from '../../built-in-features/widgets/types';

  interface Props {
    slot: WidgetSlotConfig;
    definition?: WidgetDefinition;
    snapshot?: WidgetSnapshot;
    selected?: boolean;
    selectedItemIndex?: number;
    showLocalNumbers?: boolean;
    globalNumber?: number;
    canMoveLeft?: boolean;
    canMoveRight?: boolean;
    onselect?: () => void;
    onopenactions?: () => void;
    onrefresh?: () => void;
    onmove?: (delta: -1 | 1) => void;
    onresize?: (size: WidgetSize) => void;
    onremove?: () => void;
    onmanage?: () => void;
  }

  let {
    slot,
    definition,
    snapshot,
    selected = false,
    selectedItemIndex = -1,
    showLocalNumbers = false,
    globalNumber,
    canMoveLeft = false,
    canMoveRight = false,
    onselect,
    onopenactions,
    onrefresh,
    onmove,
    onresize,
    onremove,
    onmanage,
  }: Props = $props();

  let cardEl = $state<HTMLDivElement | null>(null);
  let menuOpen = $state(false);
  const template = $derived(snapshot?.template);
  const cardTitle = $derived(definition?.title ?? slot.widgetId);
  const supportedSizes = $derived<WidgetSize[]>(
    definition?.supportedSizes ?? ['small', 'medium', 'large'],
  );

  $effect(() => {
    if (selected && cardEl && typeof cardEl.scrollIntoView === 'function') {
      cardEl.scrollIntoView({ block: 'nearest' });
    }
  });

  function spanClass(size: WidgetSize): string {
    switch (size) {
      case 'large':
        return 'widget-span-4';
      case 'medium':
        return 'widget-span-2';
      default:
        return 'widget-span-1';
    }
  }

  function toneColor(tone?: WidgetTone): string {
    switch (tone) {
      case 'success':
        return 'var(--accent-success)';
      case 'warning':
        return 'var(--accent-warning)';
      case 'danger':
        return 'var(--accent-danger)';
      default:
        return 'var(--accent-primary)';
    }
  }

  function formatCountdown(totalSec: number): string {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function buildSparklinePoints(values: number[]): string {
    if (values.length === 0) return '';
    if (values.length === 1) return '0,12 100,12';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    return values
      .map((val, i) => {
        const x = (i / (values.length - 1)) * 100;
        const y = 22 - ((val - min) / range) * 18;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  function handleCardClick() {
    onselect?.();
    if (menuOpen) {
      menuOpen = false;
      return;
    }
    if (template?.primaryAction) {
      void template.primaryAction.run();
    }
  }

  function handleOpenActions(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    onselect?.();
    if (onopenactions) {
      onopenactions();
    } else {
      menuOpen = !menuOpen;
    }
  }

  function handleContextMenu(event: MouseEvent) {
    handleOpenActions(event);
  }

  async function runAndRefresh(fn: (() => void | Promise<void>) | undefined) {
    if (!fn) return;
    await fn();
    onrefresh?.();
  }
</script>

<div
  bind:this={cardEl}
  class="widget-card {spanClass(slot.size)}"
  class:widget-selected={selected}
  class:widget-clickable={Boolean(template?.primaryAction)}
  role="group"
  aria-label={cardTitle}
  data-widget-id={slot.widgetId}
  data-slot-id={slot.id}
  data-selected={selected ? 'true' : undefined}
  oncontextmenu={handleContextMenu}
>
  {#if globalNumber !== undefined}
    <kbd class="widget-num-badge widget-num-badge-global" aria-hidden="true">⌥{globalNumber}</kbd>
  {:else if showLocalNumbers && (!template || !['list', 'stats', 'media', 'timer'].includes(template.kind))}
    <kbd class="widget-num-badge widget-num-badge-global" aria-hidden="true">⌘1</kbd>
  {/if}

  <button
    type="button"
    class="widget-menu-trigger"
    aria-label="Widget actions"
    title="Widget actions (⌘K)"
    onclick={handleOpenActions}
  >
    <Icon name="dots" size={13} />
  </button>

  {#if menuOpen}
    <div
      class="widget-menu"
      role="menu"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => {
        if (e.key === 'Escape') menuOpen = false;
      }}
      tabindex="-1"
    >
      <button
        type="button"
        class="widget-menu-item"
        onclick={() => {
          menuOpen = false;
          onrefresh?.();
        }}
      >
        Refresh
      </button>
      {#if canMoveLeft}
        <button
          type="button"
          class="widget-menu-item"
          onclick={() => {
            menuOpen = false;
            onmove?.(-1);
          }}
        >
          Move Left
        </button>
      {/if}
      {#if canMoveRight}
        <button
          type="button"
          class="widget-menu-item"
          onclick={() => {
            menuOpen = false;
            onmove?.(1);
          }}
        >
          Move Right
        </button>
      {/if}
      {#if supportedSizes.length > 1}
        <div class="widget-menu-sizes">
          {#each supportedSizes as sz}
            <button
              type="button"
              class="widget-size-chip"
              class:widget-size-chip-active={slot.size === sz}
              onclick={() => {
                menuOpen = false;
                onresize?.(sz);
              }}
            >
              {sz === 'small' ? 'S' : sz === 'medium' ? 'M' : 'L'}
            </button>
          {/each}
        </div>
      {/if}
      <button
        type="button"
        class="widget-menu-item"
        onclick={() => {
          menuOpen = false;
          onmanage?.();
        }}
      >
        Manage Widgets…
      </button>
      <button
        type="button"
        class="widget-menu-item widget-menu-danger"
        onclick={() => {
          menuOpen = false;
          onremove?.();
        }}
      >
        Remove Widget
      </button>
    </div>
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="widget-surface"
    onclick={handleCardClick}
    onkeydown={(e) => {
      if (e.key === 'Enter' && template?.primaryAction) {
        e.preventDefault();
        handleCardClick();
      }
    }}
  >
    {#if !template}
      <div class="widget-header">
        <Icon name={definition?.icon ?? 'store'} size={13} />
        <span class="widget-label truncate">{definition?.title ?? slot.widgetId}</span>
      </div>
      <div class="widget-muted truncate">Loading…</div>
    {:else if template.kind === 'status'}
      <div class="widget-header">
        <Icon name={template.icon ?? definition?.icon ?? 'calc-time'} size={13} />
        <span class="widget-label truncate">{definition?.title ?? template.title}</span>
      </div>
      <div class="widget-primary-value truncate" style:color={toneColor(template.tone)}>
        {template.title}
      </div>
      <div class="widget-muted truncate">{template.subtitle}</div>
    {:else if template.kind === 'gauges'}
      <div class="widget-header">
        <Icon name={template.icon ?? 'sliders'} size={13} />
        <span class="widget-label truncate">{template.title}</span>
      </div>
      <div class="widget-gauges">
        {#each template.items.slice(0, 3) as gauge (gauge.id)}
          <div class="widget-gauge-row">
            <span class="widget-gauge-label">{gauge.label}</span>
            <div class="widget-gauge-track">
              <div
                class="widget-gauge-fill"
                style:width="{Math.round(Math.max(0, Math.min(1, gauge.value)) * 100)}%"
                style:background={toneColor(gauge.tone)}
              ></div>
            </div>
            <span class="widget-gauge-val">{gauge.displayValue}</span>
          </div>
        {/each}
      </div>
    {:else if template.kind === 'stats'}
      <div class="widget-header">
        <Icon name={template.icon ?? 'activity'} size={13} />
        <span class="widget-label truncate">{template.title}</span>
      </div>
      <div class="widget-stats-grid">
        {#each template.items.slice(0, 3) as stat, i (stat.id)}
          <button
            type="button"
            class="widget-stat-cell"
            class:widget-subitem-selected={selectedItemIndex === i}
            onclick={(e) => {
              e.stopPropagation();
              void runAndRefresh(stat.onAction);
            }}
          >
            <span class="widget-stat-val truncate" style:color={toneColor(stat.tone)}>
              {stat.value}
            </span>
            <span class="widget-muted truncate">{stat.label}</span>
            {#if showLocalNumbers && i < 9}
              <kbd class="widget-num-badge" aria-hidden="true">⌘{i + 1}</kbd>
            {/if}
          </button>
        {/each}
      </div>
    {:else if template.kind === 'list'}
      <div class="widget-header">
        <Icon name={template.icon ?? 'file-text'} size={13} />
        <span class="widget-label truncate">{template.title}</span>
      </div>
      {#if template.items.length === 0}
        <div class="widget-muted truncate">{template.emptyText ?? 'No items'}</div>
      {:else}
        <div class="widget-list-rows" class:widget-list-cols={template.layout === 'columns'}>
          {#each template.items.slice(0, 3) as item, i (item.id)}
            <button
              type="button"
              class="widget-list-item"
              class:widget-subitem-selected={selectedItemIndex === i}
              onclick={(e) => {
                e.stopPropagation();
                void (item.onAction ?? template.primaryAction?.run)?.();
              }}
            >
              <span class="widget-list-title truncate">{item.title}</span>
              {#if showLocalNumbers && i < 9}
                <kbd class="widget-num-badge" aria-hidden="true">⌘{i + 1}</kbd>
              {:else if item.accessory}
                <span class="widget-list-accessory">{item.accessory}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    {:else if template.kind === 'media'}
      {@const prevIdx = template.onPrevious ? 0 : -1}
      {@const toggleIdx = template.onTogglePlay ? (template.onPrevious ? 1 : 0) : -1}
      {@const nextIdx = template.onNext
        ? (template.onPrevious ? 1 : 0) + (template.onTogglePlay ? 1 : 0)
        : -1}
      <div class="widget-header">
        <Icon name="activity" size={13} />
        <span class="widget-label truncate">{template.appName ?? 'Now Playing'}</span>
      </div>
      <div class="widget-media-body">
        <div class="widget-media-meta">
          <div class="widget-media-title truncate">{template.title}</div>
          <div class="widget-muted truncate">{template.artist}</div>
        </div>
        <div class="widget-media-controls">
          {#if template.onPrevious}
            <button
              type="button"
              class="widget-media-btn"
              class:widget-subitem-selected={selectedItemIndex === prevIdx}
              aria-label="Previous track"
              onclick={(e) => {
                e.stopPropagation();
                void runAndRefresh(template.onPrevious);
              }}
            >
              Prev{#if showLocalNumbers}<kbd class="widget-num-inline">⌘{prevIdx + 1}</kbd>{/if}
            </button>
          {/if}
          {#if template.onTogglePlay}
            <button
              type="button"
              class="widget-media-btn widget-media-btn-primary"
              class:widget-subitem-selected={selectedItemIndex === toggleIdx}
              aria-label={template.isPlaying ? 'Pause' : 'Play'}
              onclick={(e) => {
                e.stopPropagation();
                void runAndRefresh(template.onTogglePlay);
              }}
            >
              {template.isPlaying ? 'Pause' : 'Play'}{#if showLocalNumbers}<kbd
                  class="widget-num-inline">⌘{toggleIdx + 1}</kbd
                >{/if}
            </button>
          {/if}
          {#if template.onNext}
            <button
              type="button"
              class="widget-media-btn"
              class:widget-subitem-selected={selectedItemIndex === nextIdx}
              aria-label="Next track"
              onclick={(e) => {
                e.stopPropagation();
                void runAndRefresh(template.onNext);
              }}
            >
              Next{#if showLocalNumbers}<kbd class="widget-num-inline">⌘{nextIdx + 1}</kbd>{/if}
            </button>
          {/if}
        </div>
      </div>
    {:else if template.kind === 'timer'}
      <div class="widget-header">
        <Icon name="calc-time" size={13} />
        <span class="widget-label truncate">{template.title}</span>
      </div>
      {#if template.activeTimers.length > 0}
        {@const active = template.activeTimers[0]}
        <div class="widget-timer-active">
          <div class="widget-primary-value widget-mono">
            {formatCountdown(active.remainingSec)}
          </div>
          <div class="widget-timer-footer">
            <span class="widget-muted truncate">{active.label}</span>
            {#if template.onCancelTimer}
              <button
                type="button"
                class="widget-preset-chip"
                class:widget-subitem-selected={selectedItemIndex === 0}
                onclick={(e) => {
                  e.stopPropagation();
                  void runAndRefresh(() => template.onCancelTimer?.(active.id));
                }}
              >
                Stop{#if showLocalNumbers}<kbd class="widget-num-inline">⌘1</kbd>{/if}
              </button>
            {/if}
          </div>
        </div>
      {:else}
        <div class="widget-muted">Start timer</div>
        <div class="widget-presets">
          {#each template.quickPresets ?? [] as preset, i (preset.label)}
            <button
              type="button"
              class="widget-preset-chip"
              class:widget-subitem-selected={selectedItemIndex === i}
              onclick={(e) => {
                e.stopPropagation();
                void runAndRefresh(() => template.onStartPreset?.(preset.seconds, preset.label));
              }}
            >
              {preset.label}{#if showLocalNumbers && i < 9}<kbd class="widget-num-inline"
                  >⌘{i + 1}</kbd
                >{/if}
            </button>
          {/each}
        </div>
      {/if}
    {:else if template.kind === 'charts'}
      <div class="widget-header">
        <Icon name={template.icon ?? 'activity'} size={13} />
        <span class="widget-label truncate">{template.title}</span>
      </div>
      <div class="widget-chart-row">
        <div class="widget-primary-value">{template.value}</div>
        {#if template.points.length > 1}
          <svg class="widget-sparkline" viewBox="0 0 100 24" preserveAspectRatio="none">
            <polyline
              fill="none"
              stroke="var(--accent-primary)"
              stroke-width="2"
              points={buildSparklinePoints(template.points)}
            />
          </svg>
        {/if}
      </div>
      {#if template.subtitle}
        <div class="widget-muted truncate">{template.subtitle}</div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .widget-card {
    position: relative;
    height: 92px;
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
    border: var(--border-width-thin) solid var(--separator);
    transition:
      background var(--dur-quick) var(--ease-travel),
      border-color var(--dur-quick) var(--ease-travel);
  }

  .widget-card:hover {
    background: var(--bg-hover);
    border-color: var(--border-color);
  }

  .widget-card.widget-selected {
    background: var(--bg-tertiary);
    border-color: var(--accent-primary);
    box-shadow: 0 0 0 1px var(--accent-primary);
  }

  .widget-subitem-selected {
    outline: 1.5px solid var(--accent-primary);
    background: var(--bg-hover);
  }

  .widget-num-badge,
  .widget-num-inline {
    display: inline-flex;
    align-items: center;
    padding: 0 var(--space-1);
    border-radius: var(--radius-xs);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    line-height: 1.3;
    background: var(--bg-primary);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--border-color);
    flex-shrink: 0;
  }

  .widget-num-badge-global {
    position: absolute;
    top: var(--space-1);
    left: var(--space-2);
    z-index: var(--z-raised);
  }

  .widget-num-inline {
    margin-left: var(--space-1);
  }

  .widget-clickable {
    cursor: default;
  }

  .widget-span-1 {
    grid-column: span 1;
  }

  .widget-span-2 {
    grid-column: span 2;
  }

  .widget-span-4 {
    grid-column: span 4;
  }

  .widget-surface {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    padding: var(--space-3) var(--space-4);
    gap: var(--space-1);
    overflow: hidden;
  }

  .widget-menu-trigger {
    position: absolute;
    top: var(--space-1);
    right: var(--space-2);
    z-index: var(--z-raised);
    opacity: 0;
    padding: 0 var(--space-1);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-2xs);
    line-height: 1.4;
    color: var(--text-tertiary);
    background: transparent;
    border: none;
    cursor: default;
    transition:
      opacity var(--dur-instant) var(--ease-travel),
      background var(--dur-instant) var(--ease-travel),
      color var(--dur-instant) var(--ease-travel);
  }

  .widget-card:hover .widget-menu-trigger,
  .widget-menu-trigger:focus-visible {
    opacity: 1;
  }

  .widget-menu-trigger:hover {
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  .widget-menu {
    position: absolute;
    top: var(--space-6);
    right: var(--space-2);
    z-index: var(--z-dropdown);
    min-width: 148px;
    padding: var(--space-1);
    border-radius: var(--radius-md);
    background: var(--bg-popup);
    border: var(--border-width-thin) solid var(--border-color);
    box-shadow: var(--shadow-popup);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .widget-menu-item {
    width: 100%;
    text-align: left;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-xs);
    color: var(--text-primary);
    background: transparent;
    border: none;
    cursor: default;
  }

  .widget-menu-item:hover {
    background: var(--bg-hover);
  }

  .widget-menu-danger {
    color: var(--accent-danger);
  }

  .widget-menu-sizes {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-top: var(--border-width-thin) solid var(--separator);
    border-bottom: var(--border-width-thin) solid var(--separator);
  }

  .widget-size-chip {
    flex: 1;
    padding: var(--space-1);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
    color: var(--text-secondary);
    background: var(--bg-tertiary);
    border: var(--border-width-thin) solid transparent;
    cursor: default;
  }

  .widget-size-chip-active {
    background: var(--accent-primary-fill);
    color: var(--text-on-accent);
  }

  .widget-header {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-secondary);
    padding-right: var(--space-5);
  }

  .widget-label {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    letter-spacing: var(--tracking-normal);
    color: var(--text-secondary);
  }

  .widget-primary-value {
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: var(--tracking-tight);
    line-height: 1.15;
    color: var(--text-primary);
  }

  .widget-mono {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }

  .widget-muted {
    font-size: var(--font-size-xs);
    color: var(--text-tertiary);
    line-height: 1.25;
  }

  .widget-gauges {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .widget-gauge-row {
    display: grid;
    grid-template-columns: 44px 1fr auto;
    align-items: center;
    gap: var(--space-2);
  }

  .widget-gauge-label {
    font-size: var(--font-size-2xs);
    color: var(--text-secondary);
  }

  .widget-gauge-track {
    height: 4px;
    border-radius: var(--radius-full);
    background: var(--bg-tertiary);
    overflow: hidden;
  }

  .widget-gauge-fill {
    height: 100%;
    border-radius: var(--radius-full);
    transition: width var(--dur-quick) var(--ease-travel);
  }

  .widget-gauge-val {
    font-size: var(--font-size-2xs);
    font-family: var(--font-mono);
    color: var(--text-secondary);
  }

  .widget-stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .widget-stat-cell {
    display: flex;
    flex-direction: column;
    text-align: left;
    background: transparent;
    border: none;
    padding: 0;
    cursor: default;
  }

  .widget-stat-val {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    font-family: var(--font-mono);
  }

  .widget-list-rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    overflow: hidden;
  }

  .widget-list-cols {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-1);
  }

  .widget-list-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-1);
    border-radius: var(--radius-xs);
    background: transparent;
    border: none;
    text-align: left;
    cursor: default;
  }

  .widget-list-item:hover {
    background: var(--bg-tertiary);
  }

  .widget-list-title {
    font-size: var(--font-size-xs);
    color: var(--text-primary);
  }

  .widget-list-accessory {
    font-size: var(--font-size-2xs);
    color: var(--text-tertiary);
    font-family: var(--font-mono);
    flex-shrink: 0;
  }

  .widget-media-body {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-2);
    min-width: 0;
  }

  .widget-media-meta {
    min-width: 0;
    flex: 1;
  }

  .widget-media-title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--text-primary);
  }

  .widget-media-controls {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
  }

  .widget-media-btn {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-medium);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--separator);
    cursor: default;
  }

  .widget-media-btn:hover {
    background: var(--bg-hover);
  }

  .widget-media-btn-primary {
    background: var(--accent-primary-fill);
    color: var(--text-on-accent);
    border-color: transparent;
  }

  .widget-timer-active {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .widget-timer-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .widget-presets {
    display: flex;
    gap: var(--space-1);
  }

  .widget-preset-chip {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-xs);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-medium);
    font-family: var(--font-mono);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--separator);
    cursor: default;
  }

  .widget-preset-chip:hover {
    background: var(--bg-hover);
    border-color: var(--border-color);
  }

  .widget-chart-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .widget-sparkline {
    width: 72px;
    height: 24px;
    flex-shrink: 0;
  }
</style>
