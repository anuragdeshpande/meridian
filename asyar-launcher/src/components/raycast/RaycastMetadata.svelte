<script lang="ts">
  import Badge from '../base/Badge.svelte';
  import RaycastIcon from './RaycastIcon.svelte';
  import { getCallbackId, type SerializedVNode } from './types';
  import { raycastExtensionService } from '../../services/raycast/raycastExtensionService.svelte';
  import { openerService } from '../../services/opener/openerService';

  let {
    node,
    extensionId,
  }: {
    node: SerializedVNode;
    extensionId: string;
  } = $props();
</script>

<div class="rc-metadata custom-scrollbar">
  {#each node.children as child (child.id)}
    {#if child.type === 'Metadata.Separator'}
      <div class="rc-meta-sep"></div>
    {:else if child.type === 'Metadata.Label'}
      <div class="rc-meta-row">
        <span class="rc-meta-key">{child.props.title ?? ''}</span>
        <span class="rc-meta-val">
          {#if child.props.icon}
            <RaycastIcon icon={child.props.icon} {extensionId} size={14} />
          {/if}
          <span>{typeof child.props.text === 'string' ? child.props.text : ''}</span>
        </span>
      </div>
    {:else if child.type === 'Metadata.Link'}
      <div class="rc-meta-row">
        <span class="rc-meta-key">{child.props.title ?? ''}</span>
        <button
          type="button"
          class="rc-meta-link"
          onclick={() => {
            if (typeof child.props.target === 'string') {
              void openerService.open(extensionId, child.props.target);
            }
          }}
        >
          {child.props.text ?? child.props.target ?? ''}
        </button>
      </div>
    {:else if child.type === 'Metadata.TagList'}
      <div class="rc-meta-row rc-meta-row-wrap">
        <span class="rc-meta-key">{child.props.title ?? ''}</span>
        <div class="rc-meta-tags">
          {#each child.children as tag (tag.id)}
            {#if tag.type === 'Metadata.TagList.Item'}
              {@const cb = getCallbackId(tag.props, 'onAction')}
              {#if cb}
                <button
                  type="button"
                  class="rc-tag-btn"
                  onclick={() => raycastExtensionService.dispatchEvent(cb, [])}
                >
                  <Badge text={String(tag.props.text ?? '')} variant="default" />
                </button>
              {:else}
                <Badge text={String(tag.props.text ?? '')} variant="default" />
              {/if}
            {/if}
          {/each}
        </div>
      </div>
    {/if}
  {/each}
</div>

<style>
  .rc-metadata {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-4);
    overflow-y: auto;
    font-size: var(--font-size-sm);
  }

  .rc-meta-sep {
    height: 1px;
    background: var(--border-color);
    margin: var(--space-1) 0;
  }

  .rc-meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-1) 0;
  }

  .rc-meta-row-wrap {
    align-items: flex-start;
    flex-direction: column;
    gap: var(--space-2);
  }

  .rc-meta-key {
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .rc-meta-val {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-primary);
    text-align: right;
    word-break: break-word;
  }

  .rc-meta-link {
    background: transparent;
    border: none;
    padding: 0;
    color: var(--accent-primary);
    font-size: var(--font-size-sm);
    text-decoration: underline;
    cursor: default;
  }

  .rc-meta-tags {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .rc-tag-btn {
    background: transparent;
    border: none;
    padding: 0;
    cursor: default;
  }
</style>
