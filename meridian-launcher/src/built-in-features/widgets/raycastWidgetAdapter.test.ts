import { describe, it, expect, vi, beforeEach } from 'vitest';
import { adaptRaycastWidgetTree } from './raycastWidgetAdapter';
import type { SerializedVNode } from '../../components/raycast/types';

const mockExecute = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('../../components/raycast/actionExecutor', () => ({
  executeRaycastAction: mockExecute,
}));

function vnode(
  id: number,
  type: string,
  props: Record<string, unknown> = {},
  children: SerializedVNode[] = [],
): SerializedVNode {
  return { id, type, props, children };
}

function wrapNav(child: SerializedVNode): SerializedVNode[] {
  return [vnode(1, 'rc-navigation', { stackDepth: 1 }, [child])];
}

describe('adaptRaycastWidgetTree', () => {
  beforeEach(() => {
    mockExecute.mockClear();
  });

  it('converts Widget.Status and wires primary ActionPanel action', async () => {
    const actionPanel = vnode(10, 'rc-slot', { name: 'actions' }, [
      vnode(11, 'ActionPanel', {}, [
        vnode(12, 'Action.OpenInBrowser', {
          title: 'Open Status Page',
          url: 'https://status.example.com',
        }),
      ]),
    ]);
    const tree = wrapNav(
      vnode(
        2,
        'Widget.Status',
        {
          title: 'All Systems Operational',
          subtitle: '99.98% uptime',
          color: 'green',
        },
        [actionPanel],
      ),
    );

    const adapted = adaptRaycastWidgetTree('raycast.acme.status', 'Status', tree, 'rc_wdg_1');
    expect(adapted?.kind).toBe('status');
    if (adapted?.kind === 'status') {
      expect(adapted.title).toBe('All Systems Operational');
      expect(adapted.subtitle).toBe('99.98% uptime');
      expect(adapted.tone).toBe('success');
      await adapted.primaryAction?.run();
      expect(mockExecute).toHaveBeenCalledWith(
        'raycast.acme.status',
        expect.objectContaining({ type: 'Action.OpenInBrowser', title: 'Open Status Page' }),
        undefined,
        'rc_wdg_1',
      );
    }
  });

  it('converts Widget.List with items and per-item actions', async () => {
    const itemAction = vnode(20, 'rc-slot', { name: 'actions' }, [
      vnode(21, 'ActionPanel', {}, [
        vnode(22, 'Action', { title: 'Run Item', onAction: { __cb: 'cb_1' } }),
      ]),
    ]);
    const tree = wrapNav(
      vnode(2, 'Widget.List', { title: 'Issues', layout: 'columns' }, [
        vnode(3, 'Widget.List.Item', { id: 'i1', title: 'Fix crash', accessory: '#42' }, [
          itemAction,
        ]),
        vnode(4, 'Widget.List.Item', { id: 'i2', title: 'Update deps' }),
      ]),
    );

    const adapted = adaptRaycastWidgetTree('raycast.acme.gh', 'GitHub', tree, 'rc_wdg_gh');
    expect(adapted?.kind).toBe('list');
    if (adapted?.kind === 'list') {
      expect(adapted.layout).toBe('columns');
      expect(adapted.items).toHaveLength(2);
      expect(adapted.items[0].accessory).toBe('#42');
      await adapted.items[0].onAction?.();
      expect(mockExecute).toHaveBeenCalledWith(
        'raycast.acme.gh',
        expect.objectContaining({ type: 'Action', title: 'Run Item' }),
        undefined,
        'rc_wdg_gh',
      );
    }
  });

  it('converts Widget.Stats, Widget.Gauges, Widget.Media, Widget.Timer, and Widget.Charts', () => {
    const stats = adaptRaycastWidgetTree(
      'raycast.acme.s',
      'Stats',
      wrapNav(
        vnode(2, 'Widget.Stats', { title: 'CI' }, [
          vnode(3, 'Widget.Stats.Item', { id: 'p', label: 'Pass', value: '98%', color: 'green' }),
        ]),
      ),
    );
    expect(stats?.kind).toBe('stats');
    if (stats?.kind === 'stats') {
      expect(stats.items[0]).toMatchObject({ label: 'Pass', value: '98%', tone: 'success' });
    }

    const gauges = adaptRaycastWidgetTree(
      'raycast.acme.g',
      'Gauges',
      wrapNav(
        vnode(2, 'Widget.Gauges', { title: 'Quota' }, [
          vnode(3, 'Widget.Gauges.Item', { label: 'Storage', value: 75 }),
        ]),
      ),
    );
    expect(gauges?.kind).toBe('gauges');
    if (gauges?.kind === 'gauges') {
      expect(gauges.items[0].value).toBeCloseTo(0.75);
      expect(gauges.items[0].displayValue).toBe('75%');
    }

    const media = adaptRaycastWidgetTree(
      'raycast.acme.m',
      'Media',
      wrapNav(vnode(2, 'Widget.Media', { title: 'Track 1', subtitle: 'Artist', isPlaying: true })),
    );
    expect(media).toMatchObject({
      kind: 'media',
      title: 'Track 1',
      artist: 'Artist',
      isPlaying: true,
      hasTrack: true,
    });

    const timer = adaptRaycastWidgetTree(
      'raycast.acme.t',
      'Timer',
      wrapNav(vnode(2, 'Widget.Timer', { title: 'Pomodoro', seconds: 600 })),
    );
    expect(timer?.kind).toBe('timer');
    if (timer?.kind === 'timer') {
      expect(timer.activeTimers[0].remainingSec).toBe(600);
    }

    const charts = adaptRaycastWidgetTree(
      'raycast.acme.c',
      'Charts',
      wrapNav(
        vnode(2, 'Widget.Charts', { title: 'Latency' }, [
          vnode(3, 'Widget.Charts.Item', { value: 12 }),
          vnode(4, 'Widget.Charts.Item', { value: 19 }),
        ]),
      ),
    );
    expect(charts).toMatchObject({
      kind: 'charts',
      title: 'Latency',
      value: '19',
      points: [12, 19],
    });
  });
});
