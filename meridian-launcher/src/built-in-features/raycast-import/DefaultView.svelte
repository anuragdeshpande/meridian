<script lang="ts">
  import {
    Button,
    Input,
    Toggle,
    EmptyState,
    LoadingState,
    Card,
    Icon,
    SegmentedControl,
    RaycastExtensionImporter,
  } from '../../components';
  import { raycastImportState as rcImport } from './raycastImportState.svelte';
  import { portalPickPath, setFocusLock } from '../../lib/ipc/commands';
  import { logService } from '../../services/log/logService';
  import { actionService } from '../../services/action/actionService.svelte';
  import { ActionContext } from 'meridian-sdk/contracts';
  import { viewManager } from '../../services/extension/viewManager.svelte';
  import { t } from '../../services/i18n';

  let importMode = $state<'extensions' | 'config'>('extensions');

  async function pickFile() {
    // The native file dialog steals window focus; without a lock the
    // launcher's hide-on-blur (panel resign-key on macOS, window blur
    // elsewhere) closes it right under the dialog. Same pattern as
    // CreateExtensionView's handleBrowse.
    await setFocusLock(true);
    try {
      const selected = await portalPickPath('raycast');
      if (typeof selected === 'string') {
        await rcImport.chooseFile(selected);
      }
    } catch (e) {
      logService.error(`Raycast import: file dialog error: ${e}`);
    } finally {
      await setFocusLock(false);
    }
  }

  function fileName(path: string): string {
    return path.split(/[\\/]/).pop() ?? path;
  }

  const categories = $derived([
    {
      key: 'snippets' as const,
      label: t('features.raycast_import.category_snippets'),
      count: rcImport.bundle?.snippets.length ?? 0,
      hint: t('features.raycast_import.category_snippets_hint'),
    },
    {
      key: 'portals' as const,
      label: t('features.raycast_import.category_portals'),
      count: rcImport.bundle?.portals.length ?? 0,
      hint: t('features.raycast_import.category_portals_hint'),
    },
    {
      key: 'shortcuts' as const,
      label: t('features.raycast_import.category_shortcuts'),
      count: rcImport.bundle?.shortcuts.length ?? 0,
      hint: t('features.raycast_import.category_shortcuts_hint'),
    },
    {
      key: 'aliases' as const,
      label: t('features.raycast_import.category_aliases'),
      count: rcImport.bundle?.aliases.length ?? 0,
      hint: t('features.raycast_import.category_aliases_hint'),
    },
  ]);

  const anyCategorySelected = $derived(
    rcImport.selection.snippets ||
      rcImport.selection.portals ||
      rcImport.selection.shortcuts ||
      rcImport.selection.aliases,
  );

  $effect(() => {
    const unregisterEscape = viewManager.registerEscapeInterceptor(() => {
      if (rcImport.phase === 'password' || rcImport.phase === 'preview') {
        rcImport.reset();
        return true;
      }
      if (rcImport.phase === 'error') {
        rcImport.backToPreview();
        return true;
      }
      return false;
    });
    return unregisterEscape;
  });

  $effect(() => {
    const phase = rcImport.phase;
    const bundle = rcImport.bundle;
    const summary = rcImport.summary;

    if (phase === 'importing') {
      actionService.unregisterAction('raycast-import:primary');
      actionService.unregisterAction('raycast-import:start-over');
      return;
    }

    const primaryConfig =
      phase === 'pick'
        ? {
            label: t('features.raycast_import.ui.choose_file'),
            icon: '📁',
            disabled: rcImport.parsing,
            execute: () => pickFile(),
          }
        : phase === 'password'
          ? {
              label: t('features.raycast_import.ui.unlock'),
              icon: '🔓',
              disabled: !rcImport.password || rcImport.parsing,
              execute: () => rcImport.submitPassword(),
            }
          : phase === 'preview' && bundle
            ? {
                label: t('common.import'),
                icon: '📥',
                disabled: !anyCategorySelected,
                execute: () => rcImport.runImport(),
              }
            : phase === 'error'
              ? {
                  label: t('features.raycast_import.ui.back_preview'),
                  icon: '↩️',
                  disabled: false,
                  execute: async () => {
                    rcImport.backToPreview();
                  },
                }
              : phase === 'done' && summary
                ? {
                    label: t('features.raycast_import.ui.import_another'),
                    icon: '📁',
                    disabled: false,
                    execute: async () => {
                      rcImport.reset();
                    },
                  }
                : null;

    if (primaryConfig) {
      const isModEnterPhase = phase === 'password' || phase === 'preview';
      actionService.registerAction({
        id: 'raycast-import:primary',
        ...primaryConfig,
        shortcut: isModEnterPhase ? 'Mod+Enter' : 'Enter',
        primary: true,
        category: t('categories.extension'),
        extensionId: 'raycast-import',
        context: ActionContext.EXTENSION_VIEW,
      });
    } else {
      actionService.unregisterAction('raycast-import:primary');
    }

    if (phase === 'password' || (phase === 'preview' && bundle) || phase === 'error') {
      const isErrorPhase = phase === 'error';
      actionService.registerAction({
        id: 'raycast-import:start-over',
        label: isErrorPhase ? t('features.raycast_import.ui.start_over') : t('common.back'),
        icon: isErrorPhase ? '🔄' : '↩️',
        category: t('categories.extension'),
        extensionId: 'raycast-import',
        context: ActionContext.EXTENSION_VIEW,
        execute: async () => {
          rcImport.reset();
        },
      });
    } else {
      actionService.unregisterAction('raycast-import:start-over');
    }

    return () => {
      actionService.unregisterAction('raycast-import:primary');
      actionService.unregisterAction('raycast-import:start-over');
    };
  });
</script>

<div class="raycast-import-view">
  <div class="import-tabs">
    <SegmentedControl
      bind:value={importMode}
      options={[
        { value: 'extensions', label: 'Installed Extensions' },
        { value: 'config', label: 'Settings & Snippets (.rayconfig)' },
      ]}
    />
  </div>
  {#if importMode === 'extensions'}
    <div class="import-body">
      <RaycastExtensionImporter compact={true} />
    </div>
  {:else}
    <div class="import-body custom-scrollbar">
      {#if rcImport.phase === 'pick'}
        <EmptyState
          message={t('features.raycast_import.import_title')}
          description={t('features.raycast_import.import_description')}
        >
          {#snippet icon()}
            <Icon name="download" size={28} />
          {/snippet}
          <Button class="btn-primary" onclick={pickFile} disabled={rcImport.parsing}>
            {t('features.raycast_import.ui.choose_file')}
          </Button>
          {#if rcImport.parseError}
            <p class="text-caption password-error">{rcImport.parseError}</p>
          {/if}
        </EmptyState>
      {:else if rcImport.phase === 'password'}
        <form
          class="import-step"
          onsubmit={(e) => {
            e.preventDefault();
            void rcImport.submitPassword();
          }}
        >
          <p class="text-title">{t('features.raycast_import.ui.protected')}</p>
          <p class="text-caption">
            Enter the password you set in Raycast when exporting
            {#if rcImport.filePath}“{fileName(rcImport.filePath)}”{/if}.
          </p>
          <Input
            textIntent="exact"
            type="password"
            placeholder={t('features.raycast_import.ui.password_placeholder')}
            bind:value={rcImport.password}
          />
          {#if rcImport.passwordError}
            <p class="text-caption password-error">
              {t('features.raycast_import.ui.wrong_password')}
            </p>
          {/if}
        </form>
      {:else if rcImport.phase === 'preview' && rcImport.bundle}
        <div class="import-step">
          <p class="text-title">
            Found in {rcImport.filePath ? fileName(rcImport.filePath) : 'export'}
          </p>
          <Card>
            {#each categories as category (category.key)}
              <div class="category-row">
                <div class="category-text">
                  <span class="text-body">{category.label}</span>
                  <span class="text-caption">{category.hint}</span>
                </div>
                <span class="category-count text-subtitle">{category.count}</span>
                <Toggle
                  bind:checked={rcImport.selection[category.key]}
                  disabled={category.count === 0}
                />
              </div>
            {/each}
          </Card>
          {#if rcImport.bundle.skipped.hotkeys > 0 || rcImport.bundle.skipped.aliases > 0}
            <p class="text-caption">
              Not importable:
              {#if rcImport.bundle.skipped.hotkeys > 0}
                {rcImport.bundle.skipped.hotkeys} hotkey{rcImport.bundle.skipped.hotkeys === 1
                  ? ''
                  : 's'}
                bound to Raycast commands or missing apps{/if}{#if rcImport.bundle.skipped.hotkeys > 0 && rcImport.bundle.skipped.aliases > 0},
              {/if}
              {#if rcImport.bundle.skipped.aliases > 0}
                {rcImport.bundle.skipped.aliases} alias{rcImport.bundle.skipped.aliases === 1
                  ? ''
                  : 'es'}
                bound to Raycast commands, missing apps, or with characters Meridian can't use{/if}.
            </p>
          {/if}
        </div>
      {:else if rcImport.phase === 'importing'}
        <LoadingState message={t('features.raycast_import.ui.importing')} />
      {:else if rcImport.phase === 'error'}
        <div class="import-step">
          <p class="text-title">{t('features.raycast_import.ui.failed')}</p>
          <p class="text-caption password-error">{rcImport.errorMessage}</p>
        </div>
      {:else if rcImport.phase === 'done' && rcImport.summary}
        <EmptyState
          message={t('features.raycast_import.import_complete')}
          description={t('features.raycast_import.import_complete_description')}
        >
          {#snippet icon()}
            <Icon name="download" size={28} />
          {/snippet}
          <div class="summary-rows">
            <span class="text-body"
              >Snippets: {rcImport.summary.snippets.added} added, {rcImport.summary.snippets
                .skipped} skipped</span
            >
            <span class="text-body"
              >Portals: {rcImport.summary.portals.added} added, {rcImport.summary.portals.skipped} skipped</span
            >
            <span class="text-body"
              >Shortcuts: {rcImport.summary.shortcuts.added} added, {rcImport.summary.shortcuts
                .skipped} skipped</span
            >
            <span class="text-body"
              >Aliases: {rcImport.summary.aliases.added} added, {rcImport.summary.aliases.skipped} skipped</span
            >
          </div>
          <Button class="btn-primary" onclick={() => rcImport.reset()}
            >{t('features.raycast_import.ui.import_another')}</Button
          >
        </EmptyState>
      {/if}
    </div>
  {/if}
</div>

<style>
  .raycast-import-view {
    height: 100%;
    display: flex;
    flex-direction: column;
  }

  .import-tabs {
    padding: var(--space-3) var(--space-6) 0;
    display: flex;
    justify-content: center;
  }

  .import-body {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-6);
  }

  .import-step {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    max-width: 32rem;
    margin: 0 auto;
  }

  .category-row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) 0;
  }

  .category-row + .category-row {
    border-top: 1px solid var(--separator);
  }

  .category-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .category-count {
    min-width: var(--size-lg);
    text-align: right;
  }

  .password-error {
    color: var(--accent-danger);
  }

  .summary-rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-bottom: var(--space-4);
  }
</style>
