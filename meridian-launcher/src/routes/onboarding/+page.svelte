<script lang="ts">
  import { t } from '../../services/i18n';
  import { onMount } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { onboardingService } from '../../services/onboarding/onboardingService.svelte';
  import StepProgress from '../../components/onboarding/StepProgress.svelte';
  import Welcome from './steps/Welcome.svelte';
  import HotkeyStep from './steps/HotkeyStep.svelte';
  import InteractivePreviewStep from './steps/InteractivePreviewStep.svelte';
  import PermissionsStep from './steps/PermissionsStep.svelte';
  import PersonalizeStep from './steps/PersonalizeStep.svelte';
  import AiSetupStep from './steps/AiSetupStep.svelte';
  import ReadyStep from './steps/ReadyStep.svelte';
  import { onboardingNav } from './onboardingNav.svelte';
  import { initValidKeys } from '../../built-in-features/shortcuts/shortcutFormatter';

  const onboardingState = $derived(onboardingService.state);
  const nav = $derived(onboardingNav.current);

  let previousPosition = $state(1);
  let direction = $state<1 | -1>(1);

  $effect(() => {
    if (!onboardingState) return;
    if (onboardingState.position !== previousPosition) {
      direction = onboardingState.position >= previousPosition ? 1 : -1;
      previousPosition = onboardingState.position;
    }
  });

  onMount(() => {
    void initValidKeys();
  });
</script>

{#if onboardingState}
  <div class="onboarding-shell">
    <div class="onboarding-shell__body custom-scrollbar">
      {#key onboardingState.current}
        <div
          class="onboarding-shell__step"
          in:fly={{ x: direction * 12, duration: 240, easing: cubicOut }}
        >
          {#if onboardingState.current === 'welcome'}
            <Welcome />
          {:else if onboardingState.current === 'hotkey'}
            <HotkeyStep />
          {:else if onboardingState.current === 'interactivePreview'}
            <InteractivePreviewStep />
          {:else if onboardingState.current === 'permissions'}
            <PermissionsStep />
          {:else if onboardingState.current === 'personalize'}
            <PersonalizeStep />
          {:else if onboardingState.current === 'aiSetup'}
            <AiSetupStep />
          {:else if onboardingState.current === 'ready'}
            <ReadyStep />
          {/if}
        </div>
      {/key}
    </div>

    <footer class="onboarding-shell__footer">
      <div class="onboarding-shell__dots">
        <StepProgress total={onboardingState.total} position={onboardingState.position} />
      </div>

      <div class="onboarding-shell__actions">
        <button
          type="button"
          class="onboarding-shell__primary"
          onclick={nav.onPrimary}
          disabled={nav.primaryDisabled}
        >
          {nav.primaryLabel}
        </button>

        {#if nav.showSkip}
          <button type="button" class="onboarding-shell__secondary" onclick={nav.onSkip}>
            {nav.skipLabel}
          </button>
        {/if}
      </div>
    </footer>
  </div>
{:else}
  <div class="onboarding-loading">
    <p>{t('common.loading')}</p>
  </div>
{/if}

<style>
  .onboarding-shell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: var(--space-4) var(--space-10) var(--space-8);
  }

  .onboarding-shell__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    justify-content: safe center;
    padding-right: var(--space-1);
  }

  .onboarding-shell__step {
    width: 100%;
    max-width: 640px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
  }

  .onboarding-shell__footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    padding-top: var(--space-5);
  }

  .onboarding-shell__dots {
    display: flex;
    justify-content: center;
  }

  .onboarding-shell__actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    min-height: 60px;
  }

  .onboarding-shell__primary {
    min-width: 220px;
    height: 44px;
    padding: 0 var(--space-8);
    border-radius: var(--radius-full);
    border: 1px solid var(--onboarding-glass-active-border);
    background: var(--onboarding-cta-bg);
    color: var(--onboarding-cta-text);
    font-size: var(--font-size-base);
    font-weight: 600;
    letter-spacing: var(--tracking-tight);
    cursor: default;
    transition:
      background-color var(--dur-quick) var(--ease-travel),
      transform var(--dur-instant) var(--ease-travel),
      opacity var(--dur-quick) var(--ease-travel);
  }

  .onboarding-shell__primary:hover:not(:disabled) {
    background: var(--onboarding-cta-hover);
  }

  .onboarding-shell__primary:active:not(:disabled) {
    transform: scale(0.97);
  }

  .onboarding-shell__primary:disabled {
    opacity: 0.48;
  }

  .onboarding-shell__secondary {
    background: none;
    border: none;
    padding: var(--space-1) var(--space-3);
    font-size: var(--font-size-sm);
    font-weight: 500;
    color: var(--onboarding-text-secondary);
    cursor: default;
    transition: color var(--dur-quick) var(--ease-travel);
  }

  .onboarding-shell__secondary:hover {
    color: var(--onboarding-text-primary);
  }

  .onboarding-loading {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--onboarding-text-secondary);
  }
</style>
