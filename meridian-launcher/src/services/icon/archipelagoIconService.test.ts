import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../lib/ipc/archipelagoIconCommands', () => ({
  archipelagoIconsStatus: vi.fn(async () => ({
    available: true,
    nucleoProInstalled: true,
    nucleoProCount: 45080,
    nucleoFreeInstalled: true,
    nucleoFreeCount: 1601,
    activePack: 'nucleo_licensed',
  })),
  archipelagoIconResolve: vi.fn(async (name: string) => `<svg data-name="${name}"></svg>`),
  archipelagoIconsClearCache: vi.fn(async () => {}),
}));

vi.mock('../settings/settingsService.svelte', () => ({
  settingsService: {
    currentSettings: {
      appearance: {
        useArchipelagoIcons: true,
      },
    },
  },
}));

import { archipelagoIconService } from './archipelagoIconService.svelte';
import {
  archipelagoIconResolve,
  archipelagoIconsClearCache,
} from '../../lib/ipc/archipelagoIconCommands';
import { settingsService } from '../settings/settingsService.svelte';

beforeEach(() => {
  vi.clearAllMocks();
  archipelagoIconService._resetForTests();
  settingsService.currentSettings.appearance.useArchipelagoIcons = true;
});

describe('archipelagoIconService', () => {
  it('returns null before initialization so tests and startup fallback cleanly', () => {
    expect(archipelagoIconService.getSvg('terminal')).toBeNull();
    expect(archipelagoIconResolve).not.toHaveBeenCalled();
  });

  it('resolves and caches Nucleo Pro SVGs in background once initialized', async () => {
    await archipelagoIconService.init();
    expect(archipelagoIconService.status.nucleoProInstalled).toBe(true);

    expect(archipelagoIconService.getSvg('terminal')).toBeNull();
    await new Promise((r) => setTimeout(r, 10));

    expect(archipelagoIconResolve).toHaveBeenCalledWith('terminal');
    expect(archipelagoIconService.getSvg('terminal')).toBe('<svg data-name="terminal"></svg>');
  });

  it('respects useArchipelagoIcons = false setting', async () => {
    await archipelagoIconService.init();
    settingsService.currentSettings.appearance.useArchipelagoIcons = false;
    expect(archipelagoIconService.getSvg('terminal')).toBeNull();
    expect(archipelagoIconResolve).not.toHaveBeenCalled();
  });

  it('clears cached SVGs on refresh', async () => {
    await archipelagoIconService.init();
    archipelagoIconService.getSvg('search');
    await new Promise((r) => setTimeout(r, 10));
    expect(archipelagoIconService.getSvg('search')).toBe('<svg data-name="search"></svg>');

    await archipelagoIconService.refresh();
    expect(archipelagoIconsClearCache).toHaveBeenCalled();
    expect(Object.keys(archipelagoIconService.svgByName)).toHaveLength(0);
  });
});
