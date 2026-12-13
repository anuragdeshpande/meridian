<script lang="ts">
  import { onMount } from 'svelte';
  import { appListen, startBridgeLoop } from '../../../lib/ipc/bridgeEvents';
  import { Icon, ShortcutRecorder } from '../../../components';
  import {
    openSpotlightShortcutsSettings,
    type ShortcutBackendInfo,
  } from '../../../lib/ipc/commands';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { advanceStep } from '../stepLogic';
  import { settingsService } from '../../../services/settings/settingsService.svelte';
  import {
    fetchShortcutBackendInfo,
    getWaylandBindingGuide,
    saveHotkey,
  } from './summonSearchSetup';
  import { t } from '../../../services/i18n';

  let modifier = $state(settingsService.currentSettings.shortcut.modifier || 'Alt');
  let key = $state(settingsService.currentSettings.shortcut.key || 'Space');
  let showCustom = $state(false);
  let backendInfo = $state<ShortcutBackendInfo | null>(null);
  let copied = $state(false);
  let testPassed = $state(false);
  let errorMsg = $state('');

  const waylandGuide = $derived(getWaylandBindingGuide(backendInfo));
  const isOptionSpace = $derived(modifier === 'Alt' && key === 'Space');
  const isCommandSpace = $derived(
    (modifier === 'Super' || modifier === 'CommandOrControl' || modifier === 'Cmd') &&
      key === 'Space',
  );
  const displayShortcut = $derived(
    `${modifier === 'Alt' ? '⌥' : modifier === 'Super' || modifier === 'CommandOrControl' ? '⌘' : modifier} + ${key}`,
  );

  $effect(() => {
    onboardingNav.set({
      showBack: true,
      showSkip: false,
      primaryLabel: t('onboarding.continue'),
      onPrimary: advanceStep,
    });
  });

  onMount(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    startBridgeLoop();
    void fetchShortcutBackendInfo().then((info) => {
      if (!cancelled) backendInfo = info;
    });
    void appListen('meridian:onboarding-hotkey-tested', () => {
      testPassed = true;
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisten?.();
    };
  });

  async function selectPreset(nextModifier: string, nextKey: string) {
    errorMsg = '';
    const res = await saveHotkey({ modifier: nextModifier, key: nextKey });
    if (res === true) {
      modifier = nextModifier;
      key = nextKey;
      testPassed = false;
    } else {
      errorMsg = res;
    }
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    const keyMatch =
      key.toLowerCase() === 'space'
        ? e.code === 'Space' || e.key === ' '
        : e.key.toLowerCase() === key.toLowerCase();
    const modLower = modifier.toLowerCase();
    const modMatch =
      modLower === 'alt'
        ? e.altKey && !e.metaKey && !e.ctrlKey
        : modLower === 'super' || modLower === 'commandorcontrol' || modLower === 'cmd'
          ? e.metaKey && !e.altKey
          : modLower === 'control' || modLower === 'ctrl'
            ? e.ctrlKey && !e.altKey && !e.metaKey
            : e.altKey || e.metaKey || e.ctrlKey;

    if (keyMatch && modMatch) {
      e.preventDefault();
      testPassed = true;
    }
  }

  async function copyWaylandSnippet() {
    if (!waylandGuide) return;
    try {
      await navigator.clipboard.writeText(waylandGuide.command);
      copied = true;
    } catch {
      // Clipboard write unavailable in constrained test contexts.
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="hotkey-step">
  <div class="step-header">
    <p class="step-kicker">{t('onboarding.hotkey_kicker')}</p>
    <h1 class="step-title">{t('onboarding.hotkey_title')}</h1>
    <p class="step-subtitle">{t('onboarding.hotkey_subtitle')}</p>
  </div>

  {#if waylandGuide}
    <div class="glass-card wayland-card">
      <p class="wayland-notice">
        {t('onboarding.wayland_hotkey_notice', { compositor: waylandGuide.compositorLabel })}
      </p>
      <pre class="wayland-code"><code>{waylandGuide.command}</code></pre>
      <button type="button" class="pill-btn" onclick={copyWaylandSnippet}>
        {copied ? t('onboarding.wayland_copied') : t('onboarding.wayland_copy_snippet')}
      </button>
    </div>
  {:else}
    <div class="preset-grid">
      <button
        type="button"
        class="preset-card"
        class:preset-card--active={isOptionSpace}
        onclick={() => void selectPreset('Alt', 'Space')}
      >
        <div class="preset-card__top">
          <kbd class="keycap">⌥ Space</kbd>
          <span class="preset-badge">{t('onboarding.hotkey_preset_option_badge')}</span>
        </div>
        <div class="preset-card__title">{t('onboarding.hotkey_preset_option_title')}</div>
        <div class="preset-card__desc">{t('onboarding.hotkey_preset_option_desc')}</div>
      </button>

      <button
        type="button"
        class="preset-card"
        class:preset-card--active={isCommandSpace}
        onclick={() => void selectPreset('Super', 'Space')}
      >
        <div class="preset-card__top">
          <kbd class="keycap">⌘ Space</kbd>
          <span class="preset-badge preset-badge--muted"
            >{t('onboarding.hotkey_preset_cmd_badge')}</span
          >
        </div>
        <div class="preset-card__title">{t('onboarding.hotkey_preset_cmd_title')}</div>
        <div class="preset-card__desc">{t('onboarding.hotkey_preset_cmd_desc')}</div>
      </button>
    </div>

    {#if isCommandSpace}
      <div class="spotlight-tip">
        <div class="spotlight-tip__text">
          <Icon name="keyboard" size={15} />
          <span>{t('onboarding.hotkey_spotlight_note')}</span>
        </div>
        <button
          type="button"
          class="pill-btn"
          onclick={() => void openSpotlightShortcutsSettings()}
        >
          {t('onboarding.hotkey_open_spotlight_prefs')}
        </button>
      </div>
    {/if}

    <div class="hotkey-footer-row">
      <div class="live-test" class:live-test--passed={testPassed}>
        {#if testPassed}
          <svg viewBox="0 0 16 16" fill="none" class="check-svg" aria-hidden="true">
            <path
              d="M3.5 8.5l3 3 6-6.5"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        {:else}
          <Icon name="keyboard" size={16} />
        {/if}
        <span>
          {testPassed
            ? t('onboarding.hotkey_test_success', { shortcut: displayShortcut })
            : t('onboarding.hotkey_test_prompt')}
        </span>
      </div>

      <button type="button" class="link-btn" onclick={() => (showCustom = !showCustom)}>
        {t('onboarding.hotkey_custom_label')}
      </button>
    </div>

    {#if showCustom}
      <div class="custom-recorder">
        <ShortcutRecorder
          bind:modifier
          bind:key
          onsave={async (detail) => {
            await selectPreset(detail.modifier, detail.key);
            return errorMsg ? errorMsg : true;
          }}
        />
      </div>
    {/if}

    {#if errorMsg}
      <p class="error-text">{errorMsg}</p>
    {/if}
  {/if}
</div>

<style>
  .hotkey-step {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }

  .step-header {
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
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
    font-size: var(--font-size-md);
    color: var(--onboarding-text-secondary);
  }

  .preset-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }

  .preset-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
    gap: var(--space-2);
    padding: var(--space-5);
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-primary);
    cursor: default;
    transition:
      border-color var(--dur-quick) var(--ease-travel),
      background-color var(--dur-quick) var(--ease-travel);
  }

  .preset-card:hover {
    background: var(--onboarding-glass-hover);
  }

  .preset-card--active {
    border-color: var(--meridian-brand);
    background: var(--meridian-brand-subtle);
  }

  .preset-card__top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .keycap {
    font-family: var(--font-mono);
    font-size: var(--font-size-md);
    font-weight: 600;
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--onboarding-glass-hover);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-primary);
  }

  .preset-badge {
    font-size: var(--font-size-xs);
    font-weight: 600;
    padding: var(--space-0-5) var(--space-2);
    border-radius: var(--radius-full);
    background: var(--onboarding-success-bg);
    color: var(--onboarding-success-text);
  }

  .preset-badge--muted {
    background: var(--onboarding-warn-bg);
    color: var(--onboarding-warn-text);
  }

  .preset-card__title {
    font-size: var(--font-size-base);
    font-weight: 600;
    color: var(--onboarding-text-primary);
  }

  .preset-card__desc {
    font-size: var(--font-size-xs);
    color: var(--onboarding-text-secondary);
    line-height: 1.4;
  }

  .spotlight-tip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-warn-bg);
    border: 1px solid var(--onboarding-warn-border);
    color: var(--onboarding-warn-text);
    font-size: var(--font-size-xs);
  }

  .spotlight-tip__text {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    line-height: 1.4;
  }

  .pill-btn {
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

  .hotkey-footer-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .live-test {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-sm);
    transition:
      background-color var(--dur-quick) var(--ease-travel),
      border-color var(--dur-quick) var(--ease-travel),
      color var(--dur-quick) var(--ease-travel);
  }

  .live-test--passed {
    background: var(--onboarding-success-bg);
    border-color: var(--onboarding-success-border);
    color: var(--onboarding-success-text);
  }

  .link-btn {
    background: none;
    border: none;
    padding: var(--space-2);
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-xs);
    cursor: default;
    text-decoration: underline;
  }

  .link-btn:hover {
    color: var(--onboarding-text-primary);
  }

  .custom-recorder {
    padding: var(--space-3);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
  }

  .glass-card {
    padding: var(--space-5);
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .wayland-notice {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--onboarding-text-secondary);
  }

  .wayland-code {
    margin: 0;
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--onboarding-bg);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    overflow-x: auto;
  }

  .error-text {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--accent-danger);
  }

  .check-svg {
    width: var(--size-sm);
    height: var(--size-sm);
    flex-shrink: 0;
  }
</style>
