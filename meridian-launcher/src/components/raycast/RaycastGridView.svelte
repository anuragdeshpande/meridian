<script lang="ts">
  import { untrack } from 'svelte';
  import { ActionContext } from 'meridian-sdk/contracts';
  import EmptyState from '../feedback/EmptyState.svelte';
  import LoadingState from '../feedback/LoadingState.svelte';
  import RaycastIcon from './RaycastIcon.svelte';
  import { executeRaycastAction } from './actionExecutor';
  import {
    extractDropdownOptions,
    flattenActionPanel,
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

  interface FlatGridItem {
    key: string;
    sectionTitle?: string;
    node: SerializedVNode;
    title: string;
    subtitle?: string;
  }

  const isLoading = $derived(Boolean(node.props.isLoading));
  const filtering = $derived(node.props.filtering !== false);
  const columns = $derived(
    typeof node.props.columns === 'number' && node.props.columns > 0 ? node.props.columns : 5,
  );
  const query = $derived(searchStores.query);

  const items = $derived.by(() => {
    const out: FlatGridItem[] = [];
    const pushItem = (itemNode: SerializedVNode, sectionTitle?: string) => {
      const title = typeof itemNode.props.title === 'string' ? itemNode.props.title : '';
      const subtitle =
        typeof itemNode.props.subtitle === 'string' ? itemNode.props.subtitle : undefined;
      if (filtering && !matchesRaycastFilter(query, title, subtitle, itemNode.props.keywords)) {
        return;
      }
      const key =
        typeof itemNode.props.id === 'string' && itemNode.props.id
          ? itemNode.props.id
          : `g_${itemNode.id}`;
      out.push({ key, sectionTitle, node: itemNode, title, subtitle });
    };

    for (const child of node.children) {
      if (child.type === 'Grid.Item') {
        pushItem(child);
      } else if (child.type === 'Grid.Section') {
        const sTitle = typeof child.props.title === 'string' ? child.props.title : '';
        for (const sub of child.children) {
          if (sub.type === 'Grid.Item') pushItem(sub, sTitle);
        }
      }
    }
    return out;
  });

  const emptyView = $derived(node.children.find((c) => c.type === 'Grid.EmptyView') ?? null);
  let selectedIndex = $state(0);

  $effect(() => {
    if (items.length === 0) selectedIndex = -1;
    else if (selectedIndex < 0 || selectedIndex >= items.length) selectedIndex = 0;
  });

  const selectedItem = $derived(
    selectedIndex >= 0 && selectedIndex < items.length ? items[selectedIndex] : null,
  );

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
      return searchBarAccessoryService.subscribe(extensionId, commandName, (nextVal) => {
        if (nextVal === lastSyncedVal) return;
        lastSyncedVal = nextVal;
        if (dd.onChangeCb) void raycastExtensionService.dispatchEvent(dd.onChangeCb, [nextVal]);
      });
    });
  });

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

  function handleWindowKeydown(e: KeyboardEvent) {
    if (items.length === 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % items.length;
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectedIndex = (selectedIndex - 1 + items.length) % items.length;
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = Math.min(items.length - 1, selectedIndex + columns);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIndex = Math.max(0, selectedIndex - columns);
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const first = activeActions[0];
      if (first) {
        e.preventDefault();
        void executeRaycastAction(extensionId, first);
      }
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="rc-grid-scroll custom-scrollbar">
  {#if isLoading && items.length === 0}
    <LoadingState message="Loading..." />
  {:else if items.length === 0}
    <EmptyState
      message={(emptyView?.props.title as string) ?? 'No items found'}
      description={typeof emptyView?.props.description === 'string'
        ? emptyView.props.description
        : undefined}
    />
  {:else}
    <div class="rc-grid" style:grid-template-columns="repeat({columns}, minmax(0, 1fr))">
      {#each items as item, idx (item.key)}
        <button
          type="button"
          class="rc-grid-card"
          class:selected={idx === selectedIndex}
          onclick={() => {
            selectedIndex = idx;
          }}
          ondblclick={() => {
            selectedIndex = idx;
            const first = activeActions[0];
            if (first) void executeRaycastAction(extensionId, first);
          }}
        >
          <div class="rc-grid-thumb">
            <RaycastIcon icon={item.node.props.content} {extensionId} size={40} />
          </div>
          {#if item.title}
            <div class="rc-grid-title">{item.title}</div>
          {/if}
          {#if item.subtitle}
            <div class="rc-grid-sub">{item.subtitle}</div>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .rc-grid-scroll {
    height: 100%;
    overflow-y: auto;
    padding: var(--space-4);
  }

  .rc-grid {
    display: grid;
    gap: var(--space-3);
  }

  .rc-grid-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    border-radius: var(--radius-md);
    border: var(--border-width-thin) solid transparent;
    background: var(--bg-tertiary);
    color: var(--text-primary);
    cursor: default;
    transition: background-color var(--transition-fast);
  }

  .rc-grid-card:hover {
    background: var(--bg-hover);
  }

  .rc-grid-card.selected {
    background: var(--bg-selected);
    border-color: var(--accent-primary);
  }

  .rc-grid-thumb {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: var(--size-2xl);
  }

  .rc-grid-title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--text-primary);
    text-align: center;
    width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rc-grid-sub {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    text-align: center;
    width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
