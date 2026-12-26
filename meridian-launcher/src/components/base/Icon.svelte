<script lang="ts">
  import { getIconViewBox, icons } from '../../lib/icons';
  import { archipelagoIconService } from '../../services/icon/archipelagoIconService.svelte';

  let {
    name,
    size = 20,
    class: className = '',
    strokeWidth = 1.5,
  }: {
    name: string;
    size?: number;
    class?: string;
    strokeWidth?: number;
  } = $props();

  const builtInPath = $derived(icons[name]);
  const builtInViewBox = $derived(getIconViewBox(name));
  // Render bundled Nucleo UI icons synchronously to avoid flash-of-fallback;
  // only query Archipelago's local Icon API for unknown third-party icon names.
  const customSvg = $derived(builtInPath ? null : archipelagoIconService.getSvg(name));

  $effect(() => {
    if (import.meta.env.DEV && !builtInPath && !customSvg) {
      console.warn(`Icon: unrecognized icon name "${name}" — rendering a blank placeholder.`);
    }
  });
</script>

{#if builtInPath}
  <svg
    width={size}
    height={size}
    viewBox={builtInViewBox}
    fill="none"
    stroke="currentColor"
    stroke-width={strokeWidth}
    stroke-linecap="round"
    stroke-linejoin="round"
    class={className}
  >
    {@html builtInPath}
  </svg>
{:else if customSvg}
  <span
    class="archipelago-icon {className}"
    style="width: {size}px; height: {size}px; --nucleo-stroke-width: {strokeWidth};"
  >
    {@html customSvg}
  </span>
{:else}
  <span class="inline-block" style="width: {size}px; height: {size}px;"></span>
{/if}

<style>
  .archipelago-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: currentColor;
  }

  .archipelago-icon :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
