<script lang="ts">
  import { Icon } from '../../../components';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { advanceStep } from '../stepLogic';
  import { t } from '../../../services/i18n';
  import meridianAppIcon from '../../../resources/images/Square142x142Logo.png';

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
  <div class="welcome-crest">
    <img src={meridianAppIcon} alt="Meridian" class="welcome-crest__img" />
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
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: var(--space-2);
  }

  .welcome-crest__img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 12px 28px var(--meridian-brand-muted));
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
