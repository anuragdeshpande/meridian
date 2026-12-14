import type { WidgetSize, WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';
import type { WidgetDefinition, WidgetSnapshot } from './types';

export const WIDGET_GRID_COLUMNS = 4;

export interface PackedWidgetSlot {
  slot: WidgetSlotConfig;
  index: number;
  row: number;
  colStart: number;
  colSpan: number;
}

export type WidgetNavigationResult =
  { kind: 'slot'; slotId: string } | { kind: 'exit-to-results' } | { kind: 'none' };

export interface WidgetActionableItem {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  refreshAfter?: boolean;
}

const SIZE_ORDER: readonly WidgetSize[] = ['small', 'medium', 'large'];

export function sizeToGridSpan(size: WidgetSize): number {
  switch (size) {
    case 'large':
      return 4;
    case 'medium':
      return 2;
    default:
      return 1;
  }
}

/** Pack widget slots into 4-column visual rows matching RootWidgetStrip's CSS grid. */
export function packWidgetGrid(slots: readonly WidgetSlotConfig[]): PackedWidgetSlot[] {
  const packed: PackedWidgetSlot[] = [];
  let row = 0;
  let col = 0;

  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index];
    const span = sizeToGridSpan(slot.size);
    if (col > 0 && col + span > WIDGET_GRID_COLUMNS) {
      row += 1;
      col = 0;
    }
    packed.push({
      slot,
      index,
      row,
      colStart: col,
      colSpan: span,
    });
    col += span;
    if (col >= WIDGET_GRID_COLUMNS) {
      row += 1;
      col = 0;
    }
  }

  return packed;
}

/**
 * Raycast-parity 2D widget grid navigation.
 *
 * - Left/Right move linearly across visible slots, clamping at ends.
 * - Up moves to the closest slot in the previous row (clamping at row 0).
 * - Down moves to the closest slot in the next row, or returns
 *   `{ kind: 'exit-to-results' }` when already on the bottom row.
 */
export function getAdjacentWidgetSlot(
  slots: readonly WidgetSlotConfig[],
  currentSlotId: string | null | undefined,
  direction: 'left' | 'right' | 'up' | 'down',
): WidgetNavigationResult {
  if (slots.length === 0) {
    return { kind: 'none' };
  }

  const packed = packWidgetGrid(slots);
  const current = currentSlotId
    ? (packed.find((entry) => entry.slot.id === currentSlotId) ?? packed[0])
    : packed[0];

  if (direction === 'left') {
    const targetIdx = Math.max(0, current.index - 1);
    return { kind: 'slot', slotId: packed[targetIdx].slot.id };
  }

  if (direction === 'right') {
    const targetIdx = Math.min(packed.length - 1, current.index + 1);
    return { kind: 'slot', slotId: packed[targetIdx].slot.id };
  }

  const targetRow = direction === 'up' ? current.row - 1 : current.row + 1;
  const candidates = packed.filter((entry) => entry.row === targetRow);

  if (candidates.length === 0) {
    if (direction === 'down') {
      return { kind: 'exit-to-results' };
    }
    return { kind: 'slot', slotId: current.slot.id };
  }

  const currentCenter = current.colStart + current.colSpan / 2;
  let best = candidates[0];
  let bestDistance = Math.abs(best.colStart + best.colSpan / 2 - currentCenter);

  for (let i = 1; i < candidates.length; i += 1) {
    const cand = candidates[i];
    const distance = Math.abs(cand.colStart + cand.colSpan / 2 - currentCenter);
    if (distance < bestDistance) {
      best = cand;
      bestDistance = distance;
    }
  }

  return { kind: 'slot', slotId: best.slot.id };
}

/** Extract interactive sub-elements rendered inside a widget card in visual order. */
export function getWidgetActionableItems(snapshot?: WidgetSnapshot): WidgetActionableItem[] {
  const template = snapshot?.template;
  if (!template) return [];

  switch (template.kind) {
    case 'list':
      return template.items.slice(0, 3).map((item) => ({
        id: item.id,
        label: item.title,
        run: async () => {
          await (item.onAction ?? template.primaryAction?.run)?.();
        },
        refreshAfter: false,
      }));
    case 'stats':
      return template.items.slice(0, 3).map((stat) => ({
        id: stat.id,
        label: stat.label,
        run: async () => {
          await stat.onAction?.();
        },
        refreshAfter: true,
      }));
    case 'timer': {
      if (template.activeTimers.length > 0 && template.onCancelTimer) {
        return template.activeTimers.slice(0, 2).map((timer) => ({
          id: `cancel-${timer.id}`,
          label: `Stop ${timer.label}`,
          run: async () => {
            await template.onCancelTimer?.(timer.id);
          },
          refreshAfter: true,
        }));
      }
      if (!template.onStartPreset) return [];
      return (template.quickPresets ?? []).map((preset) => ({
        id: `preset-${preset.label}`,
        label: `Start ${preset.label} Timer`,
        run: async () => {
          await template.onStartPreset?.(preset.seconds, preset.label);
        },
        refreshAfter: true,
      }));
    }
    case 'media': {
      const items: WidgetActionableItem[] = [];
      if (template.onPrevious) {
        items.push({
          id: 'media-previous',
          label: 'Previous Track',
          run: async () => {
            await template.onPrevious?.();
          },
          refreshAfter: true,
        });
      }
      if (template.onTogglePlay) {
        items.push({
          id: 'media-toggle',
          label: template.isPlaying ? 'Pause' : 'Play',
          run: async () => {
            await template.onTogglePlay?.();
          },
          refreshAfter: true,
        });
      }
      if (template.onNext) {
        items.push({
          id: 'media-next',
          label: 'Next Track',
          run: async () => {
            await template.onNext?.();
          },
          refreshAfter: true,
        });
      }
      return items;
    }
    default:
      return [];
  }
}

/** Resolve the action invoked on Enter (or footer PrimaryActionDisplay) for a widget. */
export function getWidgetPrimaryAction(
  slot: WidgetSlotConfig,
  definition: WidgetDefinition | undefined,
  snapshot: WidgetSnapshot | undefined,
  selectedItemIndex: number,
  onRefresh: () => void | Promise<void>,
): WidgetActionableItem {
  const title = definition?.title ?? slot.widgetId;
  const items = getWidgetActionableItems(snapshot);

  if (selectedItemIndex >= 0 && selectedItemIndex < items.length) {
    return items[selectedItemIndex];
  }

  const template = snapshot?.template;
  if (template?.kind === 'media' && template.onTogglePlay) {
    return {
      id: 'media-toggle',
      label: template.isPlaying ? 'Pause' : 'Play',
      run: async () => {
        await template.onTogglePlay?.();
      },
      refreshAfter: true,
    };
  }

  if (template?.kind === 'timer') {
    if (template.activeTimers.length > 0 && template.onCancelTimer) {
      const first = template.activeTimers[0];
      return {
        id: `cancel-${first.id}`,
        label: `Stop ${first.label}`,
        run: async () => {
          await template.onCancelTimer?.(first.id);
        },
        refreshAfter: true,
      };
    }
    if (template.quickPresets?.[0] && template.onStartPreset) {
      const first = template.quickPresets[0];
      return {
        id: `preset-${first.label}`,
        label: `Start ${first.label} Timer`,
        run: async () => {
          await template.onStartPreset?.(first.seconds, first.label);
        },
        refreshAfter: true,
      };
    }
  }

  if (template?.primaryAction) {
    return {
      id: 'card-primary',
      label: template.primaryAction.label || `Open ${title}`,
      run: template.primaryAction.run,
      refreshAfter: false,
    };
  }

  if (items.length > 0) {
    return items[0];
  }

  return {
    id: 'refresh-widget',
    label: `Refresh ${title}`,
    run: onRefresh,
    refreshAfter: false,
  };
}

export function getAdjacentWidgetSize(
  supportedSizes: readonly WidgetSize[] | undefined,
  currentSize: WidgetSize,
  delta: -1 | 1,
): WidgetSize | null {
  const allowed = SIZE_ORDER.filter((size) => !supportedSizes || supportedSizes.includes(size));
  const idx = allowed.indexOf(currentSize);
  if (idx === -1) return null;
  return allowed[idx + delta] ?? null;
}
