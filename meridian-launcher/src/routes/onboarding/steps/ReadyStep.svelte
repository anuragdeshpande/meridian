<script lang="ts">
  import { KeyboardHint } from '../../../components';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { completeStep } from '../stepLogic';
  import { settingsService } from '../../../services/settings/settingsService.svelte';
  import { toDisplayString } from '../../../built-in-features/shortcuts/shortcutFormatter';
  import { t } from '../../../services/i18n';

  const shortcut = $derived(settingsService.currentSettings.shortcut);
  const hotkeyDisplay = $derived(toDisplayString(`${shortcut.modifier}+${shortcut.key}`));
  const launchView = $derived(settingsService.currentSettings.appearance.launchView ?? 'default');
  const scopedSearch = $derived(settingsService.currentSettings.search.enableScopedSearch ?? true);

  $effect(() => {
    onboardingNav.set({
      showBack: true,
      showSkip: false,
      primaryLabel: t('onboarding.launch_meridian'),
      onPrimary: completeStep,
    });
  });

  const rows = $derived([
    { keys: hotkeyDisplay, label: t('onboarding.shortcut_toggle') },
    { keys: '⌘ K', label: t('onboarding.shortcut_quit_app') },
    { keys: '⇥', label: t('onboarding.shortcut_portals_tab') },
    { keys: '⌘ ⇧ V', label: t('onboarding.shortcut_clipboard') },
    { keys: '⌘ ,', label: t('settings.title') },
  ]);
</script>

<div class="ready-step">
  <div class="ready-bloom" aria-hidden="true">
    <svg viewBox="0 0 64 64" fill="none" class="ready-bloom__svg">
      <circle
        cx="32"
        cy="32"
        r="22"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-opacity="0.3"
      />
      <path d="M32 16l6 16-6 16-6-16 6-16z" fill="currentColor" />
    </svg>
  </div>

  <div class="step-header">
    <p class="step-kicker">{t('onboarding.ready_kicker')}</p>
    <h1 class="step-title">{t('onboarding.ready_title')}</h1>
    <p class="step-subtitle">{t('onboarding.ready_subtitle')}</p>
  </div>

  <div class="summary-pills">
    <span class="summary-pill">
      {t('onboarding.ready_summary_hotkey')}: <strong>{hotkeyDisplay}</strong>
    </span>
    <span class="summary-pill">
      {t('onboarding.ready_summary_layout')}:
      <strong>
        {launchView === 'compact'
          ? t('onboarding.pers_window_compact')
          : t('onboarding.pers_window_default')}
      </strong>
    </span>
    <span class="summary-pill">
      {t('onboarding.ready_summary_scoped')}:
      <strong>
        {scopedSearch
          ? t('onboarding.ready_summary_scoped_on')
          : t('onboarding.ready_summary_scoped_off')}
      </strong>
    </span>
  </div>

  <div class="cheat-list">
    {#each rows as row}
      <div class="cheat-row">
        <span class="cheat-label">{row.label}</span>
        <KeyboardHint keys={row.keys} />
      </div>
    {/each}
  </div>
</div>

<style>
  .ready-step {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
  }

  .ready-bloom {
    width: var(--size-2xl);
    height: var(--size-2xl);
    border-radius: var(--onboarding-radius-row);
    background: var(--meridian-brand-subtle);
    border: 1px solid var(--meridian-brand-muted);
    color: var(--meridian-brand);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 28px var(--meridian-brand-muted);
  }

  .ready-bloom__svg {
    width: 30px;
    height: 30px;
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

  .summary-pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
  }

  .summary-pill {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-xs);
  }

  .summary-pill strong {
    color: var(--onboarding-text-primary);
    font-weight: 600;
  }

  .cheat-list {
    width: 100%;
    display: flex;
    flex-direction: column;
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    overflow: hidden;
  }

  .cheat-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--onboarding-glass-border);
    font-size: var(--font-size-sm);
    color: var(--onboarding-text-primary);
  }

  .cheat-row:last-child {
    border-bottom: none;
  }

  .cheat-label {
    color: var(--onboarding-text-secondary);
  }
</style>
