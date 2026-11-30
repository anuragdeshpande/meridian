import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockInvoke = vi.fn();
const mockAppListen = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => mockInvoke(...args) }));
vi.mock('../../lib/ipc/bridgeEvents', () => ({
  appListen: (...args: unknown[]) => mockAppListen(...args),
}));
vi.mock('../feedback/feedbackService.svelte', () => ({
  feedbackService: { report: vi.fn(), showProgress: vi.fn() },
}));
vi.mock('../theme/themeService', () => ({
  themeService: { effectiveTheme: 'dark' },
}));
vi.mock('../extension/viewManager.svelte', () => ({
  viewManager: { navigateToView: vi.fn(), activeViewSubtitle: null },
}));

describe('raycastExtensionService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAppListen.mockResolvedValue(() => {});
  });

  it('launches a view session and cleans up on stopActiveSession', async () => {
    mockInvoke.mockResolvedValueOnce({ sessionId: 'rc_123', mode: 'view' }).mockResolvedValue(null);
    const { raycastExtensionService } = await import('./raycastExtensionService.svelte');

    raycastExtensionService.prepareLaunch('raycast.me.demo', 'index', { q: 'hi' });
    await raycastExtensionService.startViewSession('raycast.me.demo', 'index');

    expect(mockInvoke).toHaveBeenCalledWith(
      'raycast_launch_command',
      expect.objectContaining({
        request: expect.objectContaining({
          extensionId: 'raycast.me.demo',
          commandName: 'index',
          commandMode: 'view',
          arguments: { q: 'hi' },
        }),
      }),
    );
    expect(raycastExtensionService.activeSessionId).toBe('rc_123');

    await raycastExtensionService.stopActiveSession();
    expect(raycastExtensionService.activeSessionId).toBeNull();
    expect(mockInvoke).toHaveBeenCalledWith('raycast_stop_session', { sessionId: 'rc_123' });
  });
});
