import {
  archipelagoIconResolve,
  archipelagoIconsClearCache,
  archipelagoIconsStatus,
  type ArchipelagoIconsStatus,
} from '../../lib/ipc/archipelagoIconCommands';
import { settingsService } from '../settings/settingsService.svelte';

const DEFAULT_STATUS: ArchipelagoIconsStatus = {
  available: false,
  archipelagoReachable: false,
  externalApiEnabled: false,
  nucleoProInstalled: false,
  nucleoProCount: 0,
  nucleoFreeInstalled: false,
  nucleoFreeCount: 0,
  activePack: null,
};

class ArchipelagoIconServiceClass {
  initialized = $state(false);
  status = $state<ArchipelagoIconsStatus>({ ...DEFAULT_STATUS });
  svgByName = $state<Record<string, string | null>>({});

  private inFlight = new Set<string>();
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const fetched = await archipelagoIconsStatus();
        this.status = fetched ?? { ...DEFAULT_STATUS };
      } catch {
        this.status = { ...DEFAULT_STATUS };
      } finally {
        this.initialized = true;
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  async refresh(): Promise<void> {
    this.svgByName = {};
    this.inFlight.clear();
    await archipelagoIconsClearCache().catch(() => {});
    try {
      const fetched = await archipelagoIconsStatus();
      this.status = fetched ?? { ...DEFAULT_STATUS };
    } catch {
      this.status = { ...DEFAULT_STATUS };
    }
    this.initialized = true;
  }

  getSvg(name: string): string | null {
    if (!this.initialized || !this.status.available) return null;
    if (settingsService.currentSettings.appearance?.useArchipelagoIcons === false) {
      return null;
    }

    const key = name.trim();
    if (!key) return null;

    if (Object.prototype.hasOwnProperty.call(this.svgByName, key)) {
      return this.svgByName[key];
    }

    if (!this.inFlight.has(key)) {
      this.inFlight.add(key);
      void this.resolveInBackground(key);
    }
    return null;
  }

  private async resolveInBackground(key: string): Promise<void> {
    try {
      const svg = await archipelagoIconResolve(key);
      this.svgByName = { ...this.svgByName, [key]: svg ?? null };
    } catch {
      this.svgByName = { ...this.svgByName, [key]: null };
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** Reset service state for unit tests. */
  _resetForTests(): void {
    this.initialized = false;
    this.status = { ...DEFAULT_STATUS };
    this.svgByName = {};
    this.inFlight.clear();
    this.initPromise = null;
  }
}

export const archipelagoIconService = new ArchipelagoIconServiceClass();
