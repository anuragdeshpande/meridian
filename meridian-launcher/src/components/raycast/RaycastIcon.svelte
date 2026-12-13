<script lang="ts">
  import Icon from '../base/Icon.svelte';
  import { normalizeHostImageUrl } from '../../lib/icon';

  let {
    icon,
    extensionId,
    size = 16,
  }: {
    icon: unknown;
    extensionId: string;
    size?: number;
  } = $props();

  const ICON_GLYPH_MAP: Array<[RegExp, string]> = [
    [/magnifying-glass|search/i, 'search'],
    [/clipboard|copy/i, 'copy'],
    [/globe|link|url|browser/i, 'globe'],
    [/folder/i, 'folder'],
    [/document|text|note|snippet/i, 'file-text'],
    [/trash|delete/i, 'trash'],
    [/plus|add/i, 'plus'],
    [/minus/i, 'minus'],
    [/check/i, 'check'],
    [/xmark|x-mark|close|cancel/i, 'x'],
    [/cog|gear|settings|wrench/i, 'settings'],
    [/star/i, 'star'],
    [/heart/i, 'heart'],
    [/clock|watch|stopwatch|hourglass/i, 'clock'],
    [/calendar/i, 'calendar'],
    [/terminal|code/i, 'terminal'],
    [/arrow-clockwise|refresh|redo|rotate/i, 'refresh'],
    [/arrow-right/i, 'arrow-right'],
    [/arrow-left/i, 'arrow-left'],
    [/arrow-up/i, 'arrow-up'],
    [/arrow-down/i, 'arrow-down'],
    [/chevron-right/i, 'chevron-right'],
    [/chevron-left/i, 'chevron-left'],
    [/chevron-down/i, 'chevron-down'],
    [/chevron-up/i, 'chevron-up'],
    [/download/i, 'download'],
    [/upload/i, 'upload'],
    [/eye/i, 'eye'],
    [/lock/i, 'lock'],
    [/key/i, 'key'],
    [/person|people/i, 'user'],
    [/warning|exclamation|important/i, 'alert-triangle'],
    [/info|question/i, 'info'],
    [/play/i, 'play'],
    [/pause/i, 'pause'],
    [/stop/i, 'square'],
    [/pencil|edit/i, 'edit'],
    [/tag/i, 'tag'],
    [/bolt|rocket|stars|wand/i, 'zap'],
    [/speaker|music/i, 'volume-2'],
    [/wifi|network/i, 'wifi'],
  ];

  function extractSource(val: unknown): { src: string; mask?: string; tint?: string } | null {
    if (!val) return null;
    if (typeof val === 'string') {
      return { src: val };
    }
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      const mask = typeof obj.mask === 'string' ? obj.mask : undefined;
      const tint = typeof obj.tintColor === 'string' ? obj.tintColor : undefined;
      if ('source' in obj) {
        const inner = extractSource(obj.source);
        return inner
          ? { src: inner.src, mask: mask ?? inner.mask, tint: tint ?? inner.tint }
          : null;
      }
      if (typeof obj.dark === 'string' || typeof obj.light === 'string') {
        const picked = (obj.dark as string) ?? (obj.light as string);
        return { src: picked, mask, tint };
      }
    }
    return null;
  }

  function resolveUrl(src: string): string | null {
    if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:image/')) {
      return src;
    }
    if (src.startsWith('meridian-extension://')) {
      return normalizeHostImageUrl(src);
    }
    // Extensions running from Raycast's source dirs sometimes pass external absolute OS paths;
    // avoid rewriting them into nonexistent extension asset URLs.
    if (src.startsWith('/') || /^[A-Za-z]:[\\/]/.test(src)) {
      return null;
    }
    if (/\.(png|svg|jpe?g|webp|gif|ico)$/i.test(src)) {
      const clean = src.replace(/^\/+/, '');
      const rel = clean.startsWith('assets/') ? clean : `assets/${clean}`;
      return normalizeHostImageUrl(`meridian-extension://${extensionId}/${rel}`);
    }
    return null;
  }

  function mapRaycastIconToGlyph(src: string): string | null {
    if (!src.endsWith('-16') && !src.includes('-')) return null;
    for (const [re, glyph] of ICON_GLYPH_MAP) {
      if (re.test(src)) return glyph;
    }
    return 'circle';
  }

  function isLikelyEmoji(str: string): boolean {
    return str.length > 0 && str.length <= 8 && !/[a-zA-Z0-9_./\\:-]/.test(str);
  }

  const resolved = $derived.by(() => {
    const extracted = extractSource(icon);
    if (!extracted) return null;
    const url = resolveUrl(extracted.src);
    if (url) {
      return { kind: 'img' as const, url, circle: extracted.mask === 'circle' };
    }
    if (isLikelyEmoji(extracted.src)) {
      return { kind: 'emoji' as const, value: extracted.src };
    }
    const glyph = mapRaycastIconToGlyph(extracted.src);
    if (glyph) {
      return { kind: 'glyph' as const, name: glyph };
    }
    return { kind: 'glyph' as const, name: 'sparkles' };
  });

  let imgFailed = $state(false);
  $effect(() => {
    void (resolved?.kind === 'img' ? resolved.url : null);
    imgFailed = false;
  });
</script>

{#if resolved}
  {#if resolved.kind === 'img' && !imgFailed}
    <img
      src={resolved.url}
      alt=""
      class="rc-icon-img"
      class:rc-icon-circle={resolved.circle}
      style:width="{size}px"
      style:height="{size}px"
      onerror={() => {
        imgFailed = true;
      }}
    />
  {:else if resolved.kind === 'img'}
    <Icon name="sparkles" {size} />
  {:else if resolved.kind === 'emoji'}
    <span class="rc-icon-emoji" style:font-size="{Math.max(12, size - 2)}px">{resolved.value}</span>
  {:else}
    <Icon name={resolved.name} {size} />
  {/if}
{/if}

<style>
  .rc-icon-img {
    object-fit: contain;
    flex-shrink: 0;
    border-radius: var(--radius-xs);
  }

  .rc-icon-circle {
    border-radius: var(--radius-full);
    object-fit: cover;
  }

  .rc-icon-emoji {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    flex-shrink: 0;
  }
</style>
