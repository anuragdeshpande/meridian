// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import type { RaycastDeeplinkStatus } from '../../lib/ipc/raycastExtensionCommands';

const mockDeeplinkStatus = vi.fn<() => Promise<RaycastDeeplinkStatus | null>>();
const mockSetDeeplinkEnabled = vi.fn<(enabled: boolean) => Promise<RaycastDeeplinkStatus | null>>();
const mockScan = vi.fn().mockResolvedValue([]);
const mockRuntimeStatus = vi.fn().mockResolvedValue({
  runtimeAvailable: true,
  runtimeKind: 'node',
  runtimePath: '/usr/local/bin/node',
  hostScriptAvailable: true,
  hostScriptPath: '/tmp/host.cjs',
});

vi.mock('../../lib/ipc/raycastExtensionCommands', () => ({
  raycastScanInstalledExtensions: () => mockScan(),
  raycastRuntimeStatus: () => mockRuntimeStatus(),
  raycastDeeplinkStatus: () => mockDeeplinkStatus(),
  raycastSetDeeplinkEnabled: (enabled: boolean) => mockSetDeeplinkEnabled(enabled),
  raycastImportExtensions: vi.fn(),
  raycastImportAllInstalledExtensions: vi.fn(),
}));

vi.mock('../../lib/ipc/commands', () => ({
  portalPickPath: vi.fn(),
  setFocusLock: vi.fn(),
}));

vi.mock('../../services/extension/extensionManager.svelte', () => ({
  default: {
    reloadExtensions: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../services/log/logService', () => ({
  logService: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import RaycastExtensionImporter from './RaycastExtensionImporter.svelte';

describe('RaycastExtensionImporter deeplink toggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeeplinkStatus.mockResolvedValue({
      enabled: false,
      raycastInstalled: true,
      raycastHandler: 'com.raycast.macos',
      comRaycastHandler: 'com.raycast.macos',
      asyarBundleId: 'com.asyar.launcher',
    });
    mockSetDeeplinkEnabled.mockImplementation(async (enabled) => ({
      enabled,
      raycastInstalled: true,
      raycastHandler: enabled ? 'com.asyar.launcher' : 'com.raycast.macos',
      comRaycastHandler: enabled ? 'com.asyar.launcher' : 'com.raycast.macos',
      asyarBundleId: 'com.asyar.launcher',
    }));
  });

  it('defaults to OFF with no Raycast conflict warning and warns when toggled ON', async () => {
    render(RaycastExtensionImporter);

    const checkbox = await screen.findByRole('checkbox');
    await waitFor(() => {
      expect(mockDeeplinkStatus).toHaveBeenCalledTimes(1);
    });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();

    await fireEvent.click(checkbox);

    await waitFor(() => {
      expect(mockSetDeeplinkEnabled).toHaveBeenCalledWith(true);
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Raycast is installed on this Mac');

    await fireEvent.click(checkbox);

    await waitFor(() => {
      expect(mockSetDeeplinkEnabled).toHaveBeenCalledWith(false);
    });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  it('shows general warning when enabled on a machine without Raycast installed', async () => {
    mockDeeplinkStatus.mockResolvedValue({
      enabled: true,
      raycastInstalled: false,
      raycastHandler: 'com.asyar.launcher',
      comRaycastHandler: 'com.asyar.launcher',
      asyarBundleId: 'com.asyar.launcher',
    });

    render(RaycastExtensionImporter);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('may break Raycast if installed');
  });
});
