<script lang="ts">
  import { Icon } from '../../../components';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { advanceStep } from '../stepLogic';
  import { t } from '../../../services/i18n';

  $effect(() => {
    onboardingNav.set({
      showBack: false,
      showSkip: false,
      primaryLabel: t('onboarding.get_started'),
      onPrimary: advanceStep,
    });
  });

  const chips = [
    { icon: 'search', labelKey: 'onboarding.chip_apps' },
    { icon: 'link', labelKey: 'onboarding.chip_portals' },
    { icon: 'sparkles', labelKey: 'onboarding.chip_ai' },
  ] as const;
</script>

<div class="welcome-step">
  <div class="welcome-crest" aria-hidden="true">
    <svg viewBox="0 0 64 64" fill="none" class="welcome-crest__svg">
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="16"
        stroke="currentColor"
        stroke-opacity="0.24"
        stroke-width="1.5"
      />
      <circle cx="32" cy="32" r="15" stroke="currentColor" stroke-width="2" />
      <path
        d="M32 13v38M13 32h38"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-opacity="0.45"
      />
      <path d="M32 19l5.5 13L32 45l-5.5-13L32 19z" fill="currentColor" />
    </svg>
  </div>

  <span class="welcome-badge">{t('onboarding.welcome_badge')}</span>

  <h1 class="welcome-title">{t('onboarding.welcome_subtitle')}</h1>
  <p class="welcome-desc">{t('onboarding.welcome_card_desc')}</p>

  <div class="welcome-chips">
    {#each chips as chip}
      <div class="welcome-chip">
        <span class="welcome-chip__icon">
          <Icon name={chip.icon} size={14} />
        </span>
        <span>{t(chip.labelKey)}</span>
      </div>
    {/each}
  </div>
</div>

<style>
  .welcome-step {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--space-4);
    padding: var(--space-4) 0;
  }

  .welcome-crest {
    width: var(--size-3xl);
    height: var(--size-3xl);
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--onboarding-text-primary);
    box-shadow: 0 12px 32px var(--meridian-brand-muted);
    margin-bottom: var(--space-2);
  }

  .welcome-crest__svg {
    width: 40px;
    height: 40px;
  }

  .welcome-badge {
    display: inline-flex;
    align-items: center;
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--meridian-brand-subtle);
    border: 1px solid var(--meridian-brand-muted);
    color: var(--meridian-brand);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: var(--tracking-wide);
    text-transform: uppercase;
  }

  .welcome-title {
    margin: 0;
    font-size: var(--font-size-3xl);
    font-weight: 600;
    letter-spacing: var(--tracking-display);
    color: var(--onboarding-text-primary);
    max-width: 480px;
    line-height: 1.25;
  }

  .welcome-desc {
    margin: 0;
    font-size: var(--font-size-base);
    color: var(--onboarding-text-secondary);
    max-width: 440px;
    line-height: 1.55;
  }

  .welcome-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }

  .welcome-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-sm);
    font-weight: 500;
  }

  .welcome-chip__icon {
    color: var(--meridian-brand);
    display: inline-flex;
  }
</style>
