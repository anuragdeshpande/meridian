<script lang="ts">
  import { emit } from '@tauri-apps/api/event';
  import { onDestroy, onMount } from 'svelte';
  import {
    AppearanceThemeSelector,
    ListDensitySettings,
    ThemePicker,
    Select,
    SettingsRangeSlider,
    SettingsRow,
    SettingsSection,
    Toggle,
    WindowModeSelector,
  } from '../../../components';
  import { discoverExtensions } from '../../../lib/ipc/commands';
  import { setUiScale } from '../../../lib/ipc/windowCommands';
  import { clampUiScale, DEFAULT_UI_SCALE, UI_SCALE_OPTIONS } from '../../../lib/launcher/uiScale';
  import { getHostPlatform } from '../../../lib/keyboard/hostPlatform';
  import { WINDOW_OPACITY_RANGE, resolveWindowOpacity } from '../../../lib/launcher/windowOpacity';
  import { feedbackService } from '../../../services/feedback/feedbackService.svelte';
  import { t } from '../../../services/i18n';
  import { logService } from '../../../services/log/logService';
  import { archipelagoIconService } from '../../../services/icon/archipelagoIconService.svelte';
  import { settingsService } from '../../../services/settings/settingsService.svelte';
  import { applyTheme, removeTheme } from '../../../services/theme/themeService';
  import type { SettingsHandler } from '../settingsHandlers.svelte';

  let {
    handler,
  }: {
    handler: SettingsHandler;
  } = $props();

  let themeExtensions = $state<
    Array<{ id: string; name: string; author?: string; version: string }>
  >([]);
  let activeThemeId = $state<string | null>(null);
  const platform = getHostPlatform();
  let draftOpacity = $state<number | null>(null);
  let opacityTimer: ReturnType<typeof setTimeout> | null = null;
  const windowOpacity = $derived(
    draftOpacity ?? resolveWindowOpacity(settingsService.currentSettings.appearance, platform),
  );

  function commitWindowOpacity(value: number) {
    if (opacityTimer !== null) {
      clearTimeout(opacityTimer);
      opacityTimer = null;
    }
    draftOpacity = null;
    void settingsService.updateSettings('appearance', { windowOpacity: value });
  }

  function previewWindowOpacity(value: number) {
    draftOpacity = value;
    if (opacityTimer !== null) {
      clearTimeout(opacityTimer);
    }
    opacityTimer = setTimeout(() => commitWindowOpacity(value), 150);
  }

  onDestroy(() => {
    if (opacityTimer !== null && draftOpacity !== null) {
      commitWindowOpacity(draftOpacity);
    }
  });
  let selectedUiScale = $state(
    clampUiScale(settingsService.currentSettings.appearance.uiScale ?? DEFAULT_UI_SCALE),
  );

  onMount(async () => {
    void archipelagoIconService.init();
    try {
      const records = await discoverExtensions();
      themeExtensions = (records ?? [])
        .filter((r: any) => r.manifest.type === 'theme' && r.enabled)
        .map((r: any) => ({
          id: r.manifest.id,
          name: r.manifest.name,
          author: r.manifest.author ?? undefined,
          version: r.manifest.version,
        }));
      activeThemeId = handler.settings?.appearance?.activeTheme ?? null;
    } catch (e) {
      logService.error(`Failed to load theme extensions: ${e}`);
      feedbackService.report({
        source: 'frontend',
        kind: 'manual',
        severity: 'warning',
        retryable: false,
        context: { message: t('settings.general.error_load_themes') },
      });
    }
  });

  let refreshingIcons = $state(false);

  const archipelagoIconsSubtitle = $derived.by(() => {
    const s = archipelagoIconService.status;
    if (s.nucleoProInstalled) {
      return t('settings.appearance.archipelago_icons_pro', {
        count: s.nucleoProCount.toLocaleString(),
      });
    }
    if (s.nucleoFreeInstalled) {
      return t('settings.appearance.archipelago_icons_free', {
        count: s.nucleoFreeCount.toLocaleString(),
      });
    }
    if (s.archipelagoReachable && !s.externalApiEnabled) {
      return t('settings.appearance.archipelago_icons_api_disabled');
    }
    if (s.archipelagoReachable) {
      return t('settings.appearance.archipelago_icons_no_packs');
    }
    return t('settings.appearance.archipelago_icons_offline');
  });

  async function refreshArchipelagoIcons() {
    if (refreshingIcons) return;
    refreshingIcons = true;
    try {
      await archipelagoIconService.refresh();
    } finally {
      refreshingIcons = false;
    }
  }

  async function selectLaunchView(launchView: 'default' | 'compact') {
    await handler.updateLaunchView(launchView);
    await emit('meridian:launch-view-changed', { launchView });
  }

  async function selectUiScale(scale: number) {
    const clampedScale = clampUiScale(scale);
    const previousScale = selectedUiScale;
    selectedUiScale = clampedScale;

    let saved: boolean;
    try {
      saved = await settingsService.updateSettings('appearance', { uiScale: clampedScale });
    } catch {
      settingsService.currentSettings.appearance.uiScale = previousScale;
      selectedUiScale = previousScale;
      reportUiScaleError();
      return;
    }

    if (!saved) {
      settingsService.currentSettings.appearance.uiScale = previousScale;
      selectedUiScale = previousScale;
      reportUiScaleError();
      return;
    }

    try {
      await setUiScale(clampedScale);
    } catch {
      reportUiScaleError();
    }
  }

  function reportUiScaleError() {
    logService.error('Failed to update interface size');
    feedbackService.report({
      source: 'frontend',
      kind: 'manual',
      severity: 'error',
      retryable: false,
      context: { message: t('settings.general.error_save_interface_size') },
    });
  }

  function getMoreThemes() {
    void emit('meridian:run-command', {
      commandId: 'cmd_store_browse',
      args: { filter: 'themes' },
    });
  }

  async function selectTheme(themeId: string | null) {
    try {
      if (themeId) {
        await applyTheme(themeId);
      } else {
        removeTheme();
      }
      activeThemeId = themeId;
      await settingsService.updateSettings('appearance', { activeTheme: themeId });
      await emit('meridian:theme-changed', { themeId });
    } catch (error) {
      logService.error(`Failed to apply theme ${themeId}: ${error}`);
      feedbackService.report({
        source: 'frontend',
        kind: 'manual',
        severity: 'error',
        retryable: false,
        context: {
          message: themeId
            ? `Could not apply theme "${themeId}"`
            : t('settings.general.error_remove_active_theme'),
        },
      });
    }
  }
</script>

<div id="appearance" class="appearance-sections">
  <SettingsSection title={t('settings.appearance.section_theme')}>
    <SettingsRow
      label={t('settings.appearance.mode')}
      description={t('settings.general.theme_description')}
    >
      <AppearanceThemeSelector
        value={handler.selectedTheme as 'light' | 'dark' | 'system'}
        onchange={(v) => handler.updateThemeSetting(v)}
        wellBackground="secondary"
      />
    </SettingsRow>
    <SettingsRow
      label={t('settings.appearance.theme')}
      description={t('settings.appearance.theme_picker_description')}
    >
      {#snippet below()}
        <ThemePicker
          themes={themeExtensions}
          activeId={activeThemeId}
          onselect={selectTheme}
          ongetmore={getMoreThemes}
        />
      {/snippet}
    </SettingsRow>
  </SettingsSection>

  <SettingsSection title={t('settings.appearance.section_icons')}>
    <SettingsRow
      label={t('settings.appearance.show_launcher_icon')}
      description={t('settings.appearance.show_launcher_icon_description')}
    >
      <Toggle
        checked={settingsService.currentSettings.appearance?.showLauncherIcon ?? true}
        onchange={() => {
          const current = settingsService.currentSettings.appearance?.showLauncherIcon ?? true;
          void settingsService.updateSettings('appearance', {
            showLauncherIcon: !current,
          });
        }}
      />
    </SettingsRow>
    <SettingsRow
      label={t('settings.appearance.archipelago_icons')}
      description={archipelagoIconsSubtitle}
    >
      <div class="icon-controls">
        <button
          type="button"
          class="icon-refresh-btn"
          disabled={refreshingIcons}
          onclick={() => void refreshArchipelagoIcons()}
        >
          {t('settings.appearance.archipelago_icons_refresh')}
        </button>
        <Toggle
          checked={settingsService.currentSettings.appearance?.useArchipelagoIcons ?? true}
          onchange={async () => {
            const current = settingsService.currentSettings.appearance?.useArchipelagoIcons ?? true;
            await settingsService.updateSettings('appearance', {
              useArchipelagoIcons: !current,
            });
            await archipelagoIconService.refresh();
          }}
        />
      </div>
    </SettingsRow>
  </SettingsSection>

  <SettingsSection title={t('settings.appearance.section_window')}>
    <SettingsRow
      label={t('settings.appearance.window_mode')}
      description={t('settings.appearance.window_mode_description')}
    >
      <WindowModeSelector
        value={handler.selectedLaunchView}
        onchange={selectLaunchView}
        wellBackground="primary"
      />
    </SettingsRow>
    <SettingsRow
      label={t('settings.appearance.interface_size_label')}
      description={t('settings.appearance.interface_size_hint')}
    >
      <Select
        value={String(selectedUiScale)}
        options={UI_SCALE_OPTIONS.map((option) => ({
          value: String(option.value),
          label: t(option.labelKey),
        }))}
        onchange={(value) => selectUiScale(Number(value))}
      />
    </SettingsRow>
    <!-- Linux has no native blur to tune. -->
    {#if platform !== 'other'}
      <SettingsRow
        label={t('settings.appearance.window_opacity')}
        description={activeThemeId
          ? t('settings.appearance.window_opacity_theme_hint')
          : t('settings.appearance.window_opacity_description')}
      >
        <SettingsRangeSlider
          {...WINDOW_OPACITY_RANGE}
          value={windowOpacity}
          suffix="%"
          label={t('settings.appearance.window_opacity')}
          disabled={!!activeThemeId}
          onchange={previewWindowOpacity}
          oncommit={commitWindowOpacity}
        />
      </SettingsRow>
    {/if}
    <ListDensitySettings />
    {#if handler.selectedLaunchView === 'compact'}
      <SettingsRow
        label={t('settings.appearance.hide_show_more')}
        description={t('settings.appearance.hide_show_more_description')}
      >
        <Toggle
          checked={!!handler.settings.appearance.hideCompactShowMore}
          onchange={() =>
            settingsService.updateSettings('appearance', {
              hideCompactShowMore: !handler.settings.appearance.hideCompactShowMore,
            })}
        />
      </SettingsRow>
    {/if}
    <SettingsRow
      label={t('settings.appearance.show_running_indicator')}
      description={t('settings.appearance.show_running_indicator_description')}
    >
      <Toggle
        checked={!handler.settings.appearance.hideRunningIndicator}
        onchange={() =>
          settingsService.updateSettings('appearance', {
            hideRunningIndicator: !handler.settings.appearance.hideRunningIndicator,
          })}
      />
    </SettingsRow>
    <SettingsRow
      label={t('settings.appearance.hud_follow_cursor')}
      description={t('settings.appearance.hud_follow_cursor_description')}
    >
      <Toggle
        checked={handler.settings.appearance.hudFollowCursor ?? false}
        onchange={() =>
          settingsService.updateSettings('appearance', {
            hudFollowCursor: !handler.settings.appearance.hudFollowCursor,
          })}
      />
    </SettingsRow>
    <SettingsRow
      label={t('settings.appearance.footer_style')}
      description={t('settings.appearance.footer_style_description')}
    >
      <Select
        value={handler.settings.appearance.footerStyle ?? 'glass'}
        options={[
          { value: 'glass', label: t('settings.appearance.footer_style_glass') },
          { value: 'classic', label: t('settings.appearance.footer_style_classic') },
        ]}
        onchange={(value) =>
          settingsService.updateSettings('appearance', {
            footerStyle: value as 'glass' | 'classic',
          })}
      />
    </SettingsRow>

    <SettingsRow
      label={t('settings.appearance.root_widgets')}
      description={t('settings.appearance.root_widgets_description')}
    >
      <Toggle
        checked={settingsService.currentSettings.widgets?.enabled ?? true}
        onchange={() =>
          settingsService.updateSettings('widgets', {
            enabled: !(settingsService.currentSettings.widgets?.enabled ?? true),
            items: settingsService.currentSettings.widgets?.items ?? [],
          })}
      />
    </SettingsRow>
  </SettingsSection>
</div>

<style>
  .appearance-sections {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }

  .icon-controls {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
  }

  .icon-refresh-btn {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-xs);
    border: var(--border-width-thin) solid var(--border-color);
    background: var(--bg-primary);
    color: var(--text-secondary);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    cursor: default;
    transition:
      background var(--dur-instant) var(--ease-travel),
      color var(--dur-instant) var(--ease-travel);
  }

  .icon-refresh-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .icon-refresh-btn:disabled {
    opacity: 0.55;
  }
</style>
