import fs from 'node:fs';
import readline from 'node:readline';
import React from 'react';
import { createSessionState, runWithSession, type SessionState } from './context';
import { loadExtensionModule } from './moduleLoader';
import { NavigationHost } from './navigation';
import type { HostToWorkerMessage, LaunchPayload } from './protocol';
import { mountRaycastRoot } from './reconciler';
import { initIpcTransport, rpcClient, sendToHost } from './rpcClient';

const sessions = new Map<string, SessionState>();

function buildLaunchProps(payload: LaunchPayload) {
  const args: Record<string, unknown> = { ...(payload.arguments ?? {}) };
  if (payload.argumentKeyMap) {
    for (const [normalized, original] of Object.entries(payload.argumentKeyMap)) {
      if (normalized in args && !(original in args)) {
        args[original] = args[normalized];
      }
    }
  }
  return {
    arguments: args,
    fallbackText: payload.fallbackText,
    launchType: payload.launchType,
    launchContext: payload.launchContext,
  };
}

function stopSession(sessionId: string): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  session.stopped = true;
  sessions.delete(sessionId);
  try {
    session.unmount?.();
  } catch (err) {
    console.error(`Error unmounting session ${sessionId}:`, err);
  }
  session.callbacks.clear();
}

async function handleLaunch(payload: LaunchPayload): Promise<void> {
  // Replace any prior session with the same id
  stopSession(payload.sessionId);

  if (payload.supportPath) {
    fs.mkdirSync(payload.supportPath, { recursive: true });
  }

  const session = createSessionState(payload);
  sessions.set(payload.sessionId, session);

  try {
    const mod = runWithSession(session, () => loadExtensionModule(payload.entryPath, session));
    const entry = (mod?.default ?? mod) as unknown;
    const launchProps = buildLaunchProps(payload);

    if (payload.commandMode === 'no-view') {
      if (typeof entry !== 'function') {
        throw new Error(`Command '${payload.commandName}' does not export a default function`);
      }
      await runWithSession(session, () =>
        Promise.resolve((entry as (props: unknown) => unknown)(launchProps)),
      );
      if (!session.stopped) {
        sessions.delete(payload.sessionId);
        sendToHost({ type: 'commandDone', sessionId: payload.sessionId });
      }
      return;
    }

    if (typeof entry !== 'function' && (typeof entry !== 'object' || entry === null)) {
      throw new Error(`Command '${payload.commandName}' does not export a React component`);
    }

    const Component = entry as React.ComponentType<Record<string, unknown>>;
    let currentStackDepth = 1;

    const rootElement = React.createElement(NavigationHost, {
      onStackDepthChange: (depth: number) => {
        currentStackDepth = depth;
      },
      onRegisterPop: (pop: () => void) => {
        session.popStack = pop;
        return () => {
          if (session.popStack === pop) {
            session.popStack = undefined;
          }
        };
      },
      children: React.createElement(Component, launchProps),
    });

    const mounted = mountRaycastRoot(
      session,
      rootElement,
      (tree) => {
        if (session.stopped) return;
        const navTitle =
          (tree[0]?.children?.[0]?.props?.navigationTitle as string | undefined) ?? undefined;
        if (payload.commandMode === 'menu-bar') {
          sendToHost({
            type: 'menuBarUpdate',
            sessionId: payload.sessionId,
            tree,
          });
        } else if (payload.commandMode === 'widget') {
          const isLoading = tree[0]?.children?.[0]?.props?.isLoading === true;
          sendToHost({
            type: 'widgetUpdate',
            sessionId: payload.sessionId,
            tree,
            isLoading,
          });
        } else {
          sendToHost({
            type: 'render',
            sessionId: payload.sessionId,
            stackDepth: currentStackDepth,
            tree,
            navigationTitle: navTitle,
          });
        }
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Render error in ${payload.extensionId}/${payload.commandName}:`, msg);
        if (!session.stopped) {
          sendToHost({
            type: 'commandDone',
            sessionId: payload.sessionId,
            error: msg,
          });
        }
      },
    );

    session.unmount = mounted.unmount;
  } catch (err) {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(`Failed to launch ${payload.extensionId}/${payload.commandName}:`, msg);
    sessions.delete(payload.sessionId);
    sendToHost({
      type: 'commandDone',
      sessionId: payload.sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleEvent(sessionId: string, callbackId: string, args: unknown[]): Promise<void> {
  const session = sessions.get(sessionId);
  if (!session || session.stopped) return;
  const cb = session.callbacks.get(callbackId);
  if (!cb) return;
  try {
    await runWithSession(session, () => Promise.resolve(cb(...args)));
  } catch (err) {
    console.error(`Callback ${callbackId} failed in ${sessionId}:`, err);
  }
}

export function dispatchHostMessage(msg: HostToWorkerMessage): void {
  switch (msg.type) {
    case 'launch':
      void handleLaunch(msg.payload);
      break;
    case 'event':
      void handleEvent(msg.sessionId, msg.callbackId, msg.args ?? []);
      break;
    case 'pop': {
      const session = sessions.get(msg.sessionId);
      if (session && !session.stopped) {
        runWithSession(session, () => {
          session.popStack?.();
        });
      }
      break;
    }
    case 'stop':
      stopSession(msg.sessionId);
      break;
    case 'rpcResponse':
      rpcClient.handleResponse(msg.id, msg.result, msg.error);
      break;
    case 'shutdown':
      for (const id of Array.from(sessions.keys())) {
        stopSession(id);
      }
      rpcClient.rejectAll('Host shutting down');
      process.exit(0);
  }
}

export function startHostLoop(): void {
  initIpcTransport();
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed) as HostToWorkerMessage;
      dispatchHostMessage(msg);
    } catch (err) {
      console.error('Malformed host message:', err);
    }
  });

  rl.on('close', () => {
    for (const id of Array.from(sessions.keys())) {
      stopSession(id);
    }
    process.exit(0);
  });

  sendToHost({ type: 'ready' });
}

// Start loop automatically when executed as main entry (skip only inside Vitest worker)
if (!process.env.VITEST_WORKER_ID) {
  startHostLoop();
}
