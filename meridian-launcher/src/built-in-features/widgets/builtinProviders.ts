import { writeText } from 'tauri-plugin-clipboard-x-api';
import {
  calendarAccessStatus,
  calendarListEvents,
  clipboardGetItem,
  clipboardListInitial,
  getSystemMetricsSnapshot,
  mediaControl,
  mediaGetNowPlaying,
  noteGetAll,
  timerCancel,
  timerList,
  timerSchedule,
} from '../../lib/ipc/commands';
import { feedbackService } from '../../services/feedback/feedbackService.svelte';
import { viewManager } from '../../services/extension/viewManager.svelte';
import { dispatchScriptCommand } from '../../services/scripts/dispatch';
import { scriptsManager } from '../../services/scripts/scriptsManager.svelte';
import type { WidgetDefinition, WidgetGaugeItem, WidgetTone } from './types';

function formatShortTime(now: Date): string {
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatShortDate(now: Date): string {
  return now.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatEventTime(epochMs: number): string {
  const d = new Date(epochMs);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function ratioTone(ratio: number): WidgetTone {
  if (ratio >= 0.85) return 'danger';
  if (ratio >= 0.65) return 'warning';
  return 'success';
}

export const BUILTIN_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: 'builtin.clock',
    source: 'builtin',
    title: 'Clock & Date',
    description: 'Current local time, day of week, and timezone at a glance.',
    icon: 'calc-time',
    defaultSize: 'small',
    supportedSizes: ['small', 'medium'],
    defaultRefreshSec: 15,
    fetchSnapshot: async () => {
      const now = new Date();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return {
        kind: 'status',
        title: formatShortTime(now),
        subtitle: formatShortDate(now),
        detail: tz,
        icon: 'calc-time',
        tone: 'neutral',
      };
    },
  },
  {
    id: 'builtin.media',
    source: 'builtin',
    title: 'Now Playing',
    description: 'Track title, artist, and inline play/pause/skip controls.',
    icon: 'activity',
    defaultSize: 'medium',
    supportedSizes: ['small', 'medium', 'large'],
    defaultRefreshSec: 10,
    fetchSnapshot: async () => {
      const refreshMedia = async () => mediaGetNowPlaying(null, null).catch(() => null);
      const session = await refreshMedia();
      if (!session || !session.title) {
        return {
          kind: 'media',
          title: 'Nothing Playing',
          artist: 'Start audio in any media app',
          isPlaying: false,
          hasTrack: false,
          onTogglePlay: async () => {
            await mediaControl(null, 'playPause', null).catch(() => false);
          },
        };
      }
      return {
        kind: 'media',
        title: session.title,
        artist: session.artist || session.album || 'Unknown Artist',
        appName: session.playerName || undefined,
        isPlaying: session.status === 'playing',
        hasTrack: true,
        onPrevious: async () => {
          await mediaControl(null, 'previous', session.playerId || null).catch(() => false);
        },
        onTogglePlay: async () => {
          await mediaControl(null, 'playPause', session.playerId || null).catch(() => false);
        },
        onNext: async () => {
          await mediaControl(null, 'next', session.playerId || null).catch(() => false);
        },
      };
    },
  },
  {
    id: 'builtin.timers',
    source: 'builtin',
    title: 'Quick Timers',
    description: 'Active countdown timers with 5m, 15m, and 25m quick-start buttons.',
    icon: 'calc-time',
    defaultSize: 'small',
    supportedSizes: ['small', 'medium'],
    defaultRefreshSec: 5,
    fetchSnapshot: async () => {
      const ownerId = 'builtin.timers';
      const rows = await timerList(ownerId).catch(() => []);
      const nowMs = Date.now();
      const activeTimers = rows
        .map((row) => {
          let label = 'Timer';
          try {
            const parsed = JSON.parse(row.argsJson || '{}') as { label?: string; title?: string };
            label = parsed.label || parsed.title || 'Timer';
          } catch {
            // Keep generic label
          }
          const fireMs = row.fireAt > 1e12 ? row.fireAt : row.fireAt * 1000;
          const createdMs = row.createdAt > 1e12 ? row.createdAt : row.createdAt * 1000;
          return {
            id: row.timerId,
            label,
            remainingSec: Math.max(0, Math.ceil((fireMs - nowMs) / 1000)),
            totalSec: Math.max(1, Math.round((fireMs - createdMs) / 1000)),
          };
        })
        .sort((a, b) => a.remainingSec - b.remainingSec);

      return {
        kind: 'timer',
        title: 'Timers',
        activeTimers,
        quickPresets: [
          { label: '5m', seconds: 300 },
          { label: '15m', seconds: 900 },
          { label: '25m', seconds: 1500 },
        ],
        onStartPreset: async (seconds: number, label: string) => {
          const fireAt = Date.now() + seconds * 1000;
          await timerSchedule(ownerId, 'widget-timer', JSON.stringify({ label }), fireAt);
        },
        onCancelTimer: async (timerId: string) => {
          await timerCancel(ownerId, timerId);
        },
      };
    },
  },
  {
    id: 'builtin.system',
    source: 'builtin',
    title: 'System Metrics',
    description: 'Live CPU load, memory pressure, and battery charge meters.',
    icon: 'sliders',
    defaultSize: 'medium',
    supportedSizes: ['medium', 'large'],
    defaultRefreshSec: 15,
    fetchSnapshot: async () => {
      const metrics = await getSystemMetricsSnapshot().catch(() => null);
      if (!metrics) {
        return {
          kind: 'gauges',
          title: 'System',
          icon: 'sliders',
          items: [
            { id: 'cpu', label: 'CPU', value: 0, displayValue: '—', tone: 'neutral' },
            { id: 'mem', label: 'RAM', value: 0, displayValue: '—', tone: 'neutral' },
          ],
        };
      }
      const cpuRatio = Math.max(0, Math.min(1, metrics.cpuPercent / 100));
      const memRatio = Math.max(0, Math.min(1, metrics.memoryPercent / 100));
      const items: WidgetGaugeItem[] = [
        {
          id: 'cpu',
          label: 'CPU',
          value: cpuRatio,
          displayValue: `${Math.round(metrics.cpuPercent)}%`,
          tone: ratioTone(cpuRatio),
        },
        {
          id: 'mem',
          label: 'RAM',
          value: memRatio,
          displayValue: `${metrics.memoryUsedGb.toFixed(1)}/${metrics.memoryTotalGb.toFixed(0)}G`,
          tone: ratioTone(memRatio),
        },
      ];
      if (typeof metrics.batteryPercent === 'number') {
        const batRatio = Math.max(0, Math.min(1, metrics.batteryPercent / 100));
        items.push({
          id: 'bat',
          label: metrics.batteryCharging ? 'Charging' : 'Battery',
          value: batRatio,
          displayValue: `${Math.round(metrics.batteryPercent)}%`,
          tone:
            metrics.batteryCharging || batRatio > 0.25
              ? 'success'
              : batRatio <= 0.15
                ? 'danger'
                : 'warning',
        });
      }
      return {
        kind: 'gauges',
        title: 'System',
        icon: 'sliders',
        items,
      };
    },
  },
  {
    id: 'builtin.calendar',
    source: 'builtin',
    title: 'Upcoming Events',
    description: 'Today’s calendar schedule when macOS Calendar permission is granted.',
    icon: 'calc-date',
    defaultSize: 'medium',
    supportedSizes: ['medium', 'large'],
    defaultRefreshSec: 60,
    fetchSnapshot: async () => {
      const access = await calendarAccessStatus('calendar').catch(() => 'unsupported' as const);
      if (access !== 'granted') {
        return {
          kind: 'status',
          title: 'Calendar Locked',
          subtitle: 'Grant Calendar access in Settings → Privacy to show events.',
          icon: 'calc-date',
          tone: 'warning',
        };
      }
      const startAt = Date.now();
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);
      const events = await calendarListEvents(null, startAt, endOfDay.getTime(), null).catch(
        () => [],
      );
      return {
        kind: 'list',
        title: 'Upcoming Today',
        icon: 'calc-date',
        emptyText: 'No remaining events today',
        items: events.slice(0, 3).map((ev) => ({
          id: ev.id,
          title: ev.title,
          accessory: ev.isAllDay ? 'All day' : formatEventTime(ev.startAt),
          subtitle: ev.location || undefined,
        })),
      };
    },
  },
  {
    id: 'builtin.notes',
    source: 'builtin',
    title: 'Recent Notes',
    description: 'Quick jump to your newest or pinned Meridian notes.',
    icon: 'file-text',
    defaultSize: 'medium',
    supportedSizes: ['medium', 'large'],
    defaultRefreshSec: 30,
    fetchSnapshot: async () => {
      const notes = await noteGetAll().catch(() => []);
      return {
        kind: 'list',
        title: 'Notes',
        icon: 'file-text',
        emptyText: 'No notes yet',
        primaryAction: {
          label: 'Open Notes',
          run: () => viewManager.navigateToView('org.asyar.notes/DefaultView'),
        },
        items: notes.slice(0, 3).map((n) => ({
          id: n.id,
          title: n.title || 'Untitled Note',
          accessory: n.pinned ? 'Pinned' : undefined,
          onAction: () => viewManager.navigateToView('org.asyar.notes/DefaultView'),
        })),
      };
    },
  },
  {
    id: 'builtin.clipboard',
    source: 'builtin',
    title: 'Recent Clipboard',
    description: 'One-click re-copy of your latest clipboard items.',
    icon: 'clipboard',
    defaultSize: 'medium',
    supportedSizes: ['medium', 'large'],
    defaultRefreshSec: 15,
    fetchSnapshot: async () => {
      const page = await clipboardListInitial(4).catch(() => null);
      const recent = page ? [...page.favorites, ...page.recent].slice(0, 3) : [];
      return {
        kind: 'list',
        title: 'Clipboard',
        icon: 'clipboard',
        emptyText: 'Clipboard history is empty',
        primaryAction: {
          label: 'Open Clipboard History',
          run: () => viewManager.navigateToView('org.asyar.clipboard-history/DefaultView'),
        },
        items: recent.map((entry) => ({
          id: entry.id,
          title: entry.customTitle || entry.preview || 'Clipboard Item',
          accessory: entry.type,
          onAction: async () => {
            const full = await clipboardGetItem(entry.id).catch(() => null);
            const text = full?.content || entry.preview || '';
            if (text) {
              await writeText(text);
              void feedbackService.report({
                source: 'frontend',
                kind: 'info',
                severity: 'info',
                retryable: false,
                context: { message: 'Copied to clipboard' },
              });
            } else {
              viewManager.navigateToView('org.asyar.clipboard-history/DefaultView');
            }
          },
        })),
      };
    },
  },
  {
    id: 'builtin.scripts',
    source: 'builtin',
    title: 'Quick Scripts',
    description: 'Pin your discovered Script Commands for 1-click launch.',
    icon: 'terminal',
    defaultSize: 'medium',
    supportedSizes: ['medium', 'large'],
    defaultRefreshSec: 60,
    fetchSnapshot: async () => {
      const scripts = scriptsManager.scripts.slice(0, 3);
      return {
        kind: 'list',
        title: 'Scripts',
        icon: 'terminal',
        emptyText: 'Add a script directory in Settings → Built-in Features → Scripts',
        primaryAction: {
          label: 'Open Script Library',
          run: () => viewManager.navigateToView('org.asyar.scripts/ScriptLibraryView'),
        },
        items: scripts.map((script) => ({
          id: script.dynamicId,
          title: script.displayName,
          accessory: script.header.mode,
          onAction: () => dispatchScriptCommand(script.dynamicId, undefined).then(() => undefined),
        })),
      };
    },
  },
];
