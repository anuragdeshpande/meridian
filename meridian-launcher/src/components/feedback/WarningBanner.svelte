<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../base/Icon.svelte';

  let {
    children,
    actions,
  }: {
    children: Snippet;
    actions?: Snippet;
  } = $props();
</script>

<div class="warning-banner">
  <div class="banner-icon"><Icon name="alert-triangle" size={16} /></div>
  <div class="banner-content">
    {@render children()}
    {#if actions}
      <div class="banner-actions">
        {@render actions()}
      </div>
    {/if}
  </div>
</div>

<style>
  .warning-banner {
    display: flex;
    gap: var(--space-5);
    padding: var(--space-5);
    background: color-mix(in srgb, var(--accent-warning) 10%, transparent);
    border: 1px solid var(--accent-warning);
    border-radius: var(--radius-md);
    align-items: flex-start;
  }

  .banner-icon {
    display: inline-flex;
    align-items: center;
    color: var(--accent-warning);
    margin-top: var(--space-0-5);
    flex-shrink: 0;
  }

  .banner-content {
    flex: 1;
    min-width: 0;
  }

  .banner-actions {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-4);
    flex-wrap: wrap;
  }
</style>
