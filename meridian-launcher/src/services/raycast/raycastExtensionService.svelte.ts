import type { UnlistenFn } from '@tauri-apps/api/event';
import { appListen } from '../../lib/ipc/bridgeEvents';
import * as commands from '../../lib/ipc/commands';
import {
  raycastConfirmReply,
  raycastDispatchEvent,
  raycastLaunchCommand,
  raycastPopNavigation,
  raycastStopSession,
} from '../../lib/ipc/raycastExtensionCommands';
import { resetLauncherState } from '../../lib/launcher/launcherReset';
import type { ExtensionRecord } from '../../types/ExtensionRecord';
import { feedbackService } from '../feedback/feedbackService.svelte';
import { logService } from '../log/logService';
import { searchStores } from '../search/stores/search.svelte';
import { viewManager } from '../extension/viewManager.svelte';
import type { SerializedVNode } from '../../components/raycast/types';

function detectAppearance(): 'light' | 'dark' {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: light)').matches
  ) {
    return 'light';
  }
  return 'dark';
}

export interface RaycastConfirmState {
  confirmId: string;
  title: string;
  message?: string;
  primaryActionTitle: string;
  primaryActionStyle?: string;
  dismissActionTitle: string;
}

interface PendingLaunch {
  extensionId: string;
  commandName: string;
  args?: Record<string, unknown>;
}

class RaycastExtensionServiceClass {
  activeSessionId = $state<string | null>(null);
  activeExtensionId = $state<string | null>(null);
  activeCommandName = $state<string | null>(null);
  tree = $state<SerializedVNode[]>([]);
  stackDepth = $state<number>(1);
  navigationTitle = $state<string | null>(null);
  isLoading = $state<boolean>(false);
  error = $state<string | null>(null);
  confirmDialog = $state<RaycastConfirmState | null>(null);

  private pendingLaunch: PendingLaunch | null = null;
  private listenersReady = false;
  private unlisteners: UnlistenFn[] = [];
  private activeToastProgress: { dismiss: () => Promise<void> } | null = null;

  async ensureListeners(): Promise<void> {
    if (this.listenersReady) return;
    this.listenersReady = true;

    try {
      const u1 = await appListen<{
        sessionId: string;
        stackDepth?: number;
        tree: SerializedVNode[];
        navigationTitle?: string;
      }>('meridian:raycast:render', ({ payload }) => {
        if (!payload || payload.sessionId !== this.activeSessionId) return;
        this.tree = payload.tree ?? [];
        this.stackDepth = payload.stackDepth ?? 1;
        this.navigationTitle = payload.navigationTitle ?? null;
        this.isLoading = false;
        this.error = null;
      });

      const u2 = await appListen<{ sessionId: string; error?: string }>(
        'meridian:raycast:done',
        ({ payload }) => {
          if (!payload || payload.sessionId !== this.activeSessionId) return;
          this.isLoading = false;
          if (payload.error) {
            this.error = payload.error;
          }
        },
      );

      const u3 = await appListen<{
        action: 'show' | 'hide';
        extensionId: string;
        toast: { style?: string; title?: string; message?: string };
      }>('meridian:raycast:toast', ({ payload }) => {
        if (!payload) return;
        if (payload.action === 'hide') {
          if (this.activeToastProgress) {
            void this.activeToastProgress.dismiss();
            this.activeToastProgress = null;
          }
          return;
        }
        const style = payload.toast?.style ?? 'success';
        const title = payload.toast?.title ?? '';
        const message = payload.toast?.message;
        if (style === 'animated') {
          void feedbackService
            .showProgress({ title: message ? `${title} — ${message}` : title })
            .then((h) => {
              this.activeToastProgress = h;
            });
          return;
        }
        void feedbackService.report({
          source: 'extension',
          extensionId: payload.extensionId,
          kind: style === 'failure' ? 'extension_error' : 'info',
          severity: style === 'failure' ? 'error' : 'info',
          retryable: false,
          context: {
            message: message ? `${title}: ${message}` : title,
          },
        });
      });

      const u4 = await appListen<RaycastConfirmState>('meridian:raycast:confirm', ({ payload }) => {
        if (!payload) return;
        this.confirmDialog = payload;
      });

      const u5 = await appListen<{
        method: string;
        extensionId: string;
        params?: Record<string, unknown>;
      }>('meridian:raycast:host-action', ({ payload }) => {
        if (!payload) return;
        switch (payload.method) {
          case 'window.close':
            if (payload.params?.popToRootType === 'suspended') {
              void commands.hideWindow();
            } else {
              void commands.hideWindow().then(resetLauncherState);
            }
            break;
          case 'window.popToRoot':
            if (payload.params?.clearSearchBar) {
              searchStores.query = '';
            }
            resetLauncherState();
            break;
          case 'window.clearSearchBar':
            searchStores.query = '';
            break;
          case 'preferences.open':
            void commands.showSettingsWindow('extensions', payload.extensionId);
            break;
          case 'command.launch': {
            const targetCmd = payload.params?.name;
            if (typeof targetCmd === 'string') {
              void this.launchOrDispatchByName(
                payload.extensionId,
                targetCmd,
                payload.params?.arguments as Record<string, unknown> | undefined,
              );
            }
            break;
          }
          case 'command.updateMetadata': {
            const subtitle = payload.params?.subtitle;
            viewManager.activeViewSubtitle = typeof subtitle === 'string' ? subtitle : null;
            break;
          }
        }
      });

      this.unlisteners.push(u1, u2, u3, u4, u5);
    } catch (err) {
      logService.error(`[RaycastExtensionService] failed attaching listeners: ${err}`);
    }
  }

  private async launchOrDispatchByName(
    extensionId: string,
    commandName: string,
    args?: Record<string, unknown>,
  ): Promise<void> {
    this.prepareLaunch(extensionId, commandName, args);
    viewManager.navigateToView(`${extensionId}/${commandName}`, { searchable: true });
  }

  prepareLaunch(extensionId: string, commandName: string, args?: Record<string, unknown>): void {
    this.pendingLaunch = { extensionId, commandName, args };
  }

  async startViewSession(extensionId: string, commandName: string): Promise<void> {
    await this.ensureListeners();

    // Stop any previous active foreground session cleanly
    if (this.activeSessionId) {
      const prev = this.activeSessionId;
      this.activeSessionId = null;
      void raycastStopSession(prev).catch(() => {});
    }

    const pending =
      this.pendingLaunch &&
      this.pendingLaunch.extensionId === extensionId &&
      this.pendingLaunch.commandName === commandName
        ? this.pendingLaunch
        : null;
    this.pendingLaunch = null;

    const clientSessionId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `rc_${crypto.randomUUID()}`
        : `rc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    // Assign activeSessionId before awaiting IPC so early synchronous render
    // frames emitted by the host are never discarded during the round-trip.
    this.activeSessionId = clientSessionId;
    this.activeExtensionId = extensionId;
    this.activeCommandName = commandName;
    this.tree = [];
    this.stackDepth = 1;
    this.navigationTitle = null;
    this.error = null;
    this.isLoading = true;
    this.confirmDialog = null;

    try {
      const appearance = detectAppearance();
      const resp = await raycastLaunchCommand({
        sessionId: clientSessionId,
        extensionId,
        commandName,
        commandMode: 'view',
        arguments: pending?.args,
        appearance,
        launchType: 'userInitiated',
      });
      if (resp?.sessionId && this.activeSessionId === clientSessionId) {
        this.activeSessionId = resp.sessionId;
      }
    } catch (err) {
      if (this.activeSessionId === clientSessionId) {
        this.activeSessionId = null;
      }
      this.isLoading = false;
      this.error = err instanceof Error ? err.message : String(err);
    }
  }

  async runBackgroundCommand(
    extensionId: string,
    commandName: string,
    args?: Record<string, unknown>,
    mode?: 'no-view' | 'menu-bar',
  ): Promise<void> {
    await this.ensureListeners();
    const appearance = detectAppearance();
    await raycastLaunchCommand({
      extensionId,
      commandName,
      commandMode: mode,
      arguments: args,
      appearance,
      launchType: 'userInitiated',
    });
  }

  async startOptedInMenuBarCommands(
    records: ExtensionRecord[],
    menuBarEnabled: Record<string, boolean>,
  ): Promise<void> {
    await this.ensureListeners();
    for (const rec of records) {
      if (!rec.enabled || rec.runtimeKind !== 'raycast') continue;
      if (menuBarEnabled[rec.manifest.id] !== true) continue;
      const menuBarCommands = rec.menuBarCommands ?? [];
      for (const commandName of menuBarCommands) {
        try {
          await raycastLaunchCommand({
            extensionId: rec.manifest.id,
            commandName,
            commandMode: 'menu-bar',
            launchType: 'background',
          });
        } catch (err) {
          logService.warn(
            `[Raycast] failed starting menu-bar command ${rec.manifest.id}/${commandName}: ${err}`,
          );
        }
      }
    }
  }

  async dispatchEvent(
    callbackId: string | null,
    args: unknown[] = [],
    sessionIdOverride?: string,
  ): Promise<void> {
    const targetSid = sessionIdOverride ?? this.activeSessionId;
    if (!callbackId || !targetSid) return;
    await raycastDispatchEvent(targetSid, callbackId, args);
  }

  async popNavigation(): Promise<boolean> {
    if (!this.activeSessionId || this.stackDepth <= 1) return false;
    await raycastPopNavigation(this.activeSessionId);
    return true;
  }

  async stopActiveSession(): Promise<void> {
    const sid = this.activeSessionId;
    this.activeSessionId = null;
    this.activeExtensionId = null;
    this.activeCommandName = null;
    this.tree = [];
    this.stackDepth = 1;
    this.navigationTitle = null;
    this.isLoading = false;
    this.error = null;
    this.confirmDialog = null;
    if (sid) {
      await raycastStopSession(sid).catch(() => {});
    }
  }

  async answerConfirm(confirmed: boolean): Promise<void> {
    const dlg = this.confirmDialog;
    this.confirmDialog = null;
    if (!dlg) return;
    await raycastConfirmReply(dlg.confirmId, confirmed);
  }
}

export const raycastExtensionService = new RaycastExtensionServiceClass();
