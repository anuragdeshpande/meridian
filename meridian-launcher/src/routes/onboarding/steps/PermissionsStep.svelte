<script lang="ts">
  import { onMount } from 'svelte';
  import { Icon } from '../../../components';
  import {
    appRelaunch,
    checkOnboardingPermissions,
    requestOnboardingPermission,
    type OnboardingPermissionKind,
    type OnboardingPermissionsStatus,
  } from '../../../lib/ipc/commands';
  import { onboardingService } from '../../../services/onboarding/onboardingService.svelte';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { advanceStep } from '../stepLogic';
  import { t } from '../../../services/i18n';

  interface PermissionRowMeta {
    kind: OnboardingPermissionKind;
    icon: string;
    titleKey: string;
    summaryKey: string;
    whyKey: string;
    group: 'recommended' | 'optional';
    opensSettings?: boolean;
  }

  const RECOMMENDED_ROWS: PermissionRowMeta[] = [
    {
      kind: 'accessibility',
      icon: 'sliders',
      titleKey: 'onboarding.perm_a11y_title',
      summaryKey: 'onboarding.perm_a11y_summary',
      whyKey: 'onboarding.perm_a11y_why',
      group: 'recommended',
      opensSettings: true,
    },
    {
      kind: 'filesAndFolders',
      icon: 'folder-search',
      titleKey: 'onboarding.perm_files_title',
      summaryKey: 'onboarding.perm_files_summary',
      whyKey: 'onboarding.perm_files_why',
      group: 'recommended',
    },
  ];

  const OPTIONAL_ROWS: PermissionRowMeta[] = [
    {
      kind: 'calendar',
      icon: 'history',
      titleKey: 'onboarding.perm_calendar_title',
      summaryKey: 'onboarding.perm_calendar_summary',
      whyKey: 'onboarding.perm_calendar_why',
      group: 'optional',
    },
    {
      kind: 'reminders',
      icon: 'snippets',
      titleKey: 'onboarding.perm_reminders_title',
      summaryKey: 'onboarding.perm_reminders_summary',
      whyKey: 'onboarding.perm_reminders_why',
      group: 'optional',
    },
    {
      kind: 'screenRecording',
      icon: 'eye',
      titleKey: 'onboarding.perm_screen_title',
      summaryKey: 'onboarding.perm_screen_summary',
      whyKey: 'onboarding.perm_screen_why',
      group: 'optional',
      opensSettings: true,
    },
  ];

  let status = $state<OnboardingPermissionsStatus>({
    isMacos: true,
    accessibility: 'notGranted',
    filesAndFolders: 'notDetermined',
    calendar: 'notDetermined',
    reminders: 'notDetermined',
    screenRecording: 'notGranted',
  });
  let expandedWhy = $state<Record<string, boolean>>({});
  let showOptional = $state(false);
  let busyKind = $state<OnboardingPermissionKind | null>(null);
  let hintKind = $state<OnboardingPermissionKind | null>(null);

  function statusFor(kind: OnboardingPermissionKind): string {
    switch (kind) {
      case 'accessibility':
        return status.accessibility;
      case 'filesAndFolders':
        return status.filesAndFolders;
      case 'calendar':
        return status.calendar;
      case 'reminders':
        return status.reminders;
      case 'screenRecording':
        return status.screenRecording;
    }
  }

  function isGranted(kind: OnboardingPermissionKind): boolean {
    const val = statusFor(kind);
    return val === 'granted' || val === 'writeOnly';
  }

  const optionalGrantedCount = $derived(OPTIONAL_ROWS.filter((row) => isGranted(row.kind)).length);

  async function refreshPermissions() {
    try {
      status = await checkOnboardingPermissions();
    } catch {
      // Keep non-fatal fallback in headless/browser tests.
    }
  }

  onMount(() => {
    void refreshPermissions();
  });

  $effect(() => {
    onboardingNav.set({
      showBack: true,
      showSkip: true,
      skipLabel: t('onboarding.skip_for_now'),
      onSkip: advanceStep,
      primaryLabel: t('onboarding.continue'),
      onPrimary: advanceStep,
    });
  });

  async function handleGrant(row: PermissionRowMeta) {
    busyKind = row.kind;
    hintKind = row.opensSettings ? row.kind : null;
    try {
      status = await requestOnboardingPermission(row.kind);
      if (isGranted(row.kind)) {
        hintKind = null;
      }
    } catch {
      // Keep current status if OS prompt declined or unavailable.
    } finally {
      busyKind = null;
    }
  }

  function toggleWhy(kind: string) {
    expandedWhy = { ...expandedWhy, [kind]: !expandedWhy[kind] };
  }
</script>

<svelte:window onfocus={() => void refreshPermissions()} />

<div class="permissions-step">
  <div class="step-header">
    <p class="step-kicker">{t('onboarding.perm_kicker')}</p>
    <h1 class="step-title">{t('onboarding.perm_title')}</h1>
    <p class="step-subtitle">{t('onboarding.perm_subtitle')}</p>
  </div>

  {#if onboardingService.state?.resumedFromRelaunch}
    <div class="resumed-banner">
      <svg viewBox="0 0 16 16" fill="none" class="check-svg" aria-hidden="true">
        <path
          d="M3.5 8.5l3 3 6-6.5"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span>{t('onboarding.perm_resumed_banner')}</span>
    </div>
  {/if}

  <div class="perm-section">
    <div class="section-heading">
      <span>{t('onboarding.perm_recommended_heading')}</span>
    </div>

    <div class="perm-list">
      {#each RECOMMENDED_ROWS as row}
        {@const granted = isGranted(row.kind)}
        {@const whyOpen = Boolean(expandedWhy[row.kind])}
        <div class="perm-card" class:perm-card--granted={granted}>
          <div class="perm-row">
            <div class="perm-icon">
              <Icon name={row.icon} size={16} />
            </div>
            <div class="perm-content">
              <div class="perm-title-row">
                <span class="perm-title">{t(row.titleKey)}</span>
                <button
                  type="button"
                  class="why-toggle"
                  aria-expanded={whyOpen}
                  onclick={() => toggleWhy(row.kind)}
                >
                  {whyOpen ? t('onboarding.perm_hide_why') : t('onboarding.perm_why_btn')}
                </button>
              </div>
              <p class="perm-summary">{t(row.summaryKey)}</p>
            </div>
            <div class="perm-action">
              {#if granted}
                <span class="granted-chip">
                  <svg viewBox="0 0 16 16" fill="none" class="check-svg" aria-hidden="true">
                    <path
                      d="M3.5 8.5l3 3 6-6.5"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  <span>{t('onboarding.perm_granted_badge')}</span>
                </span>
              {:else}
                <button
                  type="button"
                  class="grant-btn"
                  disabled={busyKind !== null}
                  onclick={() => void handleGrant(row)}
                >
                  {row.opensSettings
                    ? t('onboarding.perm_open_settings_btn')
                    : t('onboarding.perm_grant_btn')}
                </button>
              {/if}
            </div>
          </div>

          {#if whyOpen}
            <div class="perm-why-drawer">{t(row.whyKey)}</div>
          {/if}
          {#if hintKind === row.kind && !granted}
            <div class="perm-settings-hint">
              <span>{t('onboarding.perm_relaunch_hint')}</span>
              <button type="button" class="relaunch-btn" onclick={() => void appRelaunch()}>
                {t('onboarding.perm_relaunch_btn')}
              </button>
            </div>
          {/if}
        </div>
      {/each}
    </div>
  </div>

  <div class="perm-section">
    <button
      type="button"
      class="optional-disclosure"
      aria-expanded={showOptional}
      onclick={() => (showOptional = !showOptional)}
    >
      <span class="optional-disclosure__left">
        <span class="disclosure-chevron" class:disclosure-chevron--open={showOptional}>
          <Icon name="chevron-right" size={14} />
        </span>
        <span>{t('onboarding.perm_optional_heading')}</span>
      </span>
      <span class="optional-count">
        {optionalGrantedCount}/{OPTIONAL_ROWS.length}
        {t('onboarding.perm_granted_badge')}
      </span>
    </button>

    {#if showOptional}
      <div class="perm-list">
        {#each OPTIONAL_ROWS as row}
          {@const granted = isGranted(row.kind)}
          {@const whyOpen = Boolean(expandedWhy[row.kind])}
          <div class="perm-card" class:perm-card--granted={granted}>
            <div class="perm-row">
              <div class="perm-icon">
                <Icon name={row.icon} size={16} />
              </div>
              <div class="perm-content">
                <div class="perm-title-row">
                  <span class="perm-title">{t(row.titleKey)}</span>
                  <button
                    type="button"
                    class="why-toggle"
                    aria-expanded={whyOpen}
                    onclick={() => toggleWhy(row.kind)}
                  >
                    {whyOpen ? t('onboarding.perm_hide_why') : t('onboarding.perm_why_btn')}
                  </button>
                </div>
                <p class="perm-summary">{t(row.summaryKey)}</p>
              </div>
              <div class="perm-action">
                {#if granted}
                  <span class="granted-chip">
                    <svg viewBox="0 0 16 16" fill="none" class="check-svg" aria-hidden="true">
                      <path
                        d="M3.5 8.5l3 3 6-6.5"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                    <span>{t('onboarding.perm_granted_badge')}</span>
                  </span>
                {:else}
                  <button
                    type="button"
                    class="grant-btn"
                    disabled={busyKind !== null}
                    onclick={() => void handleGrant(row)}
                  >
                    {row.opensSettings
                      ? t('onboarding.perm_open_settings_btn')
                      : t('onboarding.perm_grant_btn')}
                  </button>
                {/if}
              </div>
            </div>

            {#if whyOpen}
              <div class="perm-why-drawer">{t(row.whyKey)}</div>
            {/if}
            {#if hintKind === row.kind && !granted}
              <div class="perm-settings-hint">
                <span>{t('onboarding.perm_relaunch_hint')}</span>
                <button type="button" class="relaunch-btn" onclick={() => void appRelaunch()}>
                  {t('onboarding.perm_relaunch_btn')}
                </button>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .permissions-step {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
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

  .perm-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .section-heading {
    font-size: var(--font-size-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: var(--tracking-wide);
    color: var(--onboarding-text-secondary);
  }

  .perm-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .perm-card {
    padding: var(--space-3) var(--space-4);
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    transition: border-color var(--dur-quick) var(--ease-travel);
  }

  .perm-card--granted {
    border-color: var(--onboarding-success-border);
  }

  .perm-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .perm-icon {
    width: var(--size-xl);
    height: var(--size-xl);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-glass-hover);
    color: var(--meridian-brand);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .perm-content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
  }

  .perm-title-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .perm-title {
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--onboarding-text-primary);
  }

  .why-toggle {
    background: none;
    border: none;
    padding: 0;
    color: var(--meridian-brand);
    font-size: var(--font-size-xs);
    font-weight: 500;
    cursor: default;
  }

  .why-toggle:hover {
    text-decoration: underline;
  }

  .perm-summary {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--onboarding-text-secondary);
    line-height: 1.4;
  }

  .perm-action {
    flex-shrink: 0;
  }

  .grant-btn {
    padding: var(--space-1) var(--space-4);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-hover);
    border: 1px solid var(--onboarding-glass-active-border);
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    cursor: default;
    transition: background-color var(--dur-quick) var(--ease-travel);
  }

  .grant-btn:hover:not(:disabled) {
    background: var(--meridian-brand-muted);
    border-color: var(--meridian-brand);
  }

  .grant-btn:disabled {
    opacity: 0.5;
  }

  .granted-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--onboarding-success-bg);
    border: 1px solid var(--onboarding-success-border);
    color: var(--onboarding-success-text);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }

  .perm-why-drawer {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--onboarding-bg);
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-xs);
    line-height: 1.45;
  }

  .perm-settings-hint {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--font-size-xs);
    color: var(--onboarding-warn-text);
  }

  .relaunch-btn {
    flex-shrink: 0;
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--onboarding-warn-bg);
    border: 1px solid var(--onboarding-warn-border);
    color: var(--onboarding-warn-text);
    font-size: var(--font-size-2xs);
    font-weight: 600;
    cursor: default;
  }

  .resumed-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-success-bg);
    border: 1px solid var(--onboarding-success-border);
    color: var(--onboarding-success-text);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }

  .optional-disclosure {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    cursor: default;
  }

  .optional-disclosure:hover {
    background: var(--onboarding-glass-hover);
    color: var(--onboarding-text-primary);
  }

  .optional-disclosure__left {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .optional-count {
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--onboarding-text-muted);
  }

  .check-svg {
    width: var(--size-xs);
    height: var(--size-xs);
    flex-shrink: 0;
  }

  .disclosure-chevron {
    display: inline-flex;
    transition: transform var(--dur-quick) var(--ease-travel);
  }

  .disclosure-chevron--open {
    transform: rotate(90deg);
  }
</style>
