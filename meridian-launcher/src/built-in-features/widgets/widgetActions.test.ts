import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateActionShortcut } from '../../lib/keyboard/actionShortcut';
import { toResolvedIcon } from '../../lib/icon';
import { icons } from '../../lib/icons';
import { actionService } from '../../services/action/actionService.svelte';
import { buildWidgetActions } from './widgetActions';
import type { WidgetDefinition, WidgetSnapshot } from './types';

vi.mock('../../services/log/logService', () => ({
  logService: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../../services/search/SearchService', () => ({ searchService: { resetIndex: vi.fn() } }));
vi.mock('tauri-plugin-clipboard-x-api', () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../services/search/searchOrchestrator.svelte', () => ({
  searchOrchestrator: { items: [] },
}));
vi.mock('../../services/search/stores/search.svelte', () => ({
  searchStores: { selectedIndex: -1, query: '' },
}));
vi.mock('../../services/feedback/feedbackService.svelte', () => ({
  feedbackService: { showHUD: vi.fn(), confirmAlert: vi.fn() },
}));
vi.mock('../../services/application/applicationService', () => ({
  applicationService: { uninstallApplication: vi.fn() },
}));
vi.mock('../../services/extension/commandService.svelte', () => ({ commandService: {} }));

const callbacks = {
  onRefresh: vi.fn(),
  onMove: vi.fn(),
  onResize: vi.fn(),
  onRemove: vi.fn(),
  onManage: vi.fn(),
  onHideAll: vi.fn(),
  onCycleItem: vi.fn(),
};

function makeDefinition(id: string, title: string, snapshot: WidgetSnapshot): WidgetDefinition {
  return {
    id,
    source: 'builtin',
    title,
    description: '',
    icon: 'activity',
    defaultSize: 'medium',
    supportedSizes: ['small', 'medium', 'large'],
    defaultRefreshSec: 10,
    fetchSnapshot: async () => snapshot.template,
  };
}

describe('buildWidgetActions', () => {
  const registeredIds: string[] = [];

  afterEach(() => {
    for (const id of registeredIds.splice(0)) {
      actionService.unregisterAction(id);
    }
  });

  it('builds Raycast-parity widget actions with valid Meridian shortcuts', () => {
    const mediaSnapshot: WidgetSnapshot = {
      updatedAt: 0,
      isLoading: false,
      template: {
        kind: 'media',
        title: 'Midnight',
        artist: 'Artist',
        isPlaying: false,
        hasTrack: true,
        onPrevious: vi.fn(),
        onTogglePlay: vi.fn(),
        onNext: vi.fn(),
      },
    };

    const actions = buildWidgetActions(
      { id: 'slot-media', widgetId: 'builtin.media', size: 'medium' },
      1,
      3,
      makeDefinition('builtin.media', 'Now Playing', mediaSnapshot),
      mediaSnapshot,
      -1,
      callbacks,
    );

    const ids = actions.map((a) => a.id);
    expect(ids).toContain('widget:primary');
    expect(ids).toContain('widget:media-previous');
    expect(ids).toContain('widget:media-next');
    expect(ids).toContain('widget:move-left');
    expect(ids).toContain('widget:move-right');
    expect(ids).toContain('widget:size-smaller');
    expect(ids).toContain('widget:size-larger');
    expect(ids).toContain('widget:refresh');
    expect(ids).toContain('widget:manage');
    expect(ids).toContain('widget:remove');
    expect(ids).toContain('widget:hide-all');

    const removeAction = actions.find((a) => a.id === 'widget:remove');
    expect(removeAction).toMatchObject({
      destructive: true,
      confirm: true,
      shortcut: 'Control+X',
      extensionId: 'widgets',
    });

    for (const action of actions) {
      expect(action.extensionId).toBe('widgets');
      const resolved = toResolvedIcon(action.icon);
      expect(resolved?.kind).toBe('glyph');
      if (resolved?.kind === 'glyph') {
        expect(icons[resolved.name], `Missing SVG glyph for "${resolved.name}"`).toBeTruthy();
      }
      if (action.shortcut) {
        expect(validateActionShortcut(action.shortcut)).toBeNull();
      }
    }
  });

  it('registers and unregisters all widget actions against real actionService without throwing', () => {
    const fixtures: Array<{ widgetId: string; title: string; snapshot: WidgetSnapshot }> = [
      {
        widgetId: 'builtin.media',
        title: 'Now Playing',
        snapshot: {
          updatedAt: 0,
          isLoading: false,
          template: {
            kind: 'media',
            title: 'Midnight',
            artist: 'Artist',
            isPlaying: false,
            hasTrack: true,
            onPrevious: vi.fn(),
            onTogglePlay: vi.fn(),
            onNext: vi.fn(),
          },
        },
      },
      {
        widgetId: 'builtin.timers',
        title: 'Timers',
        snapshot: {
          updatedAt: 0,
          isLoading: false,
          template: {
            kind: 'timer',
            title: 'Timers',
            quickPresets: [
              { label: '5m', seconds: 300 },
              { label: '15m', seconds: 900 },
            ],
            activeTimers: [{ id: 't-1', label: 'Tea', remainingSec: 120 }],
            onStartPreset: vi.fn(),
            onCancelTimer: vi.fn(),
          },
        },
      },
      {
        widgetId: 'builtin.calendar',
        title: 'Upcoming Events',
        snapshot: {
          updatedAt: 0,
          isLoading: false,
          template: {
            kind: 'list',
            title: 'Upcoming',
            items: [
              { id: 'e-1', title: 'Standup', subtitle: '10:00', onAction: vi.fn() },
              { id: 'e-2', title: 'Review', subtitle: '11:00', onAction: vi.fn() },
            ],
          },
        },
      },
      {
        widgetId: 'builtin.clock',
        title: 'Clock',
        snapshot: {
          updatedAt: 0,
          isLoading: false,
          template: {
            kind: 'status',
            title: '10:30',
            subtitle: 'Sunday',
            primaryAction: { label: 'Copy Time', run: vi.fn() },
          },
        },
      },
    ];

    for (const fixture of fixtures) {
      const actions = buildWidgetActions(
        { id: `slot-${fixture.widgetId}`, widgetId: fixture.widgetId, size: 'medium' },
        1,
        3,
        makeDefinition(fixture.widgetId, fixture.title, fixture.snapshot),
        fixture.snapshot,
        0,
        callbacks,
      );

      for (const action of actions) {
        expect(() => actionService.registerAction(action)).not.toThrow();
        registeredIds.push(action.id);
      }

      const filteredIds = actionService.filteredActions.map((a) => a.id);
      for (const action of actions) {
        expect(filteredIds).toContain(action.id);
      }

      for (const id of registeredIds.splice(0)) {
        actionService.unregisterAction(id);
      }

      expect(actionService.filteredActions.some((a) => a.id.startsWith('widget:'))).toBe(false);
    }
  });
});
