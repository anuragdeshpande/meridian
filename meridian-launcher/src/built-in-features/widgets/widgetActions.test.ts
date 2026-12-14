import { describe, expect, it, vi } from 'vitest';
import { validateActionShortcut } from '../../lib/keyboard/actionShortcut';
import { buildWidgetActions } from './widgetActions';
import type { WidgetSnapshot } from './types';

describe('buildWidgetActions', () => {
  it('builds Raycast-parity widget actions with valid Meridian shortcuts', () => {
    const callbacks = {
      onRefresh: vi.fn(),
      onMove: vi.fn(),
      onResize: vi.fn(),
      onRemove: vi.fn(),
      onManage: vi.fn(),
      onHideAll: vi.fn(),
      onCycleItem: vi.fn(),
    };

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
      {
        id: 'builtin.media',
        source: 'builtin',
        title: 'Now Playing',
        description: '',
        icon: 'activity',
        defaultSize: 'medium',
        supportedSizes: ['small', 'medium', 'large'],
        defaultRefreshSec: 10,
        fetchSnapshot: async () => mediaSnapshot.template,
      },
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

    for (const action of actions) {
      if (action.shortcut) {
        expect(validateActionShortcut(action.shortcut)).toBeNull();
      }
    }
  });
});
