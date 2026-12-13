<script lang="ts">
  import { untrack } from 'svelte';
  import { ActionContext } from 'meridian-sdk/contracts';
  import Badge from '../base/Badge.svelte';
  import EmptyState from '../feedback/EmptyState.svelte';
  import LoadingState from '../feedback/LoadingState.svelte';
  import SplitListDetail from '../layout/SplitListDetail.svelte';
  import RaycastIcon from './RaycastIcon.svelte';
  import RaycastMarkdown from './RaycastMarkdown.svelte';
  import RaycastMetadata from './RaycastMetadata.svelte';
  import { executeRaycastAction } from './actionExecutor';
  import {
    extractDropdownOptions,
    flattenActionPanel,
    getCallbackId,
    getSlotNode,
    matchesRaycastFilter,
    type FlattenedAction,
    type SerializedVNode,
  } from './types';
  import { actionService } from '../../services/action/actionService.svelte';
  import { raycastExtensionService } from '../../services/raycast/raycastExtensionService.svelte';
  import { searchBarAccessoryService } from '../../services/search/searchBarAccessoryService.svelte';
  import { searchStores } from '../../services/search/stores/search.svelte';

  let {
    node,
    extensionId,
    commandName,
  }: {
    node: SerializedVNode;
    extensionId: string;
    commandName: string;
  } = $props();

  interface FlatListItem {
    key: string;
    sectionTitle?: string;
    sectionSubtitle?: string;
    isSectionFirst?: boolean;
    node: SerializedVNode;
    title: string;
    subtitle?: string;
  }

  const isLoading = $derived(Boolean(node.props.isLoading));
  const isShowingDetail = $derived(Boolean(node.props.isShowingDetail));
  const filtering = $derived(node.props.filtering !== false);
  const query = $derived(searchStores.query);

  function extractText(val: unknown): string | undefined {
    if (typeof val === 'string') return val;
    if (val && typeof val === 'object' && 'value' in val) {
      const inner = (val as { value?: unknown }).value;
      return typeof inner === 'string' ? inner : undefined;
    }
    return undefined;
  }

  const rawItems = $derived.by(() => {
    const out: FlatListItem[] = [];
    const pushItem = (
      itemNode: SerializedVNode,
      sectionTitle?: string,
      sectionSubtitle?: string,
      isSectionFirst = false,
    ) => {
      const title = extractText(itemNode.props.title) ?? '';
      const subtitle = extractText(itemNode.props.subtitle);
      if (filtering && !matchesRaycastFilter(query, title, subtitle, itemNode.props.keywords)) {
        return;
      }
      const key =
        typeof itemNode.props.id === 'string' && itemNode.props.id
          ? itemNode.props.id
          : `n_${itemNode.id}`;
      out.push({
        key,
        sectionTitle,
        sectionSubtitle,
        isSectionFirst,
        node: itemNode,
        title,
        subtitle,
      });
    };

    for (const child of node.children) {
      if (child.type === 'List.Item') {
        pushItem(child);
      } else if (child.type === 'List.Section') {
        const sTitle = typeof child.props.title === 'string' ? child.props.title : '';
        const sSub = typeof child.props.subtitle === 'string' ? child.props.subtitle : undefined;
        let first = true;
        for (const sub of child.children) {
          if (sub.type === 'List.Item') {
            pushItem(sub, sTitle, sSub, first);
            first = false;
          }
        }
      }
    }
    return out;
  });

  const emptyView = $derived(node.children.find((c) => c.type === 'List.EmptyView') ?? null);

  let selectedIndex = $state(0);

  $effect(() => {
    if (rawItems.length === 0) {
      selectedIndex = -1;
    } else if (selectedIndex < 0 || selectedIndex >= rawItems.length) {
      selectedIndex = 0;
    }
  });

  const selectedItem = $derived(
    selectedIndex >= 0 && selectedIndex < rawItems.length ? rawItems[selectedIndex] : null,
  );

  const selectedDetail = $derived(selectedItem ? getSlotNode(selectedItem.node, 'detail') : null);

  // Sync searchBarAccessory dropdown if present
  $effect(() => {
    const accNode = getSlotNode(node, 'searchBarAccessory');
    const dd = extractDropdownOptions(accNode);
    return untrack(() => {
      if (!dd) {
        if (searchBarAccessoryService.active?.extensionId === extensionId) {
          searchBarAccessoryService.clear();
        }
        return;
      }
      const currentVal = dd.value ?? dd.defaultValue ?? dd.options[0]?.value ?? '';
      let lastSyncedVal = currentVal;
      searchBarAccessoryService.syncViewState({
        extensionId,
        commandId: commandName,
        options: dd.options,
        value: currentVal,
        buttonTitle: dd.tooltip,
      });
      const unsub = searchBarAccessoryService.subscribe(extensionId, commandName, (nextVal) => {
        if (nextVal === lastSyncedVal) return;
        lastSyncedVal = nextVal;
        if (dd.onChangeCb) {
          void raycastExtensionService.dispatchEvent(dd.onChangeCb, [nextVal]);
        }
      });
      return () => {
        unsub();
      };
    });
  });

  // Notify onSelectionChange when highlighted row changes
  let lastReportedSelectionKey: string | null = null;
  $effect(() => {
    const onSelCb = getCallbackId(node.props, 'onSelectionChange');
    const cur = selectedItem;
    if (!onSelCb || !cur) return;
    if (lastReportedSelectionKey === cur.key) return;
    lastReportedSelectionKey = cur.key;
    const arg = typeof cur.node.props.id === 'string' ? cur.node.props.id : cur.key;
    untrack(() => {
      void raycastExtensionService.dispatchEvent(onSelCb, [arg]);
    });
  });

  // Register ActionPanel actions for currently selected row (or EmptyView)
  const activeActions: FlattenedAction[] = $derived.by(() => {
    const panel = selectedItem
      ? getSlotNode(selectedItem.node, 'actions')
      : emptyView
        ? getSlotNode(emptyView, 'actions')
        : null;
    return flattenActionPanel(panel);
  });

  $effect(() => {
    const actions = activeActions;
    untrack(() => {
      actionService.setContext(ActionContext.EXTENSION_VIEW, extensionId);
      actionService.clearActionsForExtension(extensionId);
      actions.forEach((act, idx) => {
        actionService.registerAction({
          id: `act_${extensionId}_${act.id}`,
          title: act.title,
          extensionId,
          category: act.section,
          context: ActionContext.EXTENSION_VIEW,
          primary: idx === 0,
          destructive: act.style === 'destructive',
          confirm: act.style === 'destructive' ? true : undefined,
          shortcut: act.shortcut,
          execute: () => executeRaycastAction(extensionId, act),
        });
      });
    });
    return () => {
      untrack(() => {
        actionService.clearActionsForExtension(extensionId);
      });
    };
  });

  function runPrimaryAction(idx?: number) {
    if (typeof idx === 'number') {
      selectedIndex = idx;
    }
    const first = activeActions[0];
    if (first) {
      void executeRaycastAction(extensionId, first);
    }
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (rawItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % rawItems.length;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIndex = (selectedIndex - 1 + rawItems.length) % rawItems.length;
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const first = activeActions[0];
      if (first) {
        e.preventDefault();
        void executeRaycastAction(extensionId, first);
      }
    }
  }

  function formatAccessories(raw: unknown): Array<{ text?: string; tag?: string; icon?: unknown }> {
    if (!Array.isArray(raw)) return [];
    const out: Array<{ text?: string; tag?: string; icon?: unknown }> = [];
    for (const acc of raw) {
      if (!acc || typeof acc !== 'object') continue;
      const obj = acc as Record<string, unknown>;
      const tag =
        typeof obj.tag === 'string'
          ? obj.tag
          : obj.tag &&
              typeof obj.tag === 'object' &&
              typeof (obj.tag as { value?: unknown }).value === 'string'
            ? (obj.tag as { value: string }).value
            : undefined;
      const text =
        typeof obj.text === 'string'
          ? obj.text
          : obj.text &&
              typeof obj.text === 'object' &&
              typeof (obj.text as { value?: unknown }).value === 'string'
            ? (obj.text as { value: string }).value
            : obj.date instanceof Date
              ? obj.date.toLocaleDateString()
              : typeof obj.date === 'string'
                ? new Date(obj.date).toLocaleDateString()
                : undefined;
      out.push({ text, tag, icon: obj.icon });
    }
    return out;
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#snippet rowContent(item: FlatListItem, idx: number)}
  {#if item.isSectionFirst && item.sectionTitle}
    <div class="rc-section-header">
      <span>{item.sectionTitle}</span>
      {#if item.sectionSubtitle}
        <span class="rc-section-sub">{item.sectionSubtitle}</span>
      {/if}
    </div>
  {/if}
  <button
    type="button"
    class="rc-list-row"
    class:selected={idx === selectedIndex}
    onclick={() => {
      selectedIndex = idx;
    }}
    ondblclick={() => runPrimaryAction(idx)}
  >
    <div class="rc-row-left">
      {#if item.node.props.icon}
        <RaycastIcon icon={item.node.props.icon} {extensionId} size={18} />
      {/if}
      <span class="rc-row-title">{item.title}</span>
      {#if item.subtitle}
        <span class="rc-row-subtitle">{item.subtitle}</span>
      {/if}
    </div>
    <div class="rc-row-accessories">
      {#each formatAccessories(item.node.props.accessories) as acc, aIdx (aIdx)}
        {#if acc.icon}
          <RaycastIcon icon={acc.icon} {extensionId} size={14} />
        {/if}
        {#if acc.tag}
          <Badge text={acc.tag} variant="default" />
        {:else if acc.text}
          <span class="rc-acc-text">{acc.text}</span>
        {/if}
      {/each}
    </div>
  </button>
{/snippet}

{#if isShowingDetail}
  <SplitListDetail
    items={rawItems.map((r) => ({ id: r.key, ...r }))}
    {selectedIndex}
    {isLoading}
    emptyMessage={(emptyView?.props.title as string) ?? 'No results'}
  >
    {#snippet listItem(item, idx)}
      {@render rowContent(item as FlatListItem, idx)}
    {/snippet}
    {#snippet detail()}
      {#if selectedDetail}
        <div class="rc-split-detail custom-scrollbar">
          {#if typeof selectedDetail.props.markdown === 'string'}
            <div class="rc-split-md">
              <RaycastMarkdown markdown={selectedDetail.props.markdown} />
            </div>
          {/if}
          {#if getSlotNode(selectedDetail, 'metadata')}
            {@const metaNode = getSlotNode(selectedDetail, 'metadata')}
            {#if metaNode}
              <div class="rc-split-meta">
                <RaycastMetadata node={metaNode} {extensionId} />
              </div>
            {/if}
          {/if}
        </div>
      {:else if selectedItem}
        <div class="rc-split-detail custom-scrollbar">
          <div class="rc-split-md">
            <h3 class="rc-detail-fallback-title">{selectedItem.title}</h3>
            {#if selectedItem.subtitle}
              <p class="rc-detail-fallback-sub">{selectedItem.subtitle}</p>
            {/if}
          </div>
        </div>
      {/if}
    {/snippet}
  </SplitListDetail>
{:else}
  <div class="rc-list-container custom-scrollbar" role="listbox" aria-label={commandName}>
    {#if isLoading && rawItems.length === 0}
      <LoadingState message="Loading..." />
    {:else if rawItems.length === 0}
      <EmptyState
        message={(emptyView?.props.title as string) ?? 'No items found'}
        description={typeof emptyView?.props.description === 'string'
          ? emptyView.props.description
          : undefined}
      />
    {:else}
      {#each rawItems as item, idx (item.key)}
        {@render rowContent(item, idx)}
      {/each}
    {/if}
  </div>
{/if}

<style>
  .rc-list-container {
    height: 100%;
    overflow-y: auto;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
  }

  .rc-section-header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-1);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--text-secondary);
  }

  .rc-section-sub {
    color: var(--text-tertiary);
    font-weight: 400;
  }

  .rc-list-row {
    width: 100%;
    min-height: var(--shell-row-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-primary);
    text-align: left;
    cursor: default;
    transition: background-color var(--transition-fast);
  }

  .rc-list-row:hover {
    background: var(--bg-hover);
  }

  .rc-list-row.selected {
    background: var(--bg-selected);
  }

  .rc-row-left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1;
  }

  .rc-row-title {
    font-size: var(--font-size-base);
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rc-row-subtitle {
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rc-row-accessories {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-shrink: 0;
  }

  .rc-acc-text {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .rc-split-detail {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }

  .rc-split-md {
    padding: var(--space-4);
    flex: 1;
  }

  .rc-split-meta {
    border-top: var(--border-width-thin) solid var(--border-color);
  }

  .rc-detail-fallback-title {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    color: var(--text-primary);
    margin: 0 0 var(--space-2) 0;
  }

  .rc-detail-fallback-sub {
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
    margin: 0;
  }
</style>
