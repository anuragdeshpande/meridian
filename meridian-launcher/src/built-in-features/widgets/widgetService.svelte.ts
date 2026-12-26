import type { UnlistenFn } from '@tauri-apps/api/event';
import { untrack } from 'svelte';
import type { SerializedVNode } from '../../components/raycast/types';
import { appListen } from '../../lib/ipc/bridgeEvents';
import { listRaycastWidgets, type RaycastAvailableWidget } from '../../lib/ipc/commands';
import { raycastLaunchCommand, raycastStopSession } from '../../lib/ipc/raycastExtensionCommands';
import { logService } from '../../services/log/logService';
import { feedbackService } from '../../services/feedback/feedbackService.svelte';
import { settingsService } from '../../services/settings/settingsService.svelte';
import type { WidgetSize, WidgetSlotConfig } from '../../services/settings/types/AppSettingsType';
import {
  adaptIntentWidgetPayload,
  archipelagoBridgeManager,
  makeArchipelagoWidgetId,
  parseArchipelagoWidgetId,
} from '../archipelago-bridge/manager.svelte';
import { invokeArchipelagoIntent } from '../archipelago-bridge/ipc';
import { BUILTIN_WIDGET_DEFINITIONS } from './builtinProviders';
import { adaptRaycastWidgetTree } from './raycastWidgetAdapter';
import {
  getAdjacentWidgetSlot,
  getWidgetActionableItems,
  getWidgetPrimaryAction,
  type WidgetActionableItem,
} from './widgetNavigation';
import type { WidgetDefinition, WidgetSnapshot } from './types';

export const DEFAULT_WIDGET_SLOTS: WidgetSlotConfig[] = [
  { id: 'slot-clock', widgetId: 'builtin.clock', size: 'small' },
  { id: 'slot-media', widgetId: 'builtin.media', size: 'medium' },
  { id: 'slot-timers', widgetId: 'builtin.timers', size: 'small' },
];

export const MAX_ROOT_WIDGET_SLOTS = 8;

const RAYCAST_PREFIX = 'raycast:';

export function makeRaycastWidgetId(extensionId: string, widgetName: string): string {
  return `${RAYCAST_PREFIX}${extensionId}:${widgetName}`;
}

export function parseRaycastWidgetId(
  widgetId: string,
): { extensionId: string; widgetName: string } | null {
  if (!widgetId.startsWith(RAYCAST_PREFIX)) return null;
  const rest = widgetId.slice(RAYCAST_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep <= 0 || sep >= rest.length - 1) return null;
  return {
    extensionId: rest.slice(0, sep),
    widgetName: rest.slice(sep + 1),
  };
}

class WidgetService {
  snapshots = $state<Record<string, WidgetSnapshot>>({});
  raycastWidgets = $state<RaycastAvailableWidget[]>([]);
  isVisible = $state(false);
  focusActive = $state(false);
  selectedSlotId = $state<string | null>(null);
  selectedItemIndex = $state(-1);
  modifierNumberMode = $state<'none' | 'local' | 'global'>('none');

  private refreshInFlight = new Set<string>();
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private listenerUnlisten: UnlistenFn | null = null;
  private timerFireUnlisten: UnlistenFn | null = null;
  private listenerInitStarted = false;
  private activeRaycastSessions = new Map<string, string>();

  get enabled(): boolean {
    return settingsService.currentSettings.widgets?.enabled ?? true;
  }

  get slots(): WidgetSlotConfig[] {
    const items = settingsService.currentSettings.widgets?.items;
    return Array.isArray(items) ? items : DEFAULT_WIDGET_SLOTS;
  }

  get catalog(): WidgetDefinition[] {
    const raycastDefs: WidgetDefinition[] = this.raycastWidgets.map((w) => {
      const widgetId = makeRaycastWidgetId(w.extensionId, w.widgetName);
      return {
        id: widgetId,
        source: 'raycast',
        title: w.title,
        description: w.description || `${w.extensionTitle} widget`,
        icon: 'store',
        defaultSize: 'medium',
        supportedSizes: ['small', 'medium', 'large'],
        defaultRefreshSec: w.intervalSecs ?? 60,
        fetchSnapshot: async () => {
          const existing = this.snapshots[widgetId]?.template;
          await this.launchRaycastWidget(widgetId, w.extensionId, w.widgetName);
          return (
            existing ?? {
              kind: 'status',
              title: w.title,
              subtitle: `Loading ${w.extensionTitle}…`,
            }
          );
        },
      };
    });
    const archipelagoDefs: WidgetDefinition[] = archipelagoBridgeManager.widgetEntries.map(
      (dto) => {
        const widgetId = makeArchipelagoWidgetId(dto.extensionId, dto.intent.id);
        const size = dto.intent.defaultWidgetSize ?? dto.intent.default_widget_size ?? 'medium';
        const metricKey = `${dto.extensionId}:${dto.intent.id}`;
        return {
          id: widgetId,
          source: 'archipelago',
          title: dto.intent.title,
          description: dto.intent.subtitle ?? dto.extensionName,
          icon: dto.intent.icon ?? 'sparkles',
          defaultSize: size,
          supportedSizes: ['small', 'medium', 'large'],
          defaultRefreshSec: dto.intent.refreshHintSecs ?? dto.intent.refresh_hint_secs ?? 5,
          fetchSnapshot: async () => {
            const metric = archipelagoBridgeManager.liveMetrics[metricKey] ?? dto.latestMetric;
            const payload = metric?.widgetTemplate ?? metric?.widget_template;
            const fallbackVal = metric?.valueText ?? metric?.value_text ?? '';
            return adaptIntentWidgetPayload(payload, dto.intent.title, fallbackVal, () =>
              invokeArchipelagoIntent(dto.extensionId, dto.intent.id).then(() => {}),
            );
          },
        };
      },
    );
    return [...BUILTIN_WIDGET_DEFINITIONS, ...raycastDefs, ...archipelagoDefs];
  }

  getDefinition(widgetId: string): WidgetDefinition | undefined {
    return this.catalog.find((d) => d.id === widgetId);
  }

  async init(): Promise<void> {
    await this.ensureListeners();
    await this.reloadRaycastWidgets();
  }

  async reloadRaycastWidgets(): Promise<void> {
    try {
      const list = await listRaycastWidgets();
      this.raycastWidgets = Array.isArray(list) ? list : [];
    } catch {
      this.raycastWidgets = [];
    }
  }

  private async ensureListeners(): Promise<void> {
    if (this.listenerInitStarted) return;
    this.listenerInitStarted = true;
    archipelagoBridgeManager.setMetricListener((key, metric) => {
      const sep = key.indexOf(':');
      if (sep <= 0) return;
      const extId = key.slice(0, sep);
      const intentId = key.slice(sep + 1);
      const widgetId = makeArchipelagoWidgetId(extId, intentId);
      const def = this.getDefinition(widgetId);
      const payload = metric.widgetTemplate ?? metric.widget_template;
      const fallbackVal = metric.valueText ?? metric.value_text ?? '';
      this.snapshots[widgetId] = {
        template: adaptIntentWidgetPayload(payload, def?.title ?? metric.title, fallbackVal, () =>
          invokeArchipelagoIntent(extId, intentId).then(() => {}),
        ),
        updatedAt: Date.now(),
        isLoading: false,
      };
    });
    try {
      this.listenerUnlisten = await appListen<{
        sessionId: string;
        tree: SerializedVNode[];
        isLoading?: boolean;
      }>('meridian:raycast:widget-update', ({ payload }) => {
        if (!payload?.sessionId) return;
        const widgetId = this.activeRaycastSessions.get(payload.sessionId);
        if (!widgetId) return;
        const parsed = parseRaycastWidgetId(widgetId);
        if (!parsed) return;
        const def = this.getDefinition(widgetId);
        const adapted = adaptRaycastWidgetTree(
          parsed.extensionId,
          def?.title ?? parsed.widgetName,
          payload.tree ?? [],
          payload.sessionId,
        );
        const prev = this.snapshots[widgetId];
        // Match Raycast's rule: preserve previous non-loading snapshot until `isLoading === false`.
        if (payload.isLoading && prev) {
          this.snapshots[widgetId] = {
            ...prev,
            isLoading: true,
          };
          return;
        }
        if (adapted) {
          this.snapshots[widgetId] = {
            template: adapted,
            updatedAt: Date.now(),
            isLoading: Boolean(payload.isLoading),
          };
        }
      });
      this.timerFireUnlisten = await appListen<{
        extensionId?: string;
        argsJson?: string;
      }>('meridian:timer:fire', ({ payload }) => {
        if (payload?.extensionId !== 'builtin.timers') return;
        let label = 'Timer';
        try {
          const parsed = JSON.parse(payload.argsJson || '{}') as { label?: string; title?: string };
          label = parsed.label || parsed.title || 'Timer';
        } catch {
          // Keep fallback label
        }
        void feedbackService.report({
          source: 'frontend',
          kind: 'info',
          severity: 'info',
          retryable: false,
          context: { message: `Timer finished: ${label}` },
        });
        void this.refreshSlot('builtin.timers');
      });
    } catch (err) {
      logService.debug(`[widgets] listener attach skipped: ${String(err)}`);
    }
  }

  private async launchRaycastWidget(
    widgetId: string,
    extensionId: string,
    widgetName: string,
  ): Promise<void> {
    await this.ensureListeners();
    const sessionId = `rc_wdg_${extensionId}_${widgetName}`;
    this.activeRaycastSessions.set(sessionId, widgetId);
    const theme = settingsService.currentSettings.appearance?.theme === 'light' ? 'light' : 'dark';
    try {
      await raycastLaunchCommand({
        sessionId,
        extensionId,
        commandName: widgetName,
        commandMode: 'widget',
        launchType: 'background',
        appearance: theme,
      });
    } catch (err) {
      logService.warn(`[widgets] Raycast widget launch failed (${widgetId}): ${String(err)}`);
    }
  }

  setVisible(visible: boolean): void {
    this.isVisible = visible;
    if (visible) {
      this.startTickLoop();
    } else {
      this.stopTickLoop();
    }
  }

  onPanelReveal(): void {
    this.setVisible(true);
    void this.refreshVisibleSlots();
  }

  private startTickLoop(): void {
    const pinnedArchipelagoKeys = this.slots
      .map((s) => parseArchipelagoWidgetId(s.widgetId))
      .filter((p): p is { extensionId: string; intentId: string } => p !== null)
      .map((p) => `${p.extensionId}:${p.intentId}`);
    if (pinnedArchipelagoKeys.length > 0) {
      void archipelagoBridgeManager.startStreamForKeys(pinnedArchipelagoKeys);
    }
    if (this.tickHandle !== null) return;
    this.tickHandle = setInterval(() => {
      if (!this.isVisible || !this.enabled) return;
      void this.refreshStaleSlots();
    }, 5000);
  }

  private stopTickLoop(): void {
    void archipelagoBridgeManager.stopStream();
    if (this.tickHandle !== null) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  async refreshVisibleSlots(): Promise<void> {
    if (!this.enabled) return;
    await this.ensureListeners();
    const currentSlots = untrack(() => this.slots);
    const now = Date.now();
    await Promise.all(
      currentSlots.map((slot) => {
        const snap = this.snapshots[slot.widgetId];
        const def = this.getDefinition(slot.widgetId);
        const maxAgeMs = ((slot.refreshIntervalSec ?? def?.defaultRefreshSec ?? 15) * 1000) / 2;
        if (!snap || now - snap.updatedAt >= maxAgeMs) {
          return this.refreshSlot(slot.widgetId);
        }
        return Promise.resolve();
      }),
    );
  }

  async refreshStaleSlots(): Promise<void> {
    const currentSlots = untrack(() => this.slots);
    const now = Date.now();
    await Promise.all(
      currentSlots.map((slot) => {
        const snap = this.snapshots[slot.widgetId];
        const def = this.getDefinition(slot.widgetId);
        const intervalMs = (slot.refreshIntervalSec ?? def?.defaultRefreshSec ?? 15) * 1000;
        if (!snap || now - snap.updatedAt >= intervalMs) {
          return this.refreshSlot(slot.widgetId);
        }
        return Promise.resolve();
      }),
    );
  }

  async refreshSlot(widgetId: string): Promise<void> {
    const def = this.getDefinition(widgetId);
    if (!def || this.refreshInFlight.has(widgetId)) return;
    this.refreshInFlight.add(widgetId);
    const existing = this.snapshots[widgetId];
    if (!existing) {
      this.snapshots[widgetId] = {
        template: {
          kind: 'status',
          title: def.title,
          subtitle: 'Updating…',
          icon: def.icon,
        },
        updatedAt: 0,
        isLoading: true,
      };
    }
    try {
      const template = await def.fetchSnapshot();
      this.snapshots[widgetId] = {
        template,
        updatedAt: Date.now(),
        isLoading: def.source === 'raycast' && !existing,
      };
    } catch (err) {
      if (existing) {
        this.snapshots[widgetId] = {
          ...existing,
          isLoading: false,
          error: String(err),
        };
      } else {
        this.snapshots[widgetId] = {
          template: {
            kind: 'status',
            title: def.title,
            subtitle: 'Unavailable',
            icon: def.icon,
            tone: 'warning',
          },
          updatedAt: Date.now(),
          isLoading: false,
          error: String(err),
        };
      }
    } finally {
      this.refreshInFlight.delete(widgetId);
    }
  }

  private async saveSlots(items: WidgetSlotConfig[]): Promise<void> {
    await settingsService.updateSettings('widgets', {
      enabled: this.enabled,
      items,
    });
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await settingsService.updateSettings('widgets', {
      enabled,
      items: this.slots,
    });
    if (!enabled) {
      this.exitFocus();
    } else if (this.isVisible) {
      void this.refreshVisibleSlots();
    }
  }

  getSelectedSlot(): WidgetSlotConfig | null {
    const currentSlots = this.slots;
    if (currentSlots.length === 0) return null;
    if (this.selectedSlotId) {
      const found = currentSlots.find((s) => s.id === this.selectedSlotId);
      if (found) return found;
    }
    return currentSlots[0];
  }

  getSelectedPrimaryAction(): WidgetActionableItem | null {
    const slot = this.getSelectedSlot();
    if (!slot) return null;
    const def = this.getDefinition(slot.widgetId);
    const snap = this.snapshots[slot.widgetId];
    return getWidgetPrimaryAction(slot, def, snap, this.selectedItemIndex, () =>
      this.refreshSlot(slot.widgetId),
    );
  }

  isSelectedMedia(): boolean {
    if (!this.focusActive) return false;
    const slot = this.getSelectedSlot();
    if (!slot) return false;
    return this.snapshots[slot.widgetId]?.template.kind === 'media';
  }

  enterFocus(slotId?: string): void {
    const currentSlots = this.slots;
    if (!this.enabled || currentSlots.length === 0) {
      this.exitFocus();
      return;
    }
    const preferred =
      slotId && currentSlots.some((s) => s.id === slotId)
        ? slotId
        : this.selectedSlotId && currentSlots.some((s) => s.id === this.selectedSlotId)
          ? this.selectedSlotId
          : currentSlots[0].id;
    this.focusActive = true;
    this.selectedSlotId = preferred;
    this.selectedItemIndex = -1;
  }

  exitFocus(): void {
    this.focusActive = false;
    this.selectedItemIndex = -1;
    this.modifierNumberMode = 'none';
  }

  moveFocus(direction: 'left' | 'right' | 'up' | 'down'): 'moved' | 'exit-to-results' {
    const currentSlots = this.slots;
    if (currentSlots.length === 0) {
      this.exitFocus();
      return 'exit-to-results';
    }
    const nav = getAdjacentWidgetSlot(currentSlots, this.selectedSlotId, direction);
    if (nav.kind === 'exit-to-results' || nav.kind === 'none') {
      this.exitFocus();
      return 'exit-to-results';
    }
    if (nav.slotId !== this.selectedSlotId) {
      this.selectedSlotId = nav.slotId;
      this.selectedItemIndex = -1;
    }
    return 'moved';
  }

  cycleSubItem(delta: -1 | 1): void {
    const slot = this.getSelectedSlot();
    if (!slot) return;
    const items = getWidgetActionableItems(this.snapshots[slot.widgetId]);
    if (items.length === 0) {
      this.selectedItemIndex = -1;
      return;
    }
    // Cycle cleanly through: -1 (whole widget) -> 0 .. len-1 -> -1
    const totalStates = items.length + 1;
    const currentPos = this.selectedItemIndex < 0 ? 0 : this.selectedItemIndex + 1;
    const nextPos = (currentPos + delta + totalStates) % totalStates;
    this.selectedItemIndex = nextPos === 0 ? -1 : nextPos - 1;
  }

  async runPrimaryForSlot(slot: WidgetSlotConfig, itemIndex = -1): Promise<void> {
    const def = this.getDefinition(slot.widgetId);
    const snap = this.snapshots[slot.widgetId];
    const action = getWidgetPrimaryAction(slot, def, snap, itemIndex, () =>
      this.refreshSlot(slot.widgetId),
    );
    await action.run();
    if (action.refreshAfter) {
      await this.refreshSlot(slot.widgetId);
    }
  }

  runSelectedPrimaryAction(): void {
    const slot = this.getSelectedSlot();
    if (!slot) return;
    void this.runPrimaryForSlot(slot, this.selectedItemIndex);
  }

  runLocalNumberShortcut(oneBasedDigit: number): boolean {
    if (!this.focusActive || oneBasedDigit < 1 || oneBasedDigit > 9) return false;
    const slot = this.getSelectedSlot();
    if (!slot) return false;
    const snap = this.snapshots[slot.widgetId];
    const items = getWidgetActionableItems(snap);
    if (items.length === 0) {
      if (oneBasedDigit === 1) {
        void this.runPrimaryForSlot(slot, -1);
        return true;
      }
      return false;
    }
    const target = items[oneBasedDigit - 1];
    if (!target) return false;
    this.selectedItemIndex = oneBasedDigit - 1;
    void (async () => {
      await target.run();
      if (target.refreshAfter) {
        await this.refreshSlot(slot.widgetId);
      }
    })();
    return true;
  }

  runGlobalNumberShortcut(oneBasedDigit: number): boolean {
    if (!this.enabled || oneBasedDigit < 1 || oneBasedDigit > 9) return false;
    const targetSlot = this.slots[oneBasedDigit - 1];
    if (!targetSlot) return false;
    void this.runPrimaryForSlot(targetSlot, -1);
    return true;
  }

  setModifierNumberMode(mode: 'none' | 'local' | 'global'): void {
    if (this.modifierNumberMode !== mode) {
      this.modifierNumberMode = mode;
    }
  }

  async addWidget(widgetId: string, size?: WidgetSize): Promise<WidgetSlotConfig | null> {
    const def = this.getDefinition(widgetId);
    if (!def) return null;
    if (this.slots.length >= MAX_ROOT_WIDGET_SLOTS) return null;
    const chosenSize = size ?? def.defaultSize;
    const newSlot: WidgetSlotConfig = {
      id: `slot-${widgetId.replace(/[^a-zA-Z0-9]+/g, '-')}-${Date.now()}`,
      widgetId,
      size: chosenSize,
    };
    await this.saveSlots([...this.slots, newSlot]);
    void this.refreshSlot(widgetId);
    return newSlot;
  }

  async removeSlot(slotId: string): Promise<void> {
    const removed = this.slots.find((s) => s.id === slotId);
    const removedIdx = this.slots.findIndex((s) => s.id === slotId);
    const next = this.slots.filter((s) => s.id !== slotId);
    await this.saveSlots(next);
    if (this.selectedSlotId === slotId) {
      if (next.length === 0) {
        this.exitFocus();
        this.selectedSlotId = null;
      } else {
        const nextIdx = Math.min(Math.max(0, removedIdx), next.length - 1);
        this.selectedSlotId = next[nextIdx].id;
        this.selectedItemIndex = -1;
      }
    }
    if (removed) {
      const stillPinned = next.some((s) => s.widgetId === removed.widgetId);
      const rc = !stillPinned ? parseRaycastWidgetId(removed.widgetId) : null;
      if (rc) {
        const sid = `rc_wdg_${rc.extensionId}_${rc.widgetName}`;
        this.activeRaycastSessions.delete(sid);
        void raycastStopSession(sid).catch(() => {});
      }
    }
  }

  async moveSlot(slotId: string, delta: -1 | 1): Promise<void> {
    const idx = this.slots.findIndex((s) => s.id === slotId);
    if (idx === -1) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= this.slots.length) return;
    const copy = [...this.slots];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    await this.saveSlots(copy);
  }

  async resizeSlot(slotId: string, size: WidgetSize): Promise<void> {
    const next = this.slots.map((s) => (s.id === slotId ? { ...s, size } : s));
    await this.saveSlots(next);
  }

  async resetToDefaults(): Promise<void> {
    await this.saveSlots(DEFAULT_WIDGET_SLOTS.map((s) => ({ ...s })));
    void this.refreshVisibleSlots();
  }

  destroy(): void {
    this.stopTickLoop();
    this.listenerUnlisten?.();
    this.listenerUnlisten = null;
    this.timerFireUnlisten?.();
    this.timerFireUnlisten = null;
    this.listenerInitStarted = false;
  }
}

export const widgetService = new WidgetService();
