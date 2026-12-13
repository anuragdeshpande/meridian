<script lang="ts">
  import { untrack } from 'svelte';
  import { ActionContext } from 'meridian-sdk/contracts';
  import LoadingState from '../feedback/LoadingState.svelte';
  import RaycastMarkdown from './RaycastMarkdown.svelte';
  import RaycastMetadata from './RaycastMetadata.svelte';
  import { executeRaycastAction } from './actionExecutor';
  import {
    flattenActionPanel,
    getSlotNode,
    type FlattenedAction,
    type SerializedVNode,
  } from './types';
  import { actionService } from '../../services/action/actionService.svelte';

  let {
    node,
    extensionId,
  }: {
    node: SerializedVNode;
    extensionId: string;
  } = $props();

  const isLoading = $derived(Boolean(node.props.isLoading));
  const markdown = $derived(typeof node.props.markdown === 'string' ? node.props.markdown : '');
  const metadataNode = $derived(getSlotNode(node, 'metadata'));
  const actions: FlattenedAction[] = $derived(flattenActionPanel(getSlotNode(node, 'actions')));

  $effect(() => {
    const list = actions;
    untrack(() => {
      actionService.setContext(ActionContext.EXTENSION_VIEW, extensionId);
      actionService.clearActionsForExtension(extensionId);
      list.forEach((act, idx) => {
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
</script>

<div class="rc-detail-root">
  {#if isLoading && !markdown}
    <LoadingState message="Loading..." />
  {:else}
    <div class="rc-detail-main custom-scrollbar">
      <RaycastMarkdown {markdown} />
    </div>
    {#if metadataNode}
      <aside class="rc-detail-aside custom-scrollbar">
        <RaycastMetadata node={metadataNode} {extensionId} />
      </aside>
    {/if}
  {/if}
</div>

<style>
  .rc-detail-root {
    height: 100%;
    display: flex;
    overflow: hidden;
  }

  .rc-detail-main {
    flex: 1;
    min-width: 0;
    padding: var(--space-5);
    overflow-y: auto;
  }

  .rc-detail-aside {
    width: 260px;
    flex-shrink: 0;
    border-left: var(--border-width-thin) solid var(--border-color);
    overflow-y: auto;
  }
</style>
