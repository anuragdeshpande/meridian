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

  it('captures early render events emitted before raycast_launch_command resolves', async () => {
    let renderListener: ((ev: { payload: any }) => void) | undefined;
    mockAppListen.mockImplementation(async (eventName: string, handler: any) => {
      if (eventName === 'meridian:raycast:render') renderListener = handler;
      return () => {};
    });

    vi.resetModules();
    const { raycastExtensionService } = await import('./raycastExtensionService.svelte');

    let resolveLaunch!: (val: { sessionId: string; mode: string }) => void;
    mockInvoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLaunch = resolve;
        }),
    );

    const launchPromise = raycastExtensionService.startViewSession('raycast.me.demo', 'index');
    await vi.waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        'raycast_launch_command',
        expect.objectContaining({
          request: expect.objectContaining({
            sessionId: expect.stringMatching(/^rc_/),
          }),
        }),
      );
    });

    const sentSessionId = mockInvoke.mock.calls[0][1].request.sessionId;
    expect(renderListener).toBeDefined();
    renderListener!({
      payload: {
        sessionId: sentSessionId,
        stackDepth: 1,
        tree: [{ id: 1, type: 'List', props: {}, children: [] }],
      },
    });

    expect(raycastExtensionService.tree).toHaveLength(1);
    expect(raycastExtensionService.isLoading).toBe(false);

    resolveLaunch({ sessionId: sentSessionId, mode: 'view' });
    await launchPromise;

    mockInvoke.mockResolvedValueOnce(null);
    await raycastExtensionService.stopActiveSession();
  });

  it('honors popToRootType=suspended vs default on window.close host action', async () => {
    let hostActionListener: ((ev: { payload: any }) => void) | undefined;
    mockAppListen.mockImplementation(async (eventName: string, handler: any) => {
      if (eventName === 'meridian:raycast:host-action') hostActionListener = handler;
      return () => {};
    });
    const mockReset = vi.fn();
    vi.doMock('../../lib/launcher/launcherReset', () => ({
      resetLauncherState: mockReset,
    }));

    vi.resetModules();
    const { raycastExtensionService } = await import('./raycastExtensionService.svelte');
    await raycastExtensionService.ensureListeners();
    expect(hostActionListener).toBeDefined();

    mockInvoke.mockResolvedValue(null);
    hostActionListener!({
      payload: {
        method: 'window.close',
        extensionId: 'raycast.khasbilegt.1password',
        params: { popToRootType: 'suspended' },
      },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(mockInvoke).toHaveBeenCalledWith('hide', undefined);
    expect(mockReset).not.toHaveBeenCalled();

    hostActionListener!({
      payload: {
        method: 'window.close',
        extensionId: 'raycast.khasbilegt.1password',
        params: {},
      },
    });
    await vi.waitFor(() => {
      expect(mockReset).toHaveBeenCalledTimes(1);
    });
  });

  it('launches menu-bar commands only for enabled opted-in raycast extensions', async () => {
    vi.resetModules();
    const { raycastExtensionService } = await import('./raycastExtensionService.svelte');
    mockInvoke.mockResolvedValue({ sessionId: 'rc_mb_1', mode: 'menu-bar' });

    await raycastExtensionService.startOptedInMenuBarCommands(
      [
        {
          manifest: { id: 'raycast.doist.todoist' } as any,
          enabled: true,
          isBuiltIn: false,
          path: '/tmp/a',
          runtimeKind: 'raycast',
          menuBarCommands: ['menu-bar'],
        },
        {
          manifest: { id: 'raycast.nhojb.brew' } as any,
          enabled: true,
          isBuiltIn: false,
          path: '/tmp/b',
          runtimeKind: 'raycast',
          menuBarCommands: ['services-menu'],
        },
        {
          manifest: { id: 'raycast.disabled' } as any,
          enabled: false,
          isBuiltIn: false,
          path: '/tmp/c',
          runtimeKind: 'raycast',
          menuBarCommands: ['menu-bar'],
        },
      ],
      {
        'raycast.doist.todoist': true,
        'raycast.nhojb.brew': false,
        'raycast.disabled': true,
      },
    );

    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith(
      'raycast_launch_command',
      expect.objectContaining({
        request: expect.objectContaining({
          extensionId: 'raycast.doist.todoist',
          commandName: 'menu-bar',
          commandMode: 'menu-bar',
          launchType: 'background',
        }),
      }),
    );
  });
});
