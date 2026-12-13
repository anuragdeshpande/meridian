<script lang="ts">
  import { untrack } from 'svelte';
  import ConfirmDialog from '../base/ConfirmDialog.svelte';
  import EmptyState from '../feedback/EmptyState.svelte';
  import LoadingState from '../feedback/LoadingState.svelte';
  import RaycastDetailView from './RaycastDetailView.svelte';
  import RaycastFormView from './RaycastFormView.svelte';
  import RaycastGridView from './RaycastGridView.svelte';
  import RaycastListView from './RaycastListView.svelte';
  import { getCallbackId, type SerializedVNode } from './types';
  import { actionService } from '../../services/action/actionService.svelte';
  import { viewManager } from '../../services/extension/viewManager.svelte';
  import { raycastExtensionService } from '../../services/raycast/raycastExtensionService.svelte';
  import { searchBarAccessoryService } from '../../services/search/searchBarAccessoryService.svelte';
  import { searchStores } from '../../services/search/stores/search.svelte';
  import type { ExtensionManifest } from 'meridian-sdk/contracts';

  let {
    extensionId,
    commandName,
    manifest,
  }: {
    extensionId: string;
    commandName: string;
    manifest?: ExtensionManifest | null;
  } = $props();

  $effect(() => {
    const ext = extensionId;
    const cmd = commandName;
    untrack(() => {
      void raycastExtensionService.startViewSession(ext, cmd);
    });
    return () => {
      actionService.clearActionsForExtension(ext);
      if (searchBarAccessoryService.active?.extensionId === ext) {
        searchBarAccessoryService.clear();
      }
      void raycastExtensionService.stopActiveSession();
    };
  });

  // Escape pops Raycast's internal navigation stack before leaving the extension view
  $effect(() => {
    const unregister = viewManager.registerEscapeInterceptor(() => {
      if (raycastExtensionService.stackDepth > 1) {
        void raycastExtensionService.popNavigation();
        return true;
      }
      return false;
    });
    return unregister;
  });

  const rootViewNode: SerializedVNode | null = $derived.by(() => {
    const tree = raycastExtensionService.tree;
    if (!tree.length) return null;
    const nav = tree[0];
    if (nav?.type === 'rc-navigation') {
      return nav.children[0] ?? null;
    }
    return nav ?? null;
  });

  // Sync navigationTitle / searchBarPlaceholder
  $effect(() => {
    const navTitle =
      raycastExtensionService.navigationTitle ??
      (typeof rootViewNode?.props?.navigationTitle === 'string'
        ? rootViewNode.props.navigationTitle
        : null);
    viewManager.activeViewSubtitle = navTitle ?? manifest?.name ?? null;
    return () => {
      viewManager.activeViewSubtitle = null;
    };
  });

  // Forward search query changes to active List/Grid onSearchTextChange callback
  let lastQuery = '';
  $effect(() => {
    const q = searchStores.query;
    if (q === lastQuery) return;
    lastQuery = q;
    const cb = rootViewNode ? getCallbackId(rootViewNode.props, 'onSearchTextChange') : null;
    if (cb) {
      void raycastExtensionService.dispatchEvent(cb, [q]);
    }
  });
</script>

<div class="rc-view-host">
  {#if raycastExtensionService.error}
    <EmptyState
      message="Failed to run Raycast extension"
      description={raycastExtensionService.error}
    />
  {:else if raycastExtensionService.isLoading && !rootViewNode}
    <LoadingState message="Starting {manifest?.name ?? extensionId}..." />
  {:else if rootViewNode?.type === 'rc-error'}
    <EmptyState
      message="Extension runtime error"
      description={typeof rootViewNode.props.message === 'string'
        ? rootViewNode.props.message
        : 'Unknown error'}
    />
  {:else if rootViewNode?.type === 'List'}
    <RaycastListView node={rootViewNode} {extensionId} {commandName} />
  {:else if rootViewNode?.type === 'Grid'}
    <RaycastGridView node={rootViewNode} {extensionId} {commandName} />
  {:else if rootViewNode?.type === 'Detail'}
    <RaycastDetailView node={rootViewNode} {extensionId} />
  {:else if rootViewNode?.type === 'Form'}
    <RaycastFormView node={rootViewNode} {extensionId} />
  {:else if rootViewNode}
    <EmptyState message="Unsupported Raycast view component" description={rootViewNode.type} />
  {:else}
    <LoadingState message="Rendering..." />
  {/if}
</div>

{#if raycastExtensionService.confirmDialog}
  {@const dlg = raycastExtensionService.confirmDialog}
  <ConfirmDialog
    isOpen={true}
    title={dlg.title}
    message={dlg.message ?? ''}
    confirmButtonText={dlg.primaryActionTitle}
    cancelButtonText={dlg.dismissActionTitle}
    variant={dlg.primaryActionStyle === 'destructive' ? 'danger' : 'default'}
    onconfirm={() => void raycastExtensionService.answerConfirm(true)}
    oncancel={() => void raycastExtensionService.answerConfirm(false)}
  />
{/if}

<style>
  .rc-view-host {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
