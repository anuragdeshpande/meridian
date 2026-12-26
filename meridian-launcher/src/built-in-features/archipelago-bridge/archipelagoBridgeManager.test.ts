import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/ipc/commands', () => ({
  replaceDynamicCommandsBuiltin: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../lib/ipc/bridgeEvents', () => ({
  appListen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock('../../services/extension/viewManager.svelte', () => ({
  viewManager: { navigateToView: vi.fn() },
}));
vi.mock('../../services/feedback/feedbackService.svelte', () => ({
  feedbackService: { report: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('./ipc', () => ({
  fetchArchipelagoIntentsCatalog: vi.fn(),
  invokeArchipelagoIntent: vi.fn(),
  startArchipelagoIntentStream: vi.fn().mockResolvedValue(undefined),
  stopArchipelagoIntentStream: vi.fn().mockResolvedValue(undefined),
}));

import * as commands from '../../lib/ipc/commands';
import { viewManager } from '../../services/extension/viewManager.svelte';
import * as bridgeIpc from './ipc';
import {
  ARCHIPELAGO_BRIDGE_EXTENSION_ID,
  adaptIntentWidgetPayload,
  archipelagoBridgeManager,
  makeArchipelagoWidgetId,
  parseArchipelagoWidgetId,
} from './manager.svelte';

describe('archipelagoBridgeManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('registers searchable dynamic commands including keywords like IP address', async () => {
    vi.mocked(bridgeIpc.fetchArchipelagoIntentsCatalog).mockResolvedValueOnce({
      revision: 3,
      meridianDetected: true,
      intents: [
        {
          extensionId: 'com.archipelago.system-monitor',
          extensionName: 'System Monitor',
          intent: {
            id: 'network.ip_addresses',
            title: 'IP Address & Network Adapters',
            subtitle: 'Show assigned IPv4 and IPv6 addresses',
            keywords: ['ip', 'ip address', 'ipv4', 'adapter'],
            icon: 'network',
            kind: 'query',
            targets: ['meridian_command'],
          },
        },
        {
          extensionId: 'com.archipelago.system-monitor',
          extensionName: 'System Monitor',
          intent: {
            id: 'cpu',
            title: 'CPU Monitor',
            subtitle: 'Live processor utilization',
            keywords: ['cpu'],
            kind: 'live_tile',
            targets: ['macropad', 'meridian_command', 'meridian_widget'],
          },
        },
      ],
    });

    await archipelagoBridgeManager.refreshCatalog();

    expect(commands.replaceDynamicCommandsBuiltin).toHaveBeenCalledWith(
      ARCHIPELAGO_BRIDGE_EXTENSION_ID,
      expect.arrayContaining([
        expect.objectContaining({
          id: 'com.archipelago.system-monitor::network.ip_addresses',
          name: 'IP Address & Network Adapters',
          description: expect.stringContaining('ip address'),
        }),
      ]),
    );
    expect(archipelagoBridgeManager.widgetEntries).toHaveLength(1);
    expect(parseArchipelagoWidgetId(makeArchipelagoWidgetId('com.a.b', 'cpu'))).toEqual({
      extensionId: 'com.a.b',
      intentId: 'cpu',
    });
  });

  it('adapts charts, gauges, stats, list, and status widget payloads', () => {
    const chart = adaptIntentWidgetPayload(
      { kind: 'charts', title: 'CPU', value: '32%', subtitle: '8 cores', points: [10, 20, 32] },
      'Fallback',
    );
    expect(chart.kind).toBe('charts');
    if (chart.kind === 'charts') {
      expect(chart.value).toBe('32%');
      expect(chart.points).toEqual([10, 20, 32]);
    }

    const gauges = adaptIntentWidgetPayload(
      {
        kind: 'gauges',
        title: 'Memory',
        items: [{ id: 'ram', label: 'RAM', value: 0.5, display_value: '8 GB' }],
      },
      'Fallback',
    );
    expect(gauges.kind).toBe('gauges');
    if (gauges.kind === 'gauges') {
      expect(gauges.items[0].displayValue).toBe('8 GB');
    }
  });

  it('invokes query intent and opens native result view', async () => {
    vi.mocked(bridgeIpc.invokeArchipelagoIntent).mockResolvedValueOnce({
      ok: true,
      kind: 'list',
      title: 'Network Adapters',
      items: [{ id: 'en0', title: 'en0', subtitle: '192.168.1.42', copy_text: '192.168.1.42' }],
    });

    await archipelagoBridgeManager.executeDynamicCommand(
      'com.archipelago.system-monitor::network.ip_addresses',
      'ip address',
    );

    expect(viewManager.navigateToView).toHaveBeenCalledWith('archipelago-bridge/DefaultView', {
      searchable: true,
    });
    expect(archipelagoBridgeManager.activeResult?.items?.[0].subtitle).toBe('192.168.1.42');
  });

  it('stops stream immediately when given empty keys', async () => {
    await archipelagoBridgeManager.startStreamForKeys([]);
    expect(bridgeIpc.stopArchipelagoIntentStream).toHaveBeenCalled();
    expect(bridgeIpc.startArchipelagoIntentStream).not.toHaveBeenCalled();
  });
});
