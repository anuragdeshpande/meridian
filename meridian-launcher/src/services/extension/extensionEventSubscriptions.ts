import { appListen } from '../../lib/ipc/bridgeEvents';
import { logService } from '../log/logService';
import { isBuiltInFeature } from './extensionDiscovery';
import { extensionIframeManager } from './extensionIframeManager.svelte';
import type { ExtendedManifest } from '../../types/ExtendedManifest';

interface EventSubscriptionDeps {
  isExtensionEnabled: (id: string) => boolean;
  executeCommand: (objectId: string, args?: Record<string, unknown>) => Promise<unknown>;
  reloadExtensions: () => Promise<void>;
  getManifestById: (id: string) => ExtendedManifest | undefined;
}

export class ExtensionEventSubscriptions {
  private unlistenScheduler: (() => void) | null = null;
  private unlistenPreferencesChanged: (() => void) | null = null;
  private unlistenEnabledChanged: (() => void) | null = null;
  private unlistenExtensionsUpdated: (() => void) | null = null;
  private reloadInFlight = false;
  private reloadQueued = false;

  private async triggerCoalescedReload(
    reloadExtensions: () => Promise<void>,
    sourceLabel: string,
  ): Promise<void> {
    if (this.reloadInFlight) {
      this.reloadQueued = true;
      return;
    }
    this.reloadInFlight = true;
    try {
      do {
        this.reloadQueued = false;
        try {
          await reloadExtensions();
        } catch (err) {
          logService.error(`Failed to reload extensions after ${sourceLabel}: ${err}`);
        }
      } while (this.reloadQueued);
    } finally {
      this.reloadInFlight = false;
    }
  }

  async subscribe(deps: EventSubscriptionDeps): Promise<void> {
    this.unlistenScheduler = await appListen<{ extensionId: string; commandId: string }>(
      'meridian:scheduler:tick',
      async (event) => {
        await this.handleScheduledTick(
          event.payload.extensionId,
          event.payload.commandId,
          deps.isExtensionEnabled,
          deps.executeCommand,
        );
      },
    );

    this.unlistenPreferencesChanged = await appListen<{ extensionId: string }>(
      'meridian:preferences-changed',
      async (event) => {
        const extensionId = event.payload?.extensionId;
        if (!extensionId) return;

        const { extensionPreferencesService } =
          await import('./extensionPreferencesService.svelte');
        extensionPreferencesService.invalidateCache(extensionId);

        try {
          await this.handlePreferencesChanged(
            extensionId,
            deps.getManifestById,
            deps.reloadExtensions,
          );
        } catch (err) {
          logService.error(
            `Failed to reload extension ${extensionId} after preferences change: ${err}`,
          );
        }
      },
    );

    // Enable/disable is toggled from the settings window, but this window
    // owns the extension host — Rust broadcasts the change so the host
    // reloads to match. Coalesced: a toggle burst runs one reload plus at
    // most one trailing reload.
    this.unlistenEnabledChanged = await appListen<{ extensionId: string; enabled: boolean }>(
      'meridian:extension-enabled-changed',
      () => this.triggerCoalescedReload(deps.reloadExtensions, 'enabled-change'),
    );

    // Extensions installed, imported (e.g. Raycast), updated, or removed
    // from another window (such as Settings) emit `extensions_updated`.
    this.unlistenExtensionsUpdated = await appListen('extensions_updated', () =>
      this.triggerCoalescedReload(deps.reloadExtensions, 'extensions_updated'),
    );
  }

  unsubscribe(): void {
    this.unlistenScheduler?.();
    this.unlistenScheduler = null;
    this.unlistenPreferencesChanged?.();
    this.unlistenPreferencesChanged = null;
    this.unlistenEnabledChanged?.();
    this.unlistenEnabledChanged = null;
    this.unlistenExtensionsUpdated?.();
    this.unlistenExtensionsUpdated = null;
  }

  private async handleScheduledTick(
    extensionId: string,
    commandId: string,
    isExtensionEnabled: (id: string) => boolean,
    executeCommand: (objectId: string, args?: Record<string, unknown>) => Promise<unknown>,
  ): Promise<void> {
    if (!isExtensionEnabled(extensionId)) return;

    const objectId = `cmd_${extensionId}_${commandId}`;
    logService.debug(`[Scheduler] Executing scheduled command: ${objectId}`);

    try {
      await executeCommand(objectId, { scheduledTick: true });
    } catch (error) {
      logService.error(`[Scheduler] Failed to execute ${objectId}: ${error}`);
    }
  }

  private async handlePreferencesChanged(
    extensionId: string,
    getManifestById: (id: string) => ExtendedManifest | undefined,
    reloadExtensions: () => Promise<void>,
  ): Promise<void> {
    const manifest = getManifestById(extensionId);
    if (!manifest) return;

    const { extensionPreferencesService } = await import('./extensionPreferencesService.svelte');
    const bundle = await extensionPreferencesService.getEffectivePreferences(extensionId);

    if (isBuiltInFeature(extensionId)) {
      await reloadExtensions();
    } else {
      extensionIframeManager.sendPreferencesToExtension(extensionId, {
        extension: bundle.extension,
        commands: bundle.commands,
      });
    }
  }
}
