import React from 'react';
import Reconciler from 'react-reconciler';
import { DefaultEventPriority } from 'react-reconciler/constants';
import { getActiveSession, runWithSession, type SessionState } from './context';
import type { VNode } from './protocol';

interface HostNode {
  id: number;
  type: Exclude<string, '__text__'>;
  props: Record<string, unknown>;
  children: HostChild[];
  hidden?: boolean;
}

interface HostText {
  id: number;
  type: '__text__';
  text: string;
  hidden?: boolean;
}

type HostChild = HostNode | HostText;

function isHostText(child: HostChild): child is HostText {
  return child.type === '__text__';
}

export interface ReconcilerContainer {
  session: SessionState;
  children: HostChild[];
  nextNodeId: number;
  flushScheduled: boolean;
  onCommit: (tree: VNode[]) => void;
  onError: (error: unknown) => void;
}

const NO_CONTEXT = {};
let currentUpdatePriority = DefaultEventPriority;

function isReactElementLike(val: unknown): boolean {
  return typeof val === 'object' && val !== null && '$$typeof' in val;
}

function sanitizePropValue(
  value: unknown,
  session: SessionState,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (t === 'function') {
    const id = `cb_${session.nextCallbackId++}`;
    session.callbacks.set(id, value as (...args: unknown[]) => unknown);
    return { __cb: id };
  }
  if (t === 'symbol' || t === 'bigint') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof RegExp) return value.toString();
  if (value instanceof Error) return { message: value.message, name: value.name };
  if (isReactElementLike(value)) {
    // JSX props that should render as slots are unwrapped by wrapper components;
    // any remaining raw ReactElement is omitted so serialization stays safe.
    return undefined;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return undefined;
    seen.add(value);
    return value.map((item) => sanitizePropValue(item, session, seen));
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    if (seen.has(obj)) return undefined;
    seen.add(obj);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'children' || k === 'key' || k === 'ref') continue;
      const clean = sanitizePropValue(v, session, seen);
      if (clean !== undefined) {
        out[k] = clean;
      }
    }
    return out;
  }
  return undefined;
}

function serializeChildren(children: HostChild[], session: SessionState): VNode[] {
  const out: VNode[] = [];
  for (const child of children) {
    if (child.hidden) continue;
    if (isHostText(child)) {
      out.push({
        id: child.id,
        type: '__text__',
        props: { text: child.text },
        children: [],
      });
      continue;
    }
    const cleanProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(child.props)) {
      if (k === 'children' || k === 'key' || k === 'ref') continue;
      const clean = sanitizePropValue(v, session);
      if (clean !== undefined) {
        cleanProps[k] = clean;
      }
    }
    out.push({
      id: child.id,
      type: child.type,
      props: cleanProps,
      children: serializeChildren(child.children, session),
    });
  }
  return out;
}

function scheduleFlush(container: ReconcilerContainer): void {
  if (container.flushScheduled || container.session.stopped) return;
  container.flushScheduled = true;
  queueMicrotask(() => {
    container.flushScheduled = false;
    if (container.session.stopped) return;
    runWithSession(container.session, () => {
      // Rebuild active callback map per snapshot so stale callbacks are GC'd
      container.session.callbacks.clear();
      const tree = serializeChildren(container.children, container.session);
      container.onCommit(tree);
    });
  });
}

const TransitionContext = React.createContext<unknown>(null);

const hostConfig = {
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: true,
  noTimeout: -1 as const,
  NotPendingTransition: null,
  HostTransitionContext: TransitionContext,

  getRootHostContext(): Record<string, never> {
    return NO_CONTEXT;
  },

  getChildHostContext(parentHostContext: Record<string, never>): Record<string, never> {
    return parentHostContext;
  },

  shouldSetTextContent(): boolean {
    return false;
  },

  createInstance(
    type: string,
    props: Record<string, unknown>,
    rootContainer: ReconcilerContainer,
  ): HostNode {
    return {
      id: rootContainer.nextNodeId++,
      type,
      props: { ...props },
      children: [],
    };
  },

  createTextInstance(text: string, rootContainer: ReconcilerContainer): HostText {
    return {
      id: rootContainer.nextNodeId++,
      type: '__text__',
      text,
    };
  },

  appendInitialChild(parent: HostNode, child: HostChild): void {
    parent.children.push(child);
  },

  appendChild(parent: HostNode, child: HostChild): void {
    const idx = parent.children.indexOf(child);
    if (idx !== -1) parent.children.splice(idx, 1);
    parent.children.push(child);
  },

  appendChildToContainer(container: ReconcilerContainer, child: HostChild): void {
    const idx = container.children.indexOf(child);
    if (idx !== -1) container.children.splice(idx, 1);
    container.children.push(child);
  },

  insertBefore(parent: HostNode, child: HostChild, beforeChild: HostChild): void {
    const existing = parent.children.indexOf(child);
    if (existing !== -1) parent.children.splice(existing, 1);
    const idx = parent.children.indexOf(beforeChild);
    if (idx === -1) parent.children.push(child);
    else parent.children.splice(idx, 0, child);
  },

  insertInContainerBefore(
    container: ReconcilerContainer,
    child: HostChild,
    beforeChild: HostChild,
  ): void {
    const existing = container.children.indexOf(child);
    if (existing !== -1) container.children.splice(existing, 1);
    const idx = container.children.indexOf(beforeChild);
    if (idx === -1) container.children.push(child);
    else container.children.splice(idx, 0, child);
  },

  removeChild(parent: HostNode, child: HostChild): void {
    const idx = parent.children.indexOf(child);
    if (idx !== -1) parent.children.splice(idx, 1);
  },

  removeChildFromContainer(container: ReconcilerContainer, child: HostChild): void {
    const idx = container.children.indexOf(child);
    if (idx !== -1) container.children.splice(idx, 1);
  },

  finalizeInitialChildren(): boolean {
    return false;
  },

  commitUpdate(
    instance: HostNode,
    _type: string,
    _prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>,
  ): void {
    instance.props = { ...nextProps };
  },

  commitTextUpdate(textInstance: HostText, _oldText: string, newText: string): void {
    textInstance.text = newText;
  },

  hideInstance(instance: HostNode): void {
    instance.hidden = true;
  },

  hideTextInstance(textInstance: HostText): void {
    textInstance.hidden = true;
  },

  unhideInstance(instance: HostNode): void {
    instance.hidden = false;
  },

  unhideTextInstance(textInstance: HostText): void {
    textInstance.hidden = false;
  },

  resetTextContent(): void {},

  clearContainer(container: ReconcilerContainer): void {
    container.children = [];
  },

  prepareForCommit(): null {
    return null;
  },

  resetAfterCommit(container: ReconcilerContainer): void {
    scheduleFlush(container);
  },

  preparePortalMount(): void {},

  getPublicInstance(instance: HostChild): HostChild {
    return instance;
  },

  scheduleTimeout: (fn: (...args: unknown[]) => unknown, delay?: number) => {
    const capturedSession = getActiveSession();
    return setTimeout((...args: unknown[]) => {
      if (capturedSession) {
        return runWithSession(capturedSession, () => fn(...args));
      }
      return fn(...args);
    }, delay);
  },
  cancelTimeout: clearTimeout,

  setCurrentUpdatePriority(newPriority: number): void {
    currentUpdatePriority = newPriority;
  },

  getCurrentUpdatePriority(): number {
    return currentUpdatePriority;
  },

  resolveUpdatePriority(): number {
    return currentUpdatePriority;
  },

  maySuspendCommit(): boolean {
    return false;
  },
  maySuspendCommitOnUpdate(): boolean {
    return false;
  },
  maySuspendCommitInSyncRender(): boolean {
    return false;
  },
  preloadInstance(): boolean {
    return true;
  },
  startSuspendingCommit(): void {},
  suspendInstance(): void {},
  waitForCommitToBeReady(): null {
    return null;
  },
  resetFormInstance(): void {},
  requestPostPaintCallback(): void {},
  shouldAttemptEagerTransition(): boolean {
    return false;
  },
  trackSchedulerEvent(): void {},
  resolveEventType(): null {
    return null;
  },
  resolveEventTimeStamp(): number {
    return Date.now();
  },
  detachDeletedInstance(): void {},
  getInstanceFromNode(): null {
    return null;
  },
  beforeActiveInstanceBlur(): void {},
  afterActiveInstanceBlur(): void {},
  prepareScopeUpdate(): void {},
  getInstanceFromScope(): null {
    return null;
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const RaycastReconciler = Reconciler(hostConfig as any);

export interface MountedRoot {
  update: (element: React.ReactNode) => void;
  unmount: () => void;
}

export function mountRaycastRoot(
  session: SessionState,
  element: React.ReactNode,
  onCommit: (tree: VNode[]) => void,
  onError: (error: unknown) => void,
): MountedRoot {
  const container: ReconcilerContainer = {
    session,
    children: [],
    nextNodeId: 1,
    flushScheduled: false,
    onCommit,
    onError,
  };

  const root = RaycastReconciler.createContainer(
    container,
    0, // LegacyRoot / ConcurrentRoot: 0 = LegacyRoot, 1 = ConcurrentRoot
    null,
    false,
    null,
    'rc',
    (err: unknown) => onError(err),
    () => {},
    () => {},
    () => {},
    null,
  );

  const renderEl = (el: React.ReactNode) => {
    runWithSession(session, () => {
      RaycastReconciler.updateContainer(el, root, null, () => {});
    });
  };

  renderEl(element);

  return {
    update: renderEl,
    unmount: () => {
      runWithSession(session, () => {
        RaycastReconciler.updateContainer(null, root, null, () => {});
      });
    },
  };
}
