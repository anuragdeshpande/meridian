import { ActionContext } from 'meridian-sdk/contracts';
import type { ApplicationAction } from '../../services/action/actionService.svelte';
import type { WidgetSize, WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';
import type { WidgetDefinition, WidgetSnapshot } from './types';
import {
  getAdjacentWidgetSize,
  getWidgetActionableItems,
  getWidgetPrimaryAction,
} from './widgetNavigation';

export interface WidgetActionCallbacks {
  onRefresh: () => void | Promise<void>;
  onMove: (delta: -1 | 1) => void | Promise<void>;
  onResize: (size: WidgetSize) => void | Promise<void>;
  onRemove: () => void | Promise<void>;
  onManage: () => void;
  onHideAll: () => void | Promise<void>;
  onCycleItem: (delta: -1 | 1) => void;
}

/**
 * Normalize bare ASCII glyph names (e.g. `'arrow-down'`) to the `'icon:'`
 * prefix expected by `toResolvedIcon()` so `AppIcon` renders an SVG glyph
 * instead of treating the name as literal emoji text.
 */
function toActionIcon(icon: string | undefined): string | undefined {
  if (!icon) return undefined;
  const trimmed = icon.trim();
  if (!trimmed) return undefined;
  if (/^[a-z0-9-]+$/i.test(trimmed)) return `icon:${trimmed}`;
  return trimmed;
}

/**
 * Build unified ⌘K Action Panel entries for the currently focused Root Search widget,
 * mirroring Raycast's widget action structure and valid Meridian keyboard shortcuts.
 */
export function buildWidgetActions(
  slot: WidgetSlotConfig,
  slotIndex: number,
  totalSlots: number,
  definition: WidgetDefinition | undefined,
  snapshot: WidgetSnapshot | undefined,
  selectedItemIndex: number,
  callbacks: WidgetActionCallbacks,
): ApplicationAction[] {
  const actions: ApplicationAction[] = [];
  const primary = getWidgetPrimaryAction(
    slot,
    definition,
    snapshot,
    selectedItemIndex,
    callbacks.onRefresh,
  );
  const runWithRefresh = async (fn: () => void | Promise<void>, refreshAfter?: boolean) => {
    await fn();
    if (refreshAfter) {
      await callbacks.onRefresh();
    }
  };

  actions.push({
    id: 'widget:primary',
    label: primary.label,
    icon: definition?.icon ?? 'store',
    category: 'Widget',
    context: ActionContext.CORE,
    primary: true,
    shortcut: 'Enter',
    execute: () => runWithRefresh(primary.run, primary.refreshAfter),
  });

  const subItems = getWidgetActionableItems(snapshot);
  if (subItems.length > 1) {
    actions.push(
      {
        id: 'widget:item-next',
        label: 'Select Next Item',
        icon: 'arrow-down',
        category: 'Widget Controls',
        context: ActionContext.CORE,
        execute: () => callbacks.onCycleItem(1),
      },
      {
        id: 'widget:item-prev',
        label: 'Select Previous Item',
        icon: 'arrow-up',
        category: 'Widget Controls',
        context: ActionContext.CORE,
        execute: () => callbacks.onCycleItem(-1),
      },
    );
  }

  const template = snapshot?.template;
  if (template?.kind === 'media') {
    if (template.onPrevious) {
      actions.push({
        id: 'widget:media-previous',
        label: 'Previous Track',
        icon: 'arrow-left',
        category: 'Widget Controls',
        context: ActionContext.CORE,
        shortcut: 'Mod+Shift+[',
        execute: () => runWithRefresh(() => template.onPrevious?.(), true),
      });
    }
    if (template.onNext) {
      actions.push({
        id: 'widget:media-next',
        label: 'Next Track',
        icon: 'arrow-right',
        category: 'Widget Controls',
        context: ActionContext.CORE,
        shortcut: 'Mod+Shift+]',
        execute: () => runWithRefresh(() => template.onNext?.(), true),
      });
    }
  }

  if (template?.kind === 'timer') {
    for (const preset of template.quickPresets ?? []) {
      actions.push({
        id: `widget:timer-preset-${preset.label}`,
        label: `Start ${preset.label} Timer`,
        icon: 'calc-time',
        category: 'Widget Controls',
        context: ActionContext.CORE,
        execute: () =>
          runWithRefresh(() => template.onStartPreset?.(preset.seconds, preset.label), true),
      });
    }
    for (const active of template.activeTimers) {
      actions.push({
        id: `widget:timer-cancel-${active.id}`,
        label: `Stop ${active.label}`,
        icon: 'x',
        category: 'Widget Controls',
        context: ActionContext.CORE,
        execute: () => runWithRefresh(() => template.onCancelTimer?.(active.id), true),
      });
    }
  }

  const canMoveLeft = slotIndex > 0;
  const canMoveRight = slotIndex >= 0 && slotIndex < totalSlots - 1;
  if (canMoveLeft) {
    actions.push({
      id: 'widget:move-left',
      label: 'Move Left',
      icon: 'arrow-left',
      category: 'Layout',
      context: ActionContext.CORE,
      shortcut: 'Mod+[',
      execute: () => callbacks.onMove(-1),
    });
  }
  if (canMoveRight) {
    actions.push({
      id: 'widget:move-right',
      label: 'Move Right',
      icon: 'arrow-right',
      category: 'Layout',
      context: ActionContext.CORE,
      shortcut: 'Mod+]',
      execute: () => callbacks.onMove(1),
    });
  }

  const smaller = getAdjacentWidgetSize(definition?.supportedSizes, slot.size, -1);
  const larger = getAdjacentWidgetSize(definition?.supportedSizes, slot.size, 1);
  if (smaller) {
    actions.push({
      id: 'widget:size-smaller',
      label: 'Make Smaller',
      icon: 'minimize',
      category: 'Layout',
      context: ActionContext.CORE,
      shortcut: 'Mod+-',
      execute: () => callbacks.onResize(smaller),
    });
  }
  if (larger) {
    actions.push({
      id: 'widget:size-larger',
      label: 'Make Larger',
      icon: 'maximize',
      category: 'Layout',
      context: ActionContext.CORE,
      shortcut: 'Mod+=',
      execute: () => callbacks.onResize(larger),
    });
  }

  actions.push(
    {
      id: 'widget:refresh',
      label: 'Refresh Widget',
      icon: 'refresh',
      category: 'Widgets',
      context: ActionContext.CORE,
      shortcut: 'Mod+R',
      execute: () => callbacks.onRefresh(),
    },
    {
      id: 'widget:manage',
      label: 'Manage Widgets…',
      icon: 'sliders',
      category: 'Widgets',
      context: ActionContext.CORE,
      execute: () => callbacks.onManage(),
    },
    {
      id: 'widget:remove',
      label: 'Remove Widget',
      icon: 'trash',
      category: 'Widgets',
      context: ActionContext.CORE,
      confirm: true,
      destructive: true,
      shortcut: 'Control+X',
      execute: () => callbacks.onRemove(),
    },
    {
      id: 'widget:hide-all',
      label: 'Hide All Widgets',
      icon: 'eye-off',
      category: 'Widgets',
      context: ActionContext.CORE,
      destructive: true,
      execute: () => callbacks.onHideAll(),
    },
  );

  return actions.map((action) => ({
    ...action,
    icon: toActionIcon(action.icon),
    extensionId: 'widgets',
  }));
}
