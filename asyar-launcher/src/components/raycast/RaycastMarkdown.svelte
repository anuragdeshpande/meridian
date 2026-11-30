<script lang="ts">
  import { marked } from 'marked';

  let { markdown = '' }: { markdown?: string } = $props();

  function sanitizeHtml(raw: string): string {
    if (!raw) return '';
    return raw
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
  }

  const renderedHtml = $derived.by(() => {
    if (!markdown) return '';
    try {
      const html = marked.parse(markdown, { async: false, gfm: true, breaks: true }) as string;
      return sanitizeHtml(html);
    } catch {
      return sanitizeHtml(markdown);
    }
  });
</script>

<div class="rc-markdown custom-scrollbar">
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html renderedHtml}
</div>

<style>
  .rc-markdown {
    color: var(--text-primary);
    font-size: var(--font-size-md);
    line-height: 1.55;
    overflow-y: auto;
    word-break: break-word;
  }

  .rc-markdown :global(h1),
  .rc-markdown :global(h2),
  .rc-markdown :global(h3) {
    color: var(--text-primary);
    font-weight: var(--font-weight-semibold);
    margin-top: var(--space-4);
    margin-bottom: var(--space-2);
    letter-spacing: var(--tracking-tight);
  }

  .rc-markdown :global(h1) {
    font-size: var(--font-size-xl);
  }

  .rc-markdown :global(h2) {
    font-size: var(--font-size-lg);
  }

  .rc-markdown :global(h3) {
    font-size: var(--font-size-base);
  }

  .rc-markdown :global(p) {
    margin-top: 0;
    margin-bottom: var(--space-3);
  }

  .rc-markdown :global(code) {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    background: var(--bg-tertiary);
    padding: var(--space-0-5) var(--space-1);
    border-radius: var(--radius-xs);
  }

  .rc-markdown :global(pre) {
    background: var(--bg-tertiary);
    padding: var(--space-4);
    border-radius: var(--radius-md);
    overflow-x: auto;
    margin-bottom: var(--space-4);
    border: var(--border-width-thin) solid var(--border-color);
  }

  .rc-markdown :global(pre code) {
    background: transparent;
    padding: 0;
  }

  .rc-markdown :global(ul),
  .rc-markdown :global(ol) {
    padding-left: var(--space-7);
    margin-bottom: var(--space-3);
  }

  .rc-markdown :global(a) {
    color: var(--accent-primary);
    text-decoration: underline;
  }

  .rc-markdown :global(blockquote) {
    border-left: 2px solid var(--border-color);
    padding-left: var(--space-4);
    color: var(--text-secondary);
    margin: var(--space-3) 0;
  }

  .rc-markdown :global(img) {
    max-width: 100%;
    border-radius: var(--radius-sm);
  }
</style>
