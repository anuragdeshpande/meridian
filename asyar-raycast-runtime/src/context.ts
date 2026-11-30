import { AsyncLocalStorage } from 'node:async_hooks';
import type { LaunchPayload } from './protocol';

export interface SessionState {
  launch: LaunchPayload;
  preferences: Record<string, unknown>;
  callbacks: Map<string, (...args: unknown[]) => unknown>;
  nextCallbackId: number;
  unmount?: () => void;
  popStack?: () => void;
  stopped: boolean;
}

const sessionStorage = new AsyncLocalStorage<SessionState>();
let fallbackSession: SessionState | null = null;

export function runWithSession<T>(session: SessionState, fn: () => T): T {
  const prev = fallbackSession;
  fallbackSession = session;
  try {
    return sessionStorage.run(session, fn);
  } finally {
    fallbackSession = prev;
  }
}

export function getActiveSession(): SessionState | null {
  return sessionStorage.getStore() ?? fallbackSession;
}

export function setFallbackSession(session: SessionState | null): void {
  fallbackSession = session;
}

export function createSessionState(launch: LaunchPayload): SessionState {
  const prefs: Record<string, unknown> = { ...(launch.preferences ?? {}) };
  if (launch.preferenceKeyMap) {
    for (const [normalized, original] of Object.entries(launch.preferenceKeyMap)) {
      if (normalized in prefs && !(original in prefs)) {
        prefs[original] = prefs[normalized];
      }
    }
  }
  return {
    launch,
    preferences: prefs,
    callbacks: new Map(),
    nextCallbackId: 1,
    stopped: false,
  };
}
