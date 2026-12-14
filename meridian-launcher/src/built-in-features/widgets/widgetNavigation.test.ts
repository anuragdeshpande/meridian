import { describe, expect, it, vi } from 'vitest';
import {
  getAdjacentWidgetSize,
  getAdjacentWidgetSlot,
  getWidgetActionableItems,
  getWidgetPrimaryAction,
  packWidgetGrid,
} from './widgetNavigation';
import type { WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';
import type { WidgetSnapshot } from './types';

describe('widgetNavigation', () => {
  const slots: WidgetSlotConfig[] = [
    { id: 'clock', widgetId: 'builtin.clock', size: 'small' },
    { id: 'media', widgetId: 'builtin.media', size: 'medium' },
    { id: 'timers', widgetId: 'builtin.timers', size: 'small' },
    { id: 'system', widgetId: 'builtin.system', size: 'large' },
  ];

  it('packs 4-column rows consistently with RootWidgetStrip CSS grid', () => {
    const packed = packWidgetGrid(slots);
    expect(packed.map((p) => [p.slot.id, p.row, p.colStart, p.colSpan])).toEqual([
      ['clock', 0, 0, 1],
      ['media', 0, 1, 2],
      ['timers', 0, 3, 1],
      ['system', 1, 0, 4],
    ]);
  });

  it('navigates left, right, up, down across rows and exits down past the last row', () => {
    expect(getAdjacentWidgetSlot(slots, 'clock', 'right')).toEqual({
      kind: 'slot',
      slotId: 'media',
    });
    expect(getAdjacentWidgetSlot(slots, 'clock', 'left')).toEqual({
      kind: 'slot',
      slotId: 'clock',
    });
    expect(getAdjacentWidgetSlot(slots, 'timers', 'down')).toEqual({
      kind: 'slot',
      slotId: 'system',
    });
    expect(getAdjacentWidgetSlot(slots, 'system', 'up')).toEqual({
      kind: 'slot',
      slotId: 'media',
    });
    expect(getAdjacentWidgetSlot(slots, 'system', 'down')).toEqual({
      kind: 'exit-to-results',
    });
  });

  it('extracts actionable sub-items and primary actions for media and timer widgets', async () => {
    const onPrev = vi.fn();
    const onToggle = vi.fn();
    const onNext = vi.fn();
    const mediaSnap: WidgetSnapshot = {
      updatedAt: 0,
      isLoading: false,
      template: {
        kind: 'media',
        title: 'Track',
        artist: 'Artist',
        isPlaying: true,
        hasTrack: true,
        onPrevious: onPrev,
        onTogglePlay: onToggle,
        onNext: onNext,
      },
    };
    const items = getWidgetActionableItems(mediaSnap);
    expect(items.map((i) => i.label)).toEqual(['Previous Track', 'Pause', 'Next Track']);

    const defaultPrimary = getWidgetPrimaryAction(slots[1], undefined, mediaSnap, -1, vi.fn());
    expect(defaultPrimary.label).toBe('Pause');
    await defaultPrimary.run();
    expect(onToggle).toHaveBeenCalledTimes(1);

    const thirdSelected = getWidgetPrimaryAction(slots[1], undefined, mediaSnap, 2, vi.fn());
    expect(thirdSelected.label).toBe('Next Track');
    await thirdSelected.run();
    expect(onNext).toHaveBeenCalledTimes(1);

    const onStartPreset = vi.fn();
    const timerSnap: WidgetSnapshot = {
      updatedAt: 0,
      isLoading: false,
      template: {
        kind: 'timer',
        title: 'Timers',
        activeTimers: [],
        quickPresets: [
          { label: '5m', seconds: 300 },
          { label: '15m', seconds: 900 },
        ],
        onStartPreset,
      },
    };
    const timerPrimary = getWidgetPrimaryAction(slots[2], undefined, timerSnap, -1, vi.fn());
    expect(timerPrimary.label).toBe('Start 5m Timer');
    await timerPrimary.run();
    expect(onStartPreset).toHaveBeenCalledWith(300, '5m');
  });

  it('steps supported sizes cleanly', () => {
    expect(getAdjacentWidgetSize(['small', 'medium', 'large'], 'medium', -1)).toBe('small');
    expect(getAdjacentWidgetSize(['small', 'medium', 'large'], 'medium', 1)).toBe('large');
    expect(getAdjacentWidgetSize(['small', 'medium'], 'medium', 1)).toBeNull();
  });
});
