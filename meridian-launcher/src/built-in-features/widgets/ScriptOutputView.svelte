<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Badge, Button, Card, EmptyState, Icon, IconBox } from '../../components';
  import { scriptOutputState } from '../../services/scripts/scriptOutputState.svelte';
  import { viewManager } from '../../services/extension/viewManager.svelte';
  import { t } from '../../services/i18n';

  const statusBadge = $derived.by(() => {
    switch (scriptOutputState.status) {
      case 'running':
        return { text: 'Running…', variant: 'info' as const };
      case 'success':
        return { text: 'Exit 0', variant: 'success' as const };
      case 'timedOut':
        return { text: 'Timed Out', variant: 'warning' as const };
      case 'error':
        return {
          text:
            scriptOutputState.exitCode !== null ? `Exit ${scriptOutputState.exitCode}` : 'Failed',
          variant: 'danger' as const,
        };
      default:
        return { text: 'Ready', variant: 'default' as const };
    }
  });

  const modeLabel = $derived(
    scriptOutputState.kind === 'inlineShell' ? 'Inline Shell' : 'Full Output',
  );

  let publishedLabel: string | null = null;
  $effect(() => {
    publishedLabel = 'Re-run Command';
    viewManager.activeViewPrimaryActionLabel = publishedLabel;
  });

  onDestroy(() => {
    if (viewManager.activeViewPrimaryActionLabel === publishedLabel) {
      viewManager.activeViewPrimaryActionLabel = null;
    }
  });
</script>

<div class="h-full flex flex-col p-6 gap-4 overflow-hidden">
  <div class="flex items-center gap-4 shrink-0">
    <IconBox size="md">
      {#snippet content()}
        <Icon name="terminal" size={20} />
      {/snippet}
    </IconBox>
    <div class="min-w-0 flex-1">
      <div class="text-page-title truncate">{scriptOutputState.title || 'Script Output'}</div>
      <div class="text-caption text-mono truncate">{scriptOutputState.commandDisplay}</div>
    </div>
    <Badge text={modeLabel} variant="default" />
    <Badge text={statusBadge.text} variant={statusBadge.variant} />
    {#if scriptOutputState.durationMs !== null}
      <span class="text-caption text-mono text-[var(--text-secondary)]">
        {scriptOutputState.durationMs}ms
      </span>
    {/if}
  </div>

  <div class="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3">
    {#if scriptOutputState.status === 'running' && !scriptOutputState.hasOutput}
      <EmptyState message="Running command…" description={scriptOutputState.commandDisplay} />
    {:else if scriptOutputState.errorMessage}
      <Card title="Execution Error">
        <pre class="output-pre output-err">{scriptOutputState.errorMessage}</pre>
      </Card>
    {:else}
      {#if scriptOutputState.stdout}
        <Card title="Output">
          <pre class="output-pre">{scriptOutputState.stdout}</pre>
        </Card>
      {/if}
      {#if scriptOutputState.stderr}
        <Card title="Stderr">
          <pre class="output-pre output-err">{scriptOutputState.stderr}</pre>
        </Card>
      {/if}
      {#if !scriptOutputState.hasOutput}
        <EmptyState
          message="Command completed with no output"
          description={`Exit status ${scriptOutputState.exitCode ?? 0}`}
        />
      {/if}
    {/if}
  </div>

  <div
    class="flex items-center justify-end gap-2 shrink-0 pt-2 border-t border-[var(--border-color)]"
  >
    <Button onclick={() => scriptOutputState.copyOutput()} disabled={!scriptOutputState.hasOutput}>
      {t('features.scripts.act.copy_output')}
    </Button>
    <Button onclick={() => scriptOutputState.openInTerminal()}>
      {t('features.scripts.act.open_in_terminal')}
    </Button>
    <Button
      onclick={() => scriptOutputState.rerun()}
      disabled={scriptOutputState.status === 'running'}
    >
      {t('features.scripts.act.rerun')}
    </Button>
  </div>
</div>

<style>
  .output-pre {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    line-height: 1.5;
    color: var(--text-primary);
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }

  .output-err {
    color: var(--accent-danger);
  }
</style>
