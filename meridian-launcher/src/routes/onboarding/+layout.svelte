<script lang="ts">
  import { onMount } from 'svelte';
  import { i18nService, t } from '../../services/i18n';
  import { platform } from '@tauri-apps/plugin-os';
  import { onboardingService } from '../../services/onboarding/onboardingService.svelte';
  import { settingsService } from '../../services/settings/settingsService.svelte';
  import { applyTheme } from '../../services/theme/themeService';
  import { logService } from '../../services/log/logService';
  import { initProviders } from '../../services/ai/initProviders';
  import { handleOnboardingKeydown } from './onboardingKeydown';
  import { onboardingNav } from './onboardingNav.svelte';
  import { Icon } from '../../components';
  import '../../resources/styles/style.css';

  initProviders();

  let { children } = $props();

  const onboardingState = $derived(onboardingService.state);
  const nav = $derived(onboardingNav.current);
  const canGoBack = $derived(
    Boolean(nav.showBack && onboardingState && onboardingState.position > 1),
  );

  onMount(async () => {
    await i18nService.init();

    try {
      const p = await platform();
      document.documentElement.dataset.platform = p;
    } catch (err) {
      logService.warn(`[onboarding] platform detection failed: ${err}`);
    }

    try {
      await settingsService.init();
    } catch (err) {
      logService.warn(`[onboarding] settingsService.init failed: ${err}`);
    }

    const activeTheme = settingsService.currentSettings.appearance.activeTheme;
    if (activeTheme) {
      applyTheme(activeTheme).catch((err) => {
        logService.warn(`[onboarding] applyTheme failed for ${activeTheme}: ${err}`);
      });
    }

    void onboardingService.load();
  });

  function handleClose() {
    void onboardingService.dismiss();
  }

  function handleKeydown(e: KeyboardEvent) {
    handleOnboardingKeydown(e, { onClose: handleClose });
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="onboarding-frame">
  <div class="onboarding-frame__aura" aria-hidden="true"></div>
  <header class="onboarding-frame__header" data-tauri-drag-region>
    <div class="onboarding-frame__header-slot">
      {#if canGoBack}
        <button
          type="button"
          class="onboarding-frame__chrome-btn"
          aria-label={t('onboarding.back_to_step')}
          onclick={nav.onBack}
        >
          <Icon name="chevron-left" size={14} />
        </button>
      {/if}
    </div>
    <div class="onboarding-frame__drag" data-tauri-drag-region></div>
    <div class="onboarding-frame__header-slot onboarding-frame__header-slot--end">
      <button
        type="button"
        class="onboarding-frame__chrome-btn"
        aria-label={t('common.close')}
        onclick={handleClose}
      >
        <Icon name="x" size={13} />
      </button>
    </div>
  </header>
  <main class="onboarding-frame__main">
    {@render children()}
  </main>
</div>

<style>
  :global(html),
  :global(body) {
    height: 100%;
    background: transparent;
    overflow: hidden;
  }

  .onboarding-frame {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--onboarding-bg);
    color: var(--onboarding-text-primary);
    border: 1px solid var(--onboarding-card-border);
    border-radius: var(--onboarding-radius-card);
    overflow: hidden;
  }

  :global(html[data-platform='windows']) .onboarding-frame,
  :global(html[data-platform='win32']) .onboarding-frame {
    background: var(--win-acrylic-tint);
    border-radius: 0;
  }

  .onboarding-frame__aura {
    position: absolute;
    inset: 0;
    background-image: var(--onboarding-aura);
    pointer-events: none;
    z-index: var(--z-base);
  }

  .onboarding-frame__header {
    position: relative;
    z-index: var(--z-raised);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-5) var(--space-6) 0;
    user-select: none;
    -webkit-user-select: none;
  }

  .onboarding-frame__drag {
    flex: 1;
    height: var(--size-xl);
  }

  .onboarding-frame__header-slot {
    width: var(--size-xl);
    height: var(--size-xl);
    display: flex;
    align-items: center;
  }

  .onboarding-frame__header-slot--end {
    justify-content: flex-end;
  }

  .onboarding-frame__chrome-btn {
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-secondary);
    cursor: default;
    width: var(--size-xl);
    height: var(--size-xl);
    border-radius: var(--radius-full);
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color var(--dur-quick) var(--ease-travel),
      color var(--dur-quick) var(--ease-travel),
      transform var(--dur-instant) var(--ease-travel);
  }

  .onboarding-frame__chrome-btn:hover {
    background: var(--onboarding-glass-hover);
    color: var(--onboarding-text-primary);
  }

  .onboarding-frame__chrome-btn:active {
    transform: scale(0.95);
  }

  .onboarding-frame__main {
    position: relative;
    z-index: var(--z-base);
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
</style>
