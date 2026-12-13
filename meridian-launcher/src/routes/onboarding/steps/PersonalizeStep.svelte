<script lang="ts">
  import { onMount } from 'svelte';
  import { emit } from '@tauri-apps/api/event';
  import { Input, Toggle } from '../../../components';
  import {
    detectExistingLaunchers,
    importFromAsyar,
    portalPickPath,
    type AsyarImportReport,
    type ExistingLaunchersStatus,
  } from '../../../lib/ipc/commands';
  import { settingsService } from '../../../services/settings/settingsService.svelte';
  import { portalStore } from '../../../built-in-features/portals/portalStore.svelte';
  import { syncAllPortalsToIndex } from '../../../built-in-features/portals/portalLifecycle';
  import { RaycastImportState } from '../../../built-in-features/raycast-import/raycastImportState.svelte';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { advanceStep } from '../stepLogic';
  import { t } from '../../../services/i18n';

  let theme = $state<'dark' | 'light' | 'system'>(
    settingsService.currentSettings.appearance.theme ?? 'dark',
  );
  let launchView = $state<'default' | 'compact'>(
    settingsService.currentSettings.appearance.launchView ?? 'default',
  );
  let scopedSearch = $state<boolean>(
    settingsService.currentSettings.search.enableScopedSearch ?? true,
  );
  let startAtLogin = $state<boolean>(settingsService.currentSettings.general.startAtLogin ?? false);

  let detected = $state<ExistingLaunchersStatus | null>(null);
  let asyarImporting = $state(false);
  let asyarReport = $state<AsyarImportReport | null>(null);

  const rcImport = new RaycastImportState();

  onMount(async () => {
    try {
      detected = await detectExistingLaunchers();
    } catch {
      detected = null;
    }
  });

  $effect(() => {
    onboardingNav.set({
      showBack: true,
      showSkip: false,
      primaryLabel: t('onboarding.continue'),
      onPrimary: advanceStep,
    });
  });

  async function selectTheme(next: 'dark' | 'light' | 'system') {
    theme = next;
    await settingsService.updateSettings('appearance', { theme: next });
  }

  async function selectLaunchView(next: 'default' | 'compact') {
    launchView = next;
    await settingsService.updateSettings('appearance', { launchView: next });
    await emit('meridian:launch-view-changed', { launchView: next }).catch(() => {});
  }

  async function toggleScopedSearch() {
    const next = !scopedSearch;
    scopedSearch = next;
    await settingsService.updateSettings('search', { enableScopedSearch: next });
  }

  async function toggleStartAtLogin() {
    const next = !startAtLogin;
    startAtLogin = next;
    await settingsService.updateSettings('general', { startAtLogin: next });
  }

  async function handleAsyarImport() {
    asyarImporting = true;
    try {
      asyarReport = await importFromAsyar();
      await portalStore.reload().catch(() => {});
      await syncAllPortalsToIndex().catch(() => {});
      await settingsService.init().catch(() => {});
    } finally {
      asyarImporting = false;
    }
  }

  async function handlePickRayconfig() {
    try {
      const selected = await portalPickPath('raycast');
      if (typeof selected === 'string') {
        await rcImport.chooseFile(selected);
        if (rcImport.phase === 'preview') {
          await rcImport.runImport();
        }
      }
    } catch {
      // Errors surfaced inline via rcImport.parseError/errorMessage
    }
  }

  async function handleSubmitRaycastPassword() {
    await rcImport.submitPassword();
    if (rcImport.phase === 'preview') {
      await rcImport.runImport();
    }
  }
</script>

<div class="personalize-step">
  <div class="step-header">
    <p class="step-kicker">{t('onboarding.pers_kicker')}</p>
    <h1 class="step-title">{t('onboarding.pers_title')}</h1>
    <p class="step-subtitle">{t('onboarding.pers_subtitle')}</p>
  </div>

  <div class="prefs-grid">
    <div class="glass-row">
      <div class="row-copy">
        <span class="row-title">{t('onboarding.pers_theme_label')}</span>
      </div>
      <div class="seg-pills">
        <button
          type="button"
          class="seg-pill"
          class:seg-pill--active={theme === 'dark'}
          onclick={() => void selectTheme('dark')}
        >
          {t('onboarding.pers_theme_dark')}
        </button>
        <button
          type="button"
          class="seg-pill"
          class:seg-pill--active={theme === 'light'}
          onclick={() => void selectTheme('light')}
        >
          {t('onboarding.pers_theme_light')}
        </button>
        <button
          type="button"
          class="seg-pill"
          class:seg-pill--active={theme === 'system'}
          onclick={() => void selectTheme('system')}
        >
          {t('onboarding.pers_theme_system')}
        </button>
      </div>
    </div>

    <div class="glass-row">
      <div class="row-copy">
        <span class="row-title">{t('onboarding.pers_window_label')}</span>
      </div>
      <div class="seg-pills">
        <button
          type="button"
          class="seg-pill"
          class:seg-pill--active={launchView === 'default'}
          onclick={() => void selectLaunchView('default')}
        >
          {t('onboarding.pers_window_default')}
        </button>
        <button
          type="button"
          class="seg-pill"
          class:seg-pill--active={launchView === 'compact'}
          onclick={() => void selectLaunchView('compact')}
        >
          {t('onboarding.pers_window_compact')}
        </button>
      </div>
    </div>

    <div class="glass-row">
      <div class="row-copy">
        <span class="row-title">{t('onboarding.pers_scoped_label')}</span>
        <span class="row-desc">{t('onboarding.pers_scoped_desc')}</span>
      </div>
      <Toggle checked={scopedSearch} onchange={() => void toggleScopedSearch()} />
    </div>

    <div class="glass-row">
      <div class="row-copy">
        <span class="row-title">{t('onboarding.pers_autostart_label')}</span>
        <span class="row-desc">{t('onboarding.pers_autostart_desc')}</span>
      </div>
      <Toggle checked={startAtLogin} onchange={() => void toggleStartAtLogin()} />
    </div>
  </div>

  <div class="migration-box">
    <span class="section-heading">{t('onboarding.pers_migrate_heading')}</span>

    {#if detected?.asyar.detected}
      <div class="migrate-row">
        <div class="row-copy">
          <span class="row-title">{t('onboarding.pers_migrate_asyar_title')}</span>
          <span class="row-desc">
            {#if asyarReport}
              {t('onboarding.pers_migrate_asyar_done', {
                portals: asyarReport.portalsImported,
                aliases: asyarReport.aliasesImported,
                extensions: asyarReport.extensionsImported,
              })}
            {:else}
              {t('onboarding.pers_migrate_asyar_stats', {
                portals: detected.asyar.portalsCount,
                aliases: detected.asyar.aliasesCount,
                extensions: detected.asyar.extensionsCount,
              })}
            {/if}
          </span>
        </div>
        <button
          type="button"
          class="migrate-btn"
          disabled={asyarImporting || asyarReport !== null}
          onclick={() => void handleAsyarImport()}
        >
          {#if asyarReport}
            <svg viewBox="0 0 16 16" fill="none" class="check-svg" aria-hidden="true">
              <path
                d="M3.5 8.5l3 3 6-6.5"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>{t('onboarding.pers_migrate_imported')}</span>
          {:else if asyarImporting}
            {t('onboarding.pers_migrate_asyar_importing')}
          {:else}
            {t('onboarding.pers_migrate_asyar_btn')}
          {/if}
        </button>
      </div>
    {/if}

    <div class="migrate-row">
      <div class="row-copy">
        <span class="row-title">{t('onboarding.pers_migrate_raycast_title')}</span>
        <span class="row-desc">
          {#if rcImport.summary}
            {t('onboarding.pers_migrate_raycast_done', {
              portals: rcImport.summary.portals.added,
              snippets: rcImport.summary.snippets.added,
              aliases: rcImport.summary.aliases.added,
            })}
          {:else if detected?.raycast.detected}
            {t('onboarding.pers_migrate_raycast_detected')}
          {:else}
            {t('onboarding.pers_migrate_raycast_empty')}
          {/if}
        </span>
      </div>
      <button
        type="button"
        class="migrate-btn"
        disabled={rcImport.parsing || rcImport.phase === 'importing'}
        onclick={() => void handlePickRayconfig()}
      >
        {t('onboarding.pers_migrate_raycast_btn')}
      </button>
    </div>

    {#if rcImport.phase === 'password'}
      <div class="rayconfig-password-row">
        <Input
          type="password"
          bind:value={rcImport.password}
          placeholder={t('onboarding.pers_migrate_raycast_password')}
        />
        <button
          type="button"
          class="migrate-btn"
          onclick={() => void handleSubmitRaycastPassword()}
        >
          {t('common.continue')}
        </button>
      </div>
    {/if}
  </div>
</div>

<style>
  .personalize-step {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .step-header {
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .step-kicker {
    margin: 0;
    font-size: var(--font-size-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: var(--tracking-wide);
    color: var(--meridian-brand);
  }

  .step-title {
    margin: 0;
    font-size: var(--font-size-2xl);
    font-weight: 600;
    letter-spacing: var(--tracking-display);
    color: var(--onboarding-text-primary);
  }

  .step-subtitle {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--onboarding-text-secondary);
  }

  .prefs-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .glass-row,
  .migrate-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
  }

  .row-copy {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    min-width: 0;
  }

  .row-title {
    font-size: var(--font-size-sm);
    font-weight: 600;
    color: var(--onboarding-text-primary);
  }

  .row-desc {
    font-size: var(--font-size-xs);
    color: var(--onboarding-text-secondary);
    line-height: 1.35;
  }

  .seg-pills {
    display: inline-flex;
    gap: var(--space-1);
    padding: var(--space-0-5);
    border-radius: var(--radius-full);
    background: var(--onboarding-bg);
    border: 1px solid var(--onboarding-glass-border);
    flex-shrink: 0;
  }

  .seg-pill {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    border: none;
    background: transparent;
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-xs);
    font-weight: 500;
    cursor: default;
  }

  .seg-pill--active {
    background: var(--onboarding-glass-hover);
    color: var(--onboarding-text-primary);
  }

  .migration-box {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }

  .section-heading {
    font-size: var(--font-size-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: var(--tracking-wide);
    color: var(--onboarding-text-secondary);
  }

  .migrate-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-hover);
    border: 1px solid var(--onboarding-glass-active-border);
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    cursor: default;
  }

  .migrate-btn:disabled {
    opacity: 0.6;
  }

  .rayconfig-password-row {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }

  .check-svg {
    width: var(--size-xs);
    height: var(--size-xs);
    flex-shrink: 0;
  }
</style>
