import type { UnlistenFn } from '@tauri-apps/api/event';
import { appListen } from '../../lib/ipc/bridgeEvents';
import { replaceDynamicCommandsBuiltin } from '../../lib/ipc/commands';
import { feedbackService } from '../../services/feedback/feedbackService.svelte';
import { logService } from '../../services/log/logService';
import { viewManager } from '../../services/extension/viewManager.svelte';
import type { WidgetTemplate } from '../widgets/types';
import {
  fetchArchipelagoIntentsCatalog,
  invokeArchipelagoIntent,
  startArchipelagoIntentStream,
  stopArchipelagoIntentStream,
} from './ipc';
import type {
  ActionIntentMetricUpdate,
  ActionIntentResult,
  ActionIntentWidgetPayload,
  PublishedActionIntentDTO,
} from './types';

export const ARCHIPELAGO_BRIDGE_EXTENSION_ID = 'archipelago-bridge';
export const ARCHIPELAGO_WIDGET_PREFIX = 'archipelago:';

const SF_SYMBOL_TO_NUCLEO: Record<string, string> = {
  cpu: 'cpu',
  memorychip: 'cpu',
  network: 'globe',
  wifi: 'wifi',
  bluetooth: 'bluetooth',
  'bolt.fill': 'zap',
  bolt: 'zap',
  sparkles: 'sparkles',
  'speaker.wave.2.fill': 'volume-2',
  'speaker.wave.2': 'volume-2',
  calendar: 'calendar',
  'video.fill': 'camera',
  video: 'camera',
  'hammer.fill': 'dev-tools',
  hammer: 'dev-tools',
  wrench: 'dev-tools',
  iphone: 'window',
  'lock.shield': 'shield',
  'lock.shield.fill': 'shield',
  'checkmark.shield': 'shield',
  'arrow.up.right.square': 'external-link',
  'doc.on.clipboard': 'clipboard',
  'doc.on.doc': 'copy',
  gearshape: 'settings',
  'gearshape.fill': 'settings',
  magnifyingglass: 'search',
  'clock.fill': 'clock',
  clock: 'clock',
  'battery.100': 'battery',
  display: 'display',
  'externaldrive.fill': 'hard-drive',
};

/** Normalizes SF Symbols or bare icon names from Archipelago intents to `icon:<nucleo>`. */
export function normalizeArchipelagoIntentIcon(raw?: string | null): string {
  const trimmed = raw?.trim();
  if (!trimmed) return 'icon:sparkles';
  if (trimmed.startsWith('icon:')) return trimmed;
  if (/^(https:\/\/|data:image\/|meridian-)/.test(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  const mapped = SF_SYMBOL_TO_NUCLEO[lower] ?? lower.replace(/[._]/g, '-');
  return `icon:${mapped}`;
}

export function makeArchipelagoWidgetId(extensionId: string, intentId: string): string {
  return `${ARCHIPELAGO_WIDGET_PREFIX}${extensionId}:${intentId}`;
}

export function parseArchipelagoWidgetId(
  widgetId: string,
): { extensionId: string; intentId: string } | null {
  if (!widgetId.startsWith(ARCHIPELAGO_WIDGET_PREFIX)) return null;
  const rest = widgetId.slice(ARCHIPELAGO_WIDGET_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep <= 0 || sep >= rest.length - 1) return null;
  return { extensionId: rest.slice(0, sep), intentId: rest.slice(sep + 1) };
}

export function makeDynamicCommandId(extensionId: string, intentId: string): string {
  return `${extensionId}::${intentId}`;
}

export function parseDynamicCommandId(
  dynamicId: string,
): { extensionId: string; intentId: string } | null {
  const sep = dynamicId.indexOf('::');
  if (sep <= 0 || sep >= dynamicId.length - 2) return null;
  return { extensionId: dynamicId.slice(0, sep), intentId: dynamicId.slice(sep + 2) };
}

function normalizeWidgetIconName(raw?: string | null): string | undefined {
  if (!raw?.trim()) return undefined;
  const normalized = normalizeArchipelagoIntentIcon(raw);
  return normalized.startsWith('icon:') ? normalized.slice(5) : undefined;
}

export function adaptIntentWidgetPayload(
  payload: ActionIntentWidgetPayload | undefined | null,
  fallbackTitle: string,
  fallbackValue = '',
  onPrimary?: () => void | Promise<void>,
): WidgetTemplate {
  const primaryAction = onPrimary ? { label: 'Open', run: onPrimary } : undefined;
  if (!payload) {
    return {
      kind: 'status',
      title: fallbackTitle,
      subtitle: fallbackValue || 'Connected',
      primaryAction,
    };
  }
  switch (payload.kind) {
    case 'charts':
      return {
        kind: 'charts',
        title: payload.title,
        icon: normalizeWidgetIconName(payload.icon),
        value: payload.value,
        subtitle: payload.subtitle,
        points: Array.isArray(payload.points) ? payload.points : [],
        primaryAction,
      };
    case 'gauges':
      return {
        kind: 'gauges',
        title: payload.title,
        icon: normalizeWidgetIconName(payload.icon),
        items: (payload.items ?? []).map((item) => ({
          id: item.id,
          label: item.label,
          value: item.value,
          displayValue: item.displayValue ?? item.display_value ?? '',
          tone: item.tone,
        })),
        primaryAction,
      };
    case 'stats':
      return {
        kind: 'stats',
        title: payload.title,
        icon: normalizeWidgetIconName(payload.icon),
        items: payload.items ?? [],
        primaryAction,
      };
    case 'list':
      return {
        kind: 'list',
        title: payload.title,
        icon: normalizeWidgetIconName(payload.icon),
        layout: payload.layout,
        emptyText: payload.emptyText ?? payload.empty_text,
        items: (payload.items ?? []).map((item) => ({
          id: item.id,
          title: item.title,
          subtitle: item.subtitle,
          accessory: item.accessory,
          icon: normalizeWidgetIconName(item.icon),
        })),
        primaryAction,
      };
    case 'status':
    default:
      return {
        kind: 'status',
        title: payload.title,
        subtitle: payload.subtitle,
        detail: payload.detail,
        icon: normalizeWidgetIconName(payload.icon),
        tone: payload.tone,
        primaryAction,
      };
  }
}

class ArchipelagoBridgeManager {
  entries = $state<PublishedActionIntentDTO[]>([]);
  liveMetrics = $state<Record<string, ActionIntentMetricUpdate>>({});
  activeResult = $state<ActionIntentResult | null>(null);
  activeResultContext = $state<{ extensionId: string; intentId: string; title: string } | null>(
    null,
  );
  isLoadingResult = $state(false);
  revision = $state(0);

  private listenersStarted = false;
  private metricUnlisten: UnlistenFn | null = null;
  private catalogUnlisten: UnlistenFn | null = null;
  private onMetricCallback: ((key: string, metric: ActionIntentMetricUpdate) => void) | null = null;

  setMetricListener(cb: ((key: string, metric: ActionIntentMetricUpdate) => void) | null): void {
    this.onMetricCallback = cb;
  }

  get widgetEntries(): PublishedActionIntentDTO[] {
    return this.entries.filter((e) => e.intent.targets?.includes('meridian_widget'));
  }

  get commandEntries(): PublishedActionIntentDTO[] {
    return this.entries.filter((e) => e.intent.targets?.includes('meridian_command'));
  }

  async init(): Promise<void> {
    await this.ensureListeners();
    await this.refreshCatalog();
  }

  async ensureListeners(): Promise<void> {
    if (this.listenersStarted) return;
    this.listenersStarted = true;
    try {
      this.metricUnlisten = await appListen<{
        extensionId: string;
        metric: ActionIntentMetricUpdate;
      }>('meridian:archipelago:intent-metric', ({ payload }) => {
        if (!payload?.extensionId || !payload?.metric) return;
        const intentId = payload.metric.intentId ?? payload.metric.intent_id;
        if (!intentId) return;
        const key = `${payload.extensionId}:${intentId}`;
        this.liveMetrics[key] = payload.metric;
        this.onMetricCallback?.(key, payload.metric);
      });
      this.catalogUnlisten = await appListen<{ revision?: number }>(
        'meridian:archipelago:intents-changed',
        () => {
          void this.refreshCatalog();
        },
      );
    } catch (err) {
      logService.debug(`[archipelago-bridge] listener skipped: ${String(err)}`);
    }
  }

  async refreshCatalog(): Promise<void> {
    const resp = await fetchArchipelagoIntentsCatalog();
    this.revision = resp.revision ?? 0;
    this.entries = Array.isArray(resp.intents) ? resp.intents : [];
    for (const dto of this.entries) {
      if (dto.latestMetric) {
        this.liveMetrics[`${dto.extensionId}:${dto.intent.id}`] = dto.latestMetric;
      }
    }
    await this.syncDynamicCommands();
  }

  async syncDynamicCommands(): Promise<void> {
    const regs = this.commandEntries.map((dto) => {
      const keywords = (dto.intent.keywords ?? []).join(', ');
      const descParts = [dto.intent.subtitle, dto.extensionName, keywords].filter(Boolean);
      return {
        id: makeDynamicCommandId(dto.extensionId, dto.intent.id),
        name: dto.intent.title,
        description: descParts.join(' · '),
        icon: normalizeArchipelagoIntentIcon(dto.intent.icon),
      };
    });
    try {
      await replaceDynamicCommandsBuiltin(ARCHIPELAGO_BRIDGE_EXTENSION_ID, regs);
    } catch (err) {
      logService.warn(`[archipelago-bridge] dynamic command sync failed: ${String(err)}`);
    }
  }

  async startStreamForKeys(keys: string[]): Promise<void> {
    if (keys.length === 0) {
      await stopArchipelagoIntentStream();
      return;
    }
    await this.ensureListeners();
    await startArchipelagoIntentStream(keys);
  }

  async stopStream(): Promise<void> {
    await stopArchipelagoIntentStream();
  }

  async executeDynamicCommand(dynamicId: string, query?: string): Promise<void> {
    const parsed = parseDynamicCommandId(dynamicId);
    if (!parsed) return;
    const entry = this.entries.find(
      (e) => e.extensionId === parsed.extensionId && e.intent.id === parsed.intentId,
    );
    const title = entry?.intent.title ?? parsed.intentId;

    this.activeResultContext = {
      extensionId: parsed.extensionId,
      intentId: parsed.intentId,
      title,
    };
    this.isLoadingResult = true;
    try {
      const res = await invokeArchipelagoIntent(parsed.extensionId, parsed.intentId, query);
      this.activeResult = res;
      if (res.kind === 'list' || res.kind === 'metrics') {
        viewManager.navigateToView('archipelago-bridge/DefaultView', { searchable: true });
      } else {
        void feedbackService.report({
          source: 'frontend',
          kind: 'info',
          severity: res.ok ? 'info' : 'warning',
          retryable: false,
          context: { message: res.message ?? res.error ?? `${title} completed` },
        });
      }
    } catch (err) {
      void feedbackService.report({
        source: 'frontend',
        kind: 'error',
        severity: 'warning',
        retryable: false,
        context: { message: String(err) },
      });
    } finally {
      this.isLoadingResult = false;
    }
  }

  async destroy(): Promise<void> {
    await this.stopStream();
    this.metricUnlisten?.();
    this.catalogUnlisten?.();
    this.metricUnlisten = null;
    this.catalogUnlisten = null;
    this.listenersStarted = false;
    await replaceDynamicCommandsBuiltin(ARCHIPELAGO_BRIDGE_EXTENSION_ID, []).catch(() => {});
  }
}

export const archipelagoBridgeManager = new ArchipelagoBridgeManager();
