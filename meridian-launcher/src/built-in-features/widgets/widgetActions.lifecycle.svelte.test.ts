/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, untrack } from 'svelte';
import { actionService } from '../../services/action/actionService.svelte';
import { widgetService } from './widgetService.svelte';
import { buildWidgetActions } from './widgetActions';
import type { WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';

const { mockSettingsState } = vi.hoisted(() => ({
  mockSettingsState: {
    appearance: { theme: 'dark' as 'dark' | 'light' },
    widgets: {
      enabled: true,
      items: [
        { id: 'slot-clock', widgetId: 'builtin.clock', size: 'small' },
        { id: 'slot-media', widgetId: 'builtin.media', size: 'medium' },
        { id: 'slot-timers', widgetId: 'builtin.timers', size: 'small' },
      ] as WidgetSlotConfig[],
    },
  },
}));

vi.mock('../../services/log/logService', () => ({
  logService: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('../../services/search/SearchService', () => ({ searchService: { resetIndex: vi.fn() } }));
vi.mock('tauri-plugin-clipboard-x-api', () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../services/search/searchOrchestrator.svelte', () => ({
  searchOrchestrator: { items: [] },
}));
vi.mock('../../services/search/stores/search.svelte', () => ({
  searchStores: { selectedIndex: 0, query: '' },
}));
vi.mock('../../services/feedback/feedbackService.svelte', () => ({
  feedbackService: { showHUD: vi.fn(), confirmAlert: vi.fn(), report: vi.fn() },
}));
vi.mock('../../services/application/applicationService', () => ({
  applicationService: { uninstallApplication: vi.fn() },
}));
vi.mock('../../services/extension/commandService.svelte', () => ({ commandService: {} }));
vi.mock('../../services/settings/settingsService.svelte', () => ({
  settingsService: {
    currentSettings: mockSettingsState,
    updateSettings: vi.fn().mockResolvedValue(true),
  },
}));
vi.mock('../../services/extension/viewManager.svelte', () => ({
  viewManager: { navigateToView: vi.fn() },
}));
vi.mock('../../lib/ipc/raycastExtensionCommands', () => ({
  raycastLaunchCommand: vi.fn(),
  raycastStopSession: vi.fn(),
}));
vi.mock('../../lib/ipc/bridgeEvents', () => ({
  appListen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock('../../lib/ipc/commands', () => ({
  calendarAccessStatus: vi.fn().mockResolvedValue('granted'),
  calendarRequestAccess: vi.fn().mockResolvedValue('granted'),
  calendarListEvents: vi.fn().mockResolvedValue([]),
  clipboardListInitial: vi.fn().mockResolvedValue({ favorites: [], recent: [] }),
  clipboardGetItem: vi.fn().mockResolvedValue(null),
  getSystemMetricsSnapshot: vi.fn().mockResolvedValue(null),
  listRaycastWidgets: vi.fn().mockResolvedValue([]),
  mediaControl: vi.fn().mockResolvedValue(true),
  mediaGetNowPlaying: vi.fn().mockResolvedValue(null),
  timerCancel: vi.fn().mockResolvedValue(true),
  timerList: vi.fn().mockResolvedValue([]),
  timerSchedule: vi.fn().mockResolvedValue('t-1'),
}));

let disposeRoot: (() => void) | null = null;

afterEach(() => {
  disposeRoot?.();
  disposeRoot = null;
  widgetService.exitFocus();
  for (const action of actionService.getAllActions()) {
    if (action.id.startsWith('widget:')) {
      actionService.unregisterAction(action.id);
    }
  }
});

describe('widget focus Svelte 5 $effect lifecycle', () => {
  it('registers and unregisters widget actions cleanly on ArrowUp -> ArrowRight -> ArrowDown', () => {
    let effectRuns = 0;

    disposeRoot = $effect.root(() => {
      $effect(() => {
        if (!widgetService.focusActive) return;
        const slot = widgetService.getSelectedSlot();
        if (!slot) return;
        const slots = widgetService.slots;
        const slotIdx = slots.findIndex((s) => s.id === slot.id);
        const def = widgetService.getDefinition(slot.widgetId);
        const snap = widgetService.snapshots[slot.widgetId];
        const selectedItemIdx = widgetService.selectedItemIndex;

        effectRuns += 1;
        const actions = buildWidgetActions(
          slot,
          slotIdx,
          slots.length,
          def,
          snap,
          selectedItemIdx,
          {
            onRefresh: vi.fn(),
            onMove: vi.fn(),
            onResize: vi.fn(),
            onRemove: vi.fn(),
            onManage: vi.fn(),
            onHideAll: vi.fn(),
            onCycleItem: vi.fn(),
          },
        );

        const registeredIds: string[] = [];
        untrack(() => {
          for (const action of actions) {
            actionService.registerAction(action);
            registeredIds.push(action.id);
          }
        });

        return () => {
          untrack(() => {
            for (const id of registeredIds) {
              actionService.unregisterAction(id);
            }
          });
        };
      });
    });

    flushSync();
    expect(effectRuns).toBe(0);
    expect(actionService.filteredActions.some((a) => a.id.startsWith('widget:'))).toBe(false);

    // ArrowUp from row 0: enter widget focus
    widgetService.enterFocus();
    flushSync();
    expect(effectRuns).toBe(1);
    expect(widgetService.selectedSlotId).toBe('slot-clock');
    expect(actionService.filteredActions.some((a) => a.id === 'widget:remove')).toBe(true);
    expect(actionService.filteredActions.some((a) => a.id === 'widget:move-left')).toBe(false);
    expect(actionService.filteredActions.some((a) => a.id === 'widget:move-right')).toBe(true);

    // ArrowRight to middle widget: re-runs once, updates available actions cleanly
    expect(widgetService.moveFocus('right')).toBe('moved');
    flushSync();
    expect(effectRuns).toBe(2);
    expect(widgetService.selectedSlotId).toBe('slot-media');
    expect(actionService.filteredActions.some((a) => a.id === 'widget:move-left')).toBe(true);
    expect(actionService.filteredActions.some((a) => a.id === 'widget:move-right')).toBe(true);

    // ArrowDown past bottom edge: exits focus back to search results, cleans up all widget actions
    expect(widgetService.moveFocus('down')).toBe('exit-to-results');
    flushSync();
    expect(effectRuns).toBe(2);
    expect(widgetService.focusActive).toBe(false);
    expect(actionService.filteredActions.some((a) => a.id.startsWith('widget:'))).toBe(false);
  });
});
