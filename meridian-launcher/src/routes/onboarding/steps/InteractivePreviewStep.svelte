<script lang="ts">
  import { Icon } from '../../../components';
  import { onboardingNav } from '../onboardingNav.svelte';
  import { advanceStep } from '../stepLogic';
  import { t } from '../../../services/i18n';

  type PreviewTab = 'search' | 'clipboard' | 'portals';

  interface MockApp {
    id: string;
    name: string;
    running: boolean;
  }

  let activeTab = $state<PreviewTab>('search');
  let searchQuery = $state('');
  let selectedAppId = $state('1password');
  let actionMenuOpen = $state(false);
  let feedbackBanner = $state('');
  let apps = $state<MockApp[]>([
    { id: '1password', name: '1Password', running: true },
    { id: 'safari', name: 'Safari', running: true },
    { id: 'terminal', name: 'Terminal', running: false },
    { id: 'slack', name: 'Slack', running: true },
  ]);

  let mathInput = $state('1480 / 12');
  let copiedSnippetIndex = $state<number | null>(null);
  const clipSnippets = [
    'https://github.com/anuragdeshpande/meridian',
    'pnpm check:ci',
    'Search {query}',
  ];

  let quicklinkStatus = $state('');
  let portalQuery = $state('archipelago');
  let portalStatus = $state('');

  const filteredApps = $derived(
    apps.filter((app) => app.name.toLowerCase().includes(searchQuery.trim().toLowerCase())),
  );
  const selectedApp = $derived(
    filteredApps.find((a) => a.id === selectedAppId) ?? filteredApps[0] ?? null,
  );

  function evaluateSimpleMath(raw: string): string | null {
    const cleaned = raw.trim().replace(/,/g, '');
    if (!cleaned || !/^[0-9+\-*/().\s]+$/.test(cleaned)) return null;
    try {
      const result = new Function(`"use strict"; return (${cleaned});`)();
      if (typeof result !== 'number' || !Number.isFinite(result)) return null;
      return Number.isInteger(result) ? String(result) : result.toFixed(2).replace(/\.?0+$/, '');
    } catch {
      return null;
    }
  }

  const mathResult = $derived(evaluateSimpleMath(mathInput));

  $effect(() => {
    onboardingNav.set({
      showBack: true,
      showSkip: false,
      primaryLabel: t('onboarding.continue'),
      onPrimary: advanceStep,
    });
  });

  function runAppAction(kind: 'open' | 'quit' | 'forceQuit') {
    const target = selectedApp;
    if (!target) return;
    if (kind === 'open') {
      apps = apps.map((a) => (a.id === target.id ? { ...a, running: true } : a));
      feedbackBanner = t('onboarding.preview_action_feedback_opened', { app: target.name });
    } else if (kind === 'quit') {
      apps = apps.map((a) => (a.id === target.id ? { ...a, running: false } : a));
      feedbackBanner = t('onboarding.preview_action_feedback_quit', { app: target.name });
    } else {
      apps = apps.map((a) => (a.id === target.id ? { ...a, running: false } : a));
      feedbackBanner = t('onboarding.preview_action_feedback_force_quit', { app: target.name });
    }
    actionMenuOpen = false;
  }

  function handleSearchKeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      actionMenuOpen = !actionMenuOpen;
    }
  }

  function copySnippet(idx: number) {
    copiedSnippetIndex = idx;
    void navigator.clipboard?.writeText?.(clipSnippets[idx]).catch(() => {});
  }

  function triggerQuicklinkDemo() {
    quicklinkStatus = t('onboarding.preview_quicklink_opened');
  }

  function triggerPortalDemo() {
    const q = portalQuery.trim() || 'meridian';
    portalStatus = t('onboarding.preview_portal_opened', { query: encodeURIComponent(q) });
  }
</script>

<div class="preview-step">
  <div class="step-header">
    <p class="step-kicker">{t('onboarding.preview_kicker')}</p>
    <h1 class="step-title">{t('onboarding.preview_title')}</h1>
    <p class="step-subtitle">{t('onboarding.preview_subtitle')}</p>
  </div>

  <div class="tab-bar" role="tablist" aria-label={t('onboarding.preview_kicker')}>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'search'}
      class="tab-pill"
      class:tab-pill--active={activeTab === 'search'}
      onclick={() => (activeTab = 'search')}
    >
      {t('onboarding.preview_tab_search')}
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'clipboard'}
      class="tab-pill"
      class:tab-pill--active={activeTab === 'clipboard'}
      onclick={() => (activeTab = 'clipboard')}
    >
      {t('onboarding.preview_tab_clipboard')}
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'portals'}
      class="tab-pill"
      class:tab-pill--active={activeTab === 'portals'}
      onclick={() => (activeTab = 'portals')}
    >
      {t('onboarding.preview_tab_portals')}
    </button>
  </div>

  <div class="playground-shell">
    {#if activeTab === 'search'}
      <div class="mini-bar">
        <Icon name="search" size={15} />
        <input
          type="text"
          class="mini-input"
          bind:value={searchQuery}
          placeholder={t('onboarding.preview_search_placeholder')}
          onkeydown={handleSearchKeydown}
        />
        <button
          type="button"
          class="actions-trigger"
          onclick={() => (actionMenuOpen = !actionMenuOpen)}
        >
          {t('onboarding.preview_actions_btn')}
        </button>
      </div>

      <div class="mock-list-wrap">
        <div class="mock-list" role="listbox">
          {#each filteredApps as app}
            <button
              type="button"
              class="mock-row"
              class:mock-row--selected={selectedApp?.id === app.id}
              onclick={() => {
                selectedAppId = app.id;
                actionMenuOpen = false;
              }}
            >
              <span class="mock-row__name">{app.name}</span>
              {#if app.running}
                <span class="running-chip">{t('onboarding.preview_running_badge')}</span>
              {/if}
            </button>
          {/each}
        </div>

        {#if actionMenuOpen && selectedApp}
          <div class="action-popover" role="menu">
            <button type="button" class="action-item" onclick={() => runAppAction('open')}>
              <Icon name="arrow-up-circle" size={13} />
              <span>{t('onboarding.preview_action_open')}</span>
            </button>
            <button type="button" class="action-item" onclick={() => runAppAction('quit')}>
              <Icon name="power" size={13} />
              <span>{t('onboarding.preview_action_quit')}</span>
            </button>
            <button
              type="button"
              class="action-item action-item--danger"
              onclick={() => runAppAction('forceQuit')}
            >
              <Icon name="x" size={13} />
              <span>{t('onboarding.preview_action_force_quit')}</span>
            </button>
          </div>
        {/if}
      </div>

      {#if feedbackBanner}
        <div class="feedback-pill">
          <svg viewBox="0 0 16 16" fill="none" class="check-svg" aria-hidden="true">
            <path
              d="M3.5 8.5l3 3 6-6.5"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{feedbackBanner}</span>
        </div>
      {/if}
    {:else if activeTab === 'clipboard'}
      <div class="calc-card">
        <span class="field-caption">{t('onboarding.preview_calc_label')}</span>
        <div class="calc-row">
          <input type="text" class="mini-input calc-input" bind:value={mathInput} />
          <div class="calc-output">
            <span class="calc-equals">=</span>
            <span class="calc-val">
              {mathResult ?? t('onboarding.preview_calc_invalid')}
            </span>
          </div>
        </div>
      </div>

      <div class="clip-section">
        <span class="field-caption">{t('onboarding.preview_clip_label')}</span>
        <div class="clip-list">
          {#each clipSnippets as snippet, idx}
            <button
              type="button"
              class="clip-row"
              class:clip-row--copied={copiedSnippetIndex === idx}
              onclick={() => copySnippet(idx)}
            >
              <code class="clip-code">{snippet}</code>
              <span class="clip-status">
                {copiedSnippetIndex === idx ? t('onboarding.preview_clip_copied') : '⌘C'}
              </span>
            </button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="portals-compare">
        <div class="compare-card">
          <div class="compare-card__head">
            <span class="mode-badge">{t('onboarding.preview_quicklink_card_title')}</span>
            <Icon name="link" size={15} />
          </div>
          <p class="compare-card__desc">{t('onboarding.preview_quicklink_card_desc')}</p>
          <code class="url-pill">https://linear.app/meridian</code>
          <button type="button" class="demo-btn" onclick={triggerQuicklinkDemo}>
            {t('onboarding.preview_quicklink_run')}
          </button>
          {#if quicklinkStatus}
            <p class="demo-feedback">{quicklinkStatus}</p>
          {/if}
        </div>

        <div class="compare-card compare-card--portal">
          <div class="compare-card__head">
            <span class="mode-badge mode-badge--portal">
              {t('onboarding.preview_portal_card_title')}
            </span>
            <Icon name="search" size={15} />
          </div>
          <p class="compare-card__desc">{t('onboarding.preview_portal_card_desc')}</p>
          <div class="portal-inline-input">
            <span class="portal-prefix">GitHub</span>
            <input
              type="text"
              class="mini-input"
              bind:value={portalQuery}
              placeholder={t('onboarding.preview_portal_query_placeholder')}
              onkeydown={(e) => {
                if (e.key === 'Enter') triggerPortalDemo();
              }}
            />
          </div>
          <button type="button" class="demo-btn" onclick={triggerPortalDemo}>
            {t('onboarding.preview_portal_run')}
          </button>
          {#if portalStatus}
            <p class="demo-feedback">{portalStatus}</p>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .preview-step {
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

  .tab-bar {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-1);
    padding: var(--space-1);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
  }

  .tab-pill {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-full);
    border: none;
    background: transparent;
    color: var(--onboarding-text-secondary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    cursor: default;
    transition:
      background-color var(--dur-quick) var(--ease-travel),
      color var(--dur-quick) var(--ease-travel);
  }

  .tab-pill--active {
    background: var(--onboarding-glass-hover);
    color: var(--onboarding-text-primary);
  }

  .playground-shell {
    padding: var(--space-4);
    border-radius: var(--onboarding-radius-row);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--onboarding-glass-border);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 250px;
  }

  .mini-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-secondary);
  }

  .mini-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-sm);
  }

  .actions-trigger {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--onboarding-glass-hover);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    cursor: default;
  }

  .mock-list-wrap {
    position: relative;
  }

  .mock-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .mock-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    border: 1px solid transparent;
    background: transparent;
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-sm);
    cursor: default;
  }

  .mock-row:hover {
    background: var(--onboarding-glass-bg);
  }

  .mock-row--selected {
    background: var(--onboarding-glass-hover);
    border-color: var(--onboarding-glass-active-border);
  }

  .running-chip {
    font-size: var(--font-size-2xs);
    font-weight: 600;
    padding: var(--space-0-5) var(--space-2);
    border-radius: var(--radius-full);
    background: var(--onboarding-success-bg);
    color: var(--onboarding-success-text);
  }

  .action-popover {
    position: absolute;
    right: 0;
    top: 0;
    z-index: var(--z-dropdown);
    width: 170px;
    padding: var(--space-1);
    border-radius: var(--radius-md);
    background: var(--onboarding-bg);
    border: 1px solid var(--onboarding-glass-active-border);
    box-shadow: var(--shadow-popup);
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
  }

  .action-item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    border: none;
    background: transparent;
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-xs);
    text-align: left;
    cursor: default;
  }

  .action-item:hover {
    background: var(--onboarding-glass-hover);
  }

  .action-item--danger {
    color: var(--accent-danger);
  }

  .feedback-pill {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--onboarding-success-bg);
    border: 1px solid var(--onboarding-success-border);
    color: var(--onboarding-success-text);
    font-size: var(--font-size-xs);
  }

  .field-caption {
    font-size: var(--font-size-xs);
    font-weight: 600;
    color: var(--onboarding-text-secondary);
  }

  .calc-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .calc-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-bg);
    border: 1px solid var(--onboarding-glass-border);
    align-items: center;
  }

  .calc-input {
    font-family: var(--font-mono);
  }

  .calc-output {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    font-family: var(--font-mono);
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--meridian-brand);
  }

  .calc-equals {
    color: var(--onboarding-text-muted);
  }

  .clip-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .clip-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .clip-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--onboarding-bg);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-primary);
    cursor: default;
  }

  .clip-row--copied {
    border-color: var(--onboarding-success-border);
  }

  .clip-code {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .clip-status {
    font-size: var(--font-size-2xs);
    color: var(--onboarding-text-secondary);
    flex-shrink: 0;
  }

  .portals-compare {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
  }

  .compare-card {
    padding: var(--space-3);
    border-radius: var(--onboarding-radius-chip);
    background: var(--onboarding-bg);
    border: 1px solid var(--onboarding-glass-border);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .compare-card--portal {
    border-color: var(--meridian-brand-muted);
  }

  .compare-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--onboarding-text-secondary);
  }

  .mode-badge {
    font-size: var(--font-size-2xs);
    font-weight: 600;
    padding: var(--space-0-5) var(--space-2);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-hover);
    color: var(--onboarding-text-primary);
  }

  .mode-badge--portal {
    background: var(--meridian-brand-subtle);
    color: var(--meridian-brand);
  }

  .compare-card__desc {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--onboarding-text-secondary);
    line-height: 1.4;
  }

  .url-pill {
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--onboarding-glass-bg);
    color: var(--onboarding-text-secondary);
  }

  .portal-inline-input {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--onboarding-glass-bg);
    border: 1px solid var(--meridian-brand-muted);
  }

  .portal-prefix {
    font-size: var(--font-size-2xs);
    font-weight: 600;
    color: var(--meridian-brand);
  }

  .demo-btn {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--onboarding-glass-hover);
    border: 1px solid var(--onboarding-glass-border);
    color: var(--onboarding-text-primary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    cursor: default;
    align-self: flex-start;
  }

  .demo-feedback {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--onboarding-success-text);
    word-break: break-all;
  }

  .check-svg {
    width: var(--size-xs);
    height: var(--size-xs);
    flex-shrink: 0;
  }
</style>
