import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';
import { widgetService, DEFAULT_WIDGET_SLOTS } from './widgetService.svelte';

const {
  mockCalendarStatus,
  mockCalendarRequest,
  mockCalendarListEvents,
  mockSystemSnapshot,
  mockListRaycastWidgets,
  mockUpdateSettings,
  mockSettingsState,
  mockListeners,
} = vi.hoisted(() => {
  const mockSettingsState = {
    appearance: { theme: 'dark' as 'dark' | 'light' },
    widgets: {
      enabled: true,
      items: [
        { id: 'slot-clock', widgetId: 'builtin.clock', size: 'small' },
        { id: 'slot-media', widgetId: 'builtin.media', size: 'medium' },
        { id: 'slot-timers', widgetId: 'builtin.timers', size: 'small' },
      ] as WidgetSlotConfig[],
    },
  };
  return {
    mockCalendarStatus: vi.fn().mockResolvedValue('notDetermined'),
    mockCalendarRequest: vi.fn().mockResolvedValue('granted'),
    mockCalendarListEvents: vi.fn().mockResolvedValue([]),
    mockSystemSnapshot: vi.fn().mockResolvedValue({
      cpuPercent: 22,
      memoryUsedGb: 10.2,
      memoryTotalGb: 24,
      memoryPercent: 42.5,
      batteryPercent: 85,
      batteryCharging: true,
    }),
    mockListRaycastWidgets: vi.fn().mockResolvedValue([
      {
        extensionId: 'raycast.acme.demo',
        extensionTitle: 'Demo',
        widgetName: 'status',
        title: 'Demo Status',
        description: 'Demo live card',
        icon: null,
        intervalSecs: 60,
      },
    ]),
    mockUpdateSettings: vi.fn(async (_section: string, values: any) => {
      mockSettingsState.widgets = { ...mockSettingsState.widgets, ...values };
      return true;
    }),
    mockSettingsState,
    mockListeners: new Map<string, (ev: { payload: any }) => void>(),
  };
});

vi.mock('../../lib/ipc/raycastExtensionCommands', () => ({
  raycastLaunchCommand: vi.fn().mockResolvedValue({ sessionId: 'rc_wdg_1', mode: 'widget' }),
  raycastStopSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../lib/ipc/commands', () => ({
  calendarAccessStatus: mockCalendarStatus,
  calendarRequestAccess: mockCalendarRequest,
  calendarListEvents: mockCalendarListEvents,
  clipboardListInitial: vi.fn().mockResolvedValue({ favorites: [], recent: [] }),
  clipboardGetItem: vi.fn().mockResolvedValue(null),
  getSystemMetricsSnapshot: mockSystemSnapshot,
  listRaycastWidgets: mockListRaycastWidgets,
  mediaControl: vi.fn().mockResolvedValue(true),
  mediaGetNowPlaying: vi.fn().mockResolvedValue(null),
  timerCancel: vi.fn().mockResolvedValue(true),
  timerList: vi.fn().mockResolvedValue([]),
  timerSchedule: vi.fn().mockResolvedValue('t-1'),
}));

vi.mock('../../lib/ipc/bridgeEvents', () => ({
  appListen: vi.fn(async (event: string, cb: (ev: { payload: any }) => void) => {
    mockListeners.set(event, cb);
    return () => {
      mockListeners.delete(event);
    };
  }),
}));

vi.mock('../../services/settings/settingsService.svelte', () => ({
  settingsService: {
    currentSettings: mockSettingsState,
    updateSettings: mockUpdateSettings,
  },
}));

vi.mock('../../services/extension/viewManager.svelte', () => ({
  viewManager: { navigateToView: vi.fn() },
}));

vi.mock('../../services/log/logService', () => ({
  logService: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@tauri-apps/plugin-clipboard-x-api', () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../scripts/dispatch', () => ({
  dispatchScriptCommand: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../scripts/scriptsManager.svelte', () => ({
  scriptsManager: { scripts: [] },
}));

vi.mock('../notes/noteStore.svelte', () => ({
  noteStore: {
    init: vi.fn().mockResolvedValue(undefined),
    getAll: vi.fn().mockReturnValue([]),
  },
}));

describe('widgetService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListeners.clear();
    mockSettingsState.widgets = {
      enabled: true,
      items: DEFAULT_WIDGET_SLOTS.map((s) => ({ ...s })),
    };
    widgetService.snapshots = {};
    widgetService.destroy();
  });

  it('never prompts for calendar permission when status is notDetermined', async () => {
    await widgetService.refreshSlot('builtin.calendar');
    expect(mockCalendarStatus).toHaveBeenCalledWith('calendar');
    expect(mockCalendarRequest).not.toHaveBeenCalled();
    expect(mockCalendarListEvents).not.toHaveBeenCalled();
    expect(widgetService.snapshots['builtin.calendar']?.template).toMatchObject({
      kind: 'status',
      title: 'Calendar Locked',
    });
  });

  it('adds, resizes, reorders, removes, and resets slots', async () => {
    const added = await widgetService.addWidget('builtin.system', 'large');
    expect(added).not.toBeNull();
    expect(widgetService.slots).toHaveLength(4);
    expect(added?.size).toBe('large');

    await widgetService.resizeSlot(added!.id, 'medium');
    expect(widgetService.slots.find((s) => s.id === added!.id)?.size).toBe('medium');

    await widgetService.moveSlot(added!.id, -1);
    expect(widgetService.slots[2].id).toBe(added!.id);

    await widgetService.removeSlot(added!.id);
    expect(widgetService.slots).toHaveLength(3);

    await widgetService.resetToDefaults();
    expect(widgetService.slots.map((s) => s.widgetId)).toEqual([
      'builtin.clock',
      'builtin.media',
      'builtin.timers',
    ]);
  });

  it('preserves previous Raycast widget snapshot while isLoading is true', async () => {
    await widgetService.init();
    const rayWidgetId = 'raycast:raycast.acme.demo:status';
    await widgetService.refreshSlot(rayWidgetId);

    const listener = mockListeners.get('meridian:raycast:widget-update');
    expect(listener).toBeDefined();

    listener!({
      payload: {
        sessionId: 'rc_wdg_raycast.acme.demo_status',
        isLoading: false,
        tree: [
          {
            id: 1,
            type: 'rc-navigation',
            props: {},
            children: [
              {
                id: 2,
                type: 'Widget.Status',
                props: { title: 'Loaded V1', subtitle: 'OK' },
                children: [],
              },
            ],
          },
        ],
      },
    });
    expect(widgetService.snapshots[rayWidgetId]?.template).toMatchObject({
      kind: 'status',
      title: 'Loaded V1',
    });
    expect(widgetService.snapshots[rayWidgetId]?.isLoading).toBe(false);

    listener!({
      payload: {
        sessionId: 'rc_wdg_raycast.acme.demo_status',
        isLoading: true,
        tree: [
          {
            id: 1,
            type: 'rc-navigation',
            props: {},
            children: [
              {
                id: 2,
                type: 'Widget.Status',
                props: { title: 'Flicker', subtitle: '...' },
                children: [],
              },
            ],
          },
        ],
      },
    });
    expect(widgetService.snapshots[rayWidgetId]?.template).toMatchObject({
      title: 'Loaded V1',
    });
    expect(widgetService.snapshots[rayWidgetId]?.isLoading).toBe(true);
  });
});
