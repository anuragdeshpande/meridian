<script lang="ts">
  import { onMount } from 'svelte';
  import Badge from '../base/Badge.svelte';
  import Button from '../base/Button.svelte';
  import Checkbox from '../base/Checkbox.svelte';
  import Input from '../base/Input.svelte';
  import Toggle from '../base/Toggle.svelte';
  import EmptyState from '../feedback/EmptyState.svelte';
  import LoadingState from '../feedback/LoadingState.svelte';
  import { portalPickPath, setFocusLock } from '../../lib/ipc/commands';
  import {
    raycastDeeplinkStatus,
    raycastImportAllInstalledExtensions,
    raycastImportExtensions,
    raycastRuntimeStatus,
    raycastScanInstalledExtensions,
    raycastSetDeeplinkEnabled,
    type RaycastDeeplinkStatus,
    type RaycastDetectedExtension,
    type RaycastImportSummary,
    type RaycastRuntimeStatus,
  } from '../../lib/ipc/raycastExtensionCommands';
  import extensionManager from '../../services/extension/extensionManager.svelte';
  import { t } from '../../services/i18n';
  import { logService } from '../../services/log/logService';

  let {
    compact = false,
  }: {
    compact?: boolean;
  } = $props();

  let detected = $state<RaycastDetectedExtension[]>([]);
  let selectedPaths = $state<Record<string, boolean>>({});
  let runtime = $state<RaycastRuntimeStatus | null>(null);
  let filterQuery = $state('');
  let scanning = $state(true);
  let importing = $state(false);
  let summary = $state<RaycastImportSummary | null>(null);
  let errorMsg = $state<string | null>(null);
  let deeplinkStatus = $state<RaycastDeeplinkStatus | null>(null);
  let togglingDeeplink = $state(false);
  const deeplinkEnabled = $derived(Boolean(deeplinkStatus?.enabled));

  const filtered = $derived.by(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return detected;
    return detected.filter(
      (ext) =>
        ext.title.toLowerCase().includes(q) ||
        ext.name.toLowerCase().includes(q) ||
        ext.author.toLowerCase().includes(q),
    );
  });

  const selectedCount = $derived(detected.filter((ext) => selectedPaths[ext.sourcePath]).length);

  const importedCount = $derived(detected.filter((ext) => ext.alreadyImported).length);

  async function scan() {
    scanning = true;
    errorMsg = null;
    try {
      const [list, rt, dl] = await Promise.all([
        raycastScanInstalledExtensions(),
        raycastRuntimeStatus(),
        raycastDeeplinkStatus(),
      ]);
      detected = list ?? [];
      runtime = rt ?? null;
      deeplinkStatus = dl ?? null;
      const nextSel: Record<string, boolean> = {};
      for (const ext of detected) {
        if (!ext.alreadyImported) {
          nextSel[ext.sourcePath] = true;
        }
      }
      selectedPaths = nextSel;
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e);
    } finally {
      scanning = false;
    }
  }

  async function importAll() {
    importing = true;
    errorMsg = null;
    try {
      summary = await raycastImportAllInstalledExtensions();
      await extensionManager.reloadExtensions();
      await scan();
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e);
    } finally {
      importing = false;
    }
  }

  async function importSelected() {
    const paths = detected
      .filter((ext) => selectedPaths[ext.sourcePath])
      .map((ext) => ext.sourcePath);
    if (paths.length === 0) return;
    importing = true;
    errorMsg = null;
    try {
      summary = await raycastImportExtensions(paths);
      await extensionManager.reloadExtensions();
      await scan();
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e);
    } finally {
      importing = false;
    }
  }

  async function pickFolder() {
    await setFocusLock(true);
    try {
      const selected = await portalPickPath('folder');
      if (typeof selected === 'string' && selected) {
        importing = true;
        errorMsg = null;
        summary = await raycastImportExtensions([selected]);
        await extensionManager.reloadExtensions();
        await scan();
      }
    } catch (e) {
      logService.error(`Raycast folder import failed: ${e}`);
      errorMsg = e instanceof Error ? e.message : String(e);
    } finally {
      importing = false;
      await setFocusLock(false);
    }
  }

  function toggleAll() {
    const allSelected = filtered.length > 0 && filtered.every((e) => selectedPaths[e.sourcePath]);
    const next = { ...selectedPaths };
    for (const ext of filtered) {
      next[ext.sourcePath] = !allSelected;
    }
    selectedPaths = next;
  }

  async function handleToggleDeeplink(e: Event) {
    const input = e.currentTarget as HTMLInputElement | null;
    const nextEnabled = input ? input.checked : !deeplinkEnabled;
    togglingDeeplink = true;
    errorMsg = null;
    try {
      const updated = await raycastSetDeeplinkEnabled(nextEnabled);
      if (updated) {
        deeplinkStatus = updated;
      } else {
        if (input) input.checked = deeplinkEnabled;
        errorMsg = t('features.raycast_import.extensions.deeplink_error');
      }
    } catch (err) {
      if (input) input.checked = deeplinkEnabled;
      errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      togglingDeeplink = false;
    }
  }

  onMount(() => {
    void scan();
  });
</script>

<div class="rc-importer" class:compact>
  <div class="rc-importer-head">
    <div class="rc-importer-meta">
      <div class="rc-importer-title-row">
        <h3 class="rc-importer-title">{t('features.raycast_import.extensions.title')}</h3>
        {#if runtime}
          <Badge
            text={runtime.runtimeAvailable
              ? `Runtime: ${runtime.runtimeKind ?? 'node'}`
              : 'No Node.js/Bun runtime'}
            variant={runtime.runtimeAvailable ? 'success' : 'warning'}
          />
        {/if}
      </div>
      <p class="rc-importer-desc">
        {t('features.raycast_import.extensions.description')}
        {#if detected.length > 0}
          Found {detected.length} installed ({importedCount} already imported).
        {/if}
      </p>
    </div>

    <div class="rc-importer-actions">
      <Button onclick={() => void pickFolder()} disabled={importing}>
        {t('features.raycast_import.extensions.import_folder')}
      </Button>
      {#if selectedCount > 0}
        <Button onclick={() => void importSelected()} disabled={importing}>
          {t('features.raycast_import.extensions.import_selected', { count: selectedCount })}
        </Button>
      {/if}
      <Button
        variant="primary"
        onclick={() => void importAll()}
        disabled={importing || detected.length === 0}
      >
        {importing
          ? t('features.raycast_import.ui.importing')
          : t('features.raycast_import.extensions.import_all', { count: detected.length })}
      </Button>
    </div>
  </div>

  <div class="rc-deeplink-card">
    <div class="rc-deeplink-row">
      <div class="rc-deeplink-text">
        <label class="rc-deeplink-title" for="rc-deeplink-toggle">
          {t('features.raycast_import.extensions.deeplink_title')}
        </label>
        <p class="rc-deeplink-desc">
          {t('features.raycast_import.extensions.deeplink_description')}
        </p>
      </div>
      <Toggle
        id="rc-deeplink-toggle"
        checked={deeplinkEnabled}
        disabled={togglingDeeplink}
        title={t('features.raycast_import.extensions.deeplink_title')}
        onchange={handleToggleDeeplink}
      />
    </div>
    {#if deeplinkEnabled}
      <div class="rc-banner-warn" role="alert">
        {deeplinkStatus?.raycastInstalled
          ? t('features.raycast_import.extensions.deeplink_warning_raycast_installed')
          : t('features.raycast_import.extensions.deeplink_warning_general')}
      </div>
    {/if}
  </div>

  {#if errorMsg}
    <div class="rc-banner-err">{errorMsg}</div>
  {/if}

  {#if summary}
    <div class="rc-banner-ok">
      Imported {summary.imported.length} extension{summary.imported.length === 1 ? '' : 's'}.
      {#if summary.failed.length > 0}
        {summary.failed.length} failed ({summary.failed[0].name}: {summary.failed[0].error}).
      {/if}
    </div>
  {/if}

  {#if scanning}
    <LoadingState message={t('features.raycast_import.extensions.scanning')} />
  {:else if detected.length === 0}
    <EmptyState
      message={t('features.raycast_import.extensions.empty_title')}
      description={t('features.raycast_import.extensions.empty_description')}
    />
  {:else}
    <div class="rc-toolbar">
      <Input
        bind:value={filterQuery}
        placeholder={t('features.raycast_import.extensions.filter_placeholder')}
      />
      <Button onclick={toggleAll}>
        {filtered.every((e) => selectedPaths[e.sourcePath])
          ? t('features.raycast_import.extensions.deselect_all')
          : t('features.raycast_import.extensions.select_all')}
      </Button>
    </div>

    <div class="rc-ext-list custom-scrollbar">
      {#each filtered as ext (ext.id)}
        <label class="rc-ext-row">
          <Checkbox
            checked={Boolean(selectedPaths[ext.sourcePath])}
            onchange={(checked) => {
              selectedPaths = { ...selectedPaths, [ext.sourcePath]: checked };
            }}
          />
          <div class="rc-ext-info">
            <div class="rc-ext-name-row">
              <span class="rc-ext-title">{ext.title}</span>
              <span class="rc-ext-author">by {ext.author}</span>
              {#if ext.alreadyImported}
                <Badge
                  text={t('features.raycast_import.extensions.badge_imported')}
                  variant="success"
                />
              {/if}
            </div>
            <div class="rc-ext-sub">
              {ext.commandCount} command{ext.commandCount === 1 ? '' : 's'}
              {#if ext.menuBarCount > 0}
                · {ext.menuBarCount} menu-bar
              {/if}
              {#if ext.description}
                · {ext.description}
              {/if}
            </div>
          </div>
        </label>
      {/each}
    </div>
  {/if}
</div>

<style>
  .rc-importer {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
  }

  .rc-importer.compact {
    height: 100%;
    padding: var(--space-4);
  }

  .rc-importer-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
    flex-wrap: wrap;
  }

  .rc-importer-meta {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    flex: 1;
  }

  .rc-importer-title-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .rc-importer-title {
    margin: 0;
    font-size: var(--font-size-base);
    font-weight: var(--font-weight-semibold);
    color: var(--text-primary);
  }

  .rc-importer-desc {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .rc-importer-actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: wrap;
  }

  .rc-toolbar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .rc-ext-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    max-height: 260px;
    overflow-y: auto;
    border: var(--border-width-thin) solid var(--border-color);
    border-radius: var(--radius-md);
    padding: var(--space-2);
  }

  .rc-importer.compact .rc-ext-list {
    max-height: none;
    flex: 1;
  }

  .rc-ext-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    cursor: default;
  }

  .rc-ext-row:hover {
    background: var(--bg-hover);
  }

  .rc-ext-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .rc-ext-name-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .rc-ext-title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--text-primary);
    white-space: nowrap;
  }

  .rc-ext-author {
    font-size: var(--font-size-xs);
    color: var(--text-tertiary);
    white-space: nowrap;
  }

  .rc-ext-sub {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rc-banner-err {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--accent-danger-fill);
    color: var(--text-on-accent);
    font-size: var(--font-size-xs);
  }

  .rc-banner-warn {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--accent-warning) 14%, transparent);
    color: var(--text-primary);
    font-size: var(--font-size-xs);
    line-height: 1.4;
    border: var(--border-width-thin) solid var(--accent-warning);
  }

  .rc-deeplink-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
    border: var(--border-width-thin) solid var(--border-color);
  }

  .rc-deeplink-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .rc-deeplink-text {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    min-width: 0;
  }

  .rc-deeplink-title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--text-primary);
    cursor: default;
  }

  .rc-deeplink-desc {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .rc-banner-ok {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: var(--font-size-xs);
    border: var(--border-width-thin) solid var(--border-color);
  }
</style>
