import { executeRaycastAction } from '../../components/raycast/actionExecutor';
import {
  getSlotNode,
  type FlattenedAction,
  type SerializedVNode,
} from '../../components/raycast/types';
import type { WidgetAction, WidgetTemplate, WidgetTone } from './types';

function findActionsSlot(node: SerializedVNode | null | undefined): FlattenedAction[] {
  if (!node) return [];
  const slot = getSlotNode(node, 'actions');
  if (!slot) return [];
  const out: FlattenedAction[] = [];

  const collect = (vnode: SerializedVNode) => {
    if (
      vnode.type.startsWith('Action') &&
      vnode.type !== 'ActionPanel' &&
      !vnode.type.startsWith('ActionPanel.')
    ) {
      out.push({
        id: `rc-act-${vnode.id}`,
        title: typeof vnode.props.title === 'string' ? vnode.props.title : 'Run',
        type: vnode.type,
        props: vnode.props,
      });
      return;
    }
    for (const child of vnode.children) {
      collect(child);
    }
  };
  collect(slot);
  return out;
}

function toPrimaryAction(
  extensionId: string,
  node: SerializedVNode | null | undefined,
  sessionId?: string,
): WidgetAction | undefined {
  const actions = findActionsSlot(node);
  if (actions.length === 0) return undefined;
  const first = actions[0];
  return {
    label: first.title,
    run: () => executeRaycastAction(extensionId, first, undefined, sessionId),
  };
}

function asString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

function asTone(val: unknown): WidgetTone | undefined {
  if (typeof val !== 'string') return undefined;
  const lower = val.toLowerCase();
  if (lower.includes('red') || lower.includes('danger') || lower.includes('err')) return 'danger';
  if (lower.includes('orange') || lower.includes('yellow') || lower.includes('warn'))
    return 'warning';
  if (lower.includes('green') || lower.includes('success')) return 'success';
  return 'neutral';
}

function unwrapWidgetRoot(tree: SerializedVNode[]): SerializedVNode | null {
  for (const node of tree) {
    if (node.type.startsWith('Widget.')) return node;
    const nested = unwrapWidgetRoot(node.children);
    if (nested) return nested;
  }
  return null;
}

/**
 * Converts a serialized Raycast widget VNode tree into Meridian's canonical
 * `WidgetTemplate`. Returns `null` when no supported `Widget.*` root exists.
 */
export function adaptRaycastWidgetTree(
  extensionId: string,
  fallbackTitle: string,
  tree: SerializedVNode[],
  sessionId?: string,
): WidgetTemplate | null {
  const root = unwrapWidgetRoot(tree);
  if (!root) return null;

  const rootPrimary = toPrimaryAction(extensionId, root, sessionId);
  const title = asString(root.props.title) ?? fallbackTitle;

  switch (root.type) {
    case 'Widget.Status':
      return {
        kind: 'status',
        title,
        subtitle: asString(root.props.subtitle) ?? '',
        detail: asString(root.props.detail) ?? asString(root.props.text),
        tone: asTone(root.props.color ?? root.props.tintColor),
        primaryAction: rootPrimary,
      };

    case 'Widget.List': {
      const items = root.children
        .filter((c) => c.type === 'Widget.List.Item')
        .slice(0, 4)
        .map((item, idx) => {
          const itemAction = toPrimaryAction(extensionId, item, sessionId);
          return {
            id: asString(item.props.id) ?? `item-${idx}`,
            title: asString(item.props.title) ?? 'Item',
            subtitle: asString(item.props.subtitle),
            accessory: asString(item.props.accessoryTitle) ?? asString(item.props.accessory),
            onAction: itemAction?.run ?? rootPrimary?.run,
          };
        });
      return {
        kind: 'list',
        title,
        layout: root.props.layout === 'columns' ? 'columns' : 'rows',
        items,
        emptyText: asString(root.props.emptyText) ?? 'No items',
        primaryAction: rootPrimary,
      };
    }

    case 'Widget.Stats': {
      const items = root.children
        .filter((c) => c.type === 'Widget.Stats.Item')
        .slice(0, 4)
        .map((item, idx) => {
          const itemAction = toPrimaryAction(extensionId, item, sessionId);
          return {
            id: asString(item.props.id) ?? `stat-${idx}`,
            label: asString(item.props.label) ?? asString(item.props.title) ?? 'Metric',
            value: String(item.props.value ?? '—'),
            sublabel: asString(item.props.subtitle),
            tone: asTone(item.props.color),
            onAction: itemAction?.run ?? rootPrimary?.run,
          };
        });
      return {
        kind: 'stats',
        title,
        items,
        primaryAction: rootPrimary,
      };
    }

    case 'Widget.Gauges': {
      const items = root.children
        .filter((c) => c.type === 'Widget.Gauges.Item')
        .slice(0, 3)
        .map((item, idx) => {
          const rawVal = typeof item.props.value === 'number' ? item.props.value : 0;
          const norm =
            rawVal > 1 ? Math.min(1, Math.max(0, rawVal / 100)) : Math.min(1, Math.max(0, rawVal));
          return {
            id: asString(item.props.id) ?? `gauge-${idx}`,
            label: asString(item.props.label) ?? asString(item.props.title) ?? 'Gauge',
            value: norm,
            displayValue: asString(item.props.text) ?? `${Math.round(norm * 100)}%`,
            tone: asTone(item.props.color),
          };
        });
      return {
        kind: 'gauges',
        title,
        items,
        primaryAction: rootPrimary,
      };
    }

    case 'Widget.Media':
      return {
        kind: 'media',
        title: asString(root.props.title) ?? fallbackTitle,
        artist: asString(root.props.subtitle) ?? asString(root.props.artist) ?? '',
        isPlaying: root.props.isPlaying === true,
        hasTrack: Boolean(asString(root.props.title)),
        primaryAction: rootPrimary,
      };

    case 'Widget.Timer': {
      const secs =
        typeof root.props.seconds === 'number' ? Math.max(0, Math.round(root.props.seconds)) : 0;
      return {
        kind: 'timer',
        title,
        activeTimers:
          secs > 0
            ? [
                {
                  id: 'rc-timer',
                  label: asString(root.props.subtitle) ?? title,
                  remainingSec: secs,
                },
              ]
            : [],
        primaryAction: rootPrimary,
      };
    }

    case 'Widget.Charts': {
      const points = root.children
        .filter((c) => c.type === 'Widget.Charts.Item')
        .map((item) => (typeof item.props.value === 'number' ? item.props.value : 0));
      const latest = points.length > 0 ? String(points[points.length - 1]) : '—';
      return {
        kind: 'charts',
        title,
        value: asString(root.props.value) ?? latest,
        subtitle: asString(root.props.subtitle),
        points,
        primaryAction: rootPrimary,
      };
    }

    default:
      return null;
  }
}
