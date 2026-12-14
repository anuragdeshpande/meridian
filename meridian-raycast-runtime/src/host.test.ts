import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createSessionState, runWithSession } from './context';
import { mountRaycastRoot } from './reconciler';
import { NavigationHost } from './navigation';
import { List, ActionPanel, Action, Detail, Form, MenuBarExtra, Widget } from './api/components';
import { Icon } from './api/enums';
import { Cache, environment, getPreferenceValues } from './api/runtimeApi';
import type { LaunchPayload, VNode, WorkerToHostMessage } from './protocol';

function makeLaunch(overrides: Partial<LaunchPayload> = {}): LaunchPayload {
  return {
    sessionId: 'test-session-1',
    extensionId: 'raycast.test.ext',
    extensionName: 'ext',
    ownerOrAuthorName: 'test',
    commandName: 'cmd',
    commandMode: 'view',
    entryPath: '/tmp/nonexistent.js',
    assetsPath: '/tmp/assets',
    supportPath: fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rc-support-')),
    isDevelopment: false,
    appearance: 'dark',
    textSize: 'medium',
    launchType: 'userInitiated',
    preferences: { normalized_key: 'hello' },
    preferenceKeyMap: { normalized_key: 'normalized-key' },
    ...overrides,
  };
}

function findNode(nodes: VNode[], type: string): VNode | undefined {
  for (const n of nodes) {
    if (n.type === type) return n;
    const found = findNode(n.children, type);
    if (found) return found;
  }
  return undefined;
}

describe('meridian-raycast-runtime reconciler & APIs', () => {
  let tmpSupport: string;

  beforeEach(() => {
    tmpSupport = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rc-test-'));
  });

  it('renders List with Item, actions slot, detail metadata slot, and searchBarAccessory slot', async () => {
    const session = createSessionState(makeLaunch({ supportPath: tmpSupport }));
    const commits: VNode[][] = [];

    function DemoView() {
      const [query, setQuery] = React.useState('');
      return React.createElement(
        List,
        {
          searchText: query,
          onSearchTextChange: setQuery,
          isShowingDetail: true,
          searchBarAccessory: React.createElement(
            List.Dropdown,
            { tooltip: 'Filter', onChange: () => {} },
            React.createElement(List.Dropdown.Item, { title: 'All', value: 'all' }),
          ),
        },
        React.createElement(List.Item, {
          title: `Item:${query || 'init'}`,
          icon: Icon.Rocket,
          actions: React.createElement(
            ActionPanel,
            null,
            React.createElement(Action, {
              title: 'Run It',
              onAction: () => setQuery('clicked'),
            }),
          ),
          detail: React.createElement(List.Item.Detail, {
            markdown: '# Hello',
            metadata: React.createElement(
              List.Item.Detail.Metadata,
              null,
              React.createElement(List.Item.Detail.Metadata.Label, {
                title: 'Status',
                text: 'Ready',
              }),
            ),
          }),
        }),
      );
    }

    const mounted = mountRaycastRoot(
      session,
      React.createElement(NavigationHost, null, React.createElement(DemoView)),
      (tree) => commits.push(tree),
      (err) => {
        throw err;
      },
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(commits.length).toBeGreaterThanOrEqual(1);
    const initialTree = commits[commits.length - 1];
    const item = findNode(initialTree, 'List.Item');
    expect(item?.props.title).toBe('Item:init');

    const action = findNode(initialTree, 'Action');
    expect(action?.props.title).toBe('Run It');
    const cbId = (action?.props.onAction as { __cb: string }).__cb;
    expect(cbId).toMatch(/^cb_/);

    // Invoke callback and verify state update re-renders
    runWithSession(session, () => {
      session.callbacks.get(cbId)?.();
    });
    await new Promise((r) => setTimeout(r, 20));
    const updatedTree = commits[commits.length - 1];
    const updatedItem = findNode(updatedTree, 'List.Item');
    expect(updatedItem?.props.title).toBe('Item:clicked');
    expect(findNode(updatedTree, 'Dropdown.Item')?.props.title).toBe('All');
    expect(findNode(updatedTree, 'Metadata.Label')?.props.text).toBe('Ready');

    mounted.unmount();
  });

  it('supports Action.Push and popStack navigation', async () => {
    const session = createSessionState(makeLaunch({ supportPath: tmpSupport }));
    const commits: VNode[][] = [];

    function SecondView() {
      return React.createElement(Detail, { markdown: 'Second Screen' });
    }

    function FirstView() {
      return React.createElement(
        List,
        null,
        React.createElement(List.Item, {
          title: 'Go Next',
          actions: React.createElement(
            ActionPanel,
            null,
            React.createElement(Action.Push, {
              title: 'Push',
              target: React.createElement(SecondView),
            }),
          ),
        }),
      );
    }

    const mounted = mountRaycastRoot(
      session,
      React.createElement(NavigationHost, {
        onRegisterPop: (pop: () => void) => {
          session.popStack = pop;
        },
        children: React.createElement(FirstView),
      }),
      (tree) => commits.push(tree),
      (err) => {
        throw err;
      },
    );

    await new Promise((r) => setTimeout(r, 20));
    const pushAction = findNode(commits[commits.length - 1], 'Action.Push');
    const pushCb = (pushAction?.props.onAction as { __cb: string }).__cb;
    runWithSession(session, () => session.callbacks.get(pushCb)?.());

    await new Promise((r) => setTimeout(r, 20));
    expect(findNode(commits[commits.length - 1], 'Detail')?.props.markdown).toBe('Second Screen');

    runWithSession(session, () => session.popStack?.());
    await new Promise((r) => setTimeout(r, 20));
    expect(findNode(commits[commits.length - 1], 'List.Item')?.props.title).toBe('Go Next');

    mounted.unmount();
  });

  it('persists Cache synchronously and exposes original preference keys', () => {
    const session = createSessionState(makeLaunch({ supportPath: tmpSupport }));
    runWithSession(session, () => {
      expect(environment.extensionName).toBe('ext');
      const prefs = getPreferenceValues<Record<string, unknown>>();
      expect(prefs.normalized_key).toBe('hello');
      expect(prefs['normalized-key']).toBe('hello');

      const cache = new Cache({ namespace: 'unit' });
      expect(cache.isEmpty).toBe(true);
      cache.set('k1', 'v1');
      expect(cache.get('k1')).toBe('v1');
      expect(cache.has('k1')).toBe(true);

      const cache2 = new Cache({ namespace: 'unit' });
      expect(cache2.get('k1')).toBe('v1');
    });
  });

  it('renders Form and MenuBarExtra trees cleanly', async () => {
    const session = createSessionState(makeLaunch({ supportPath: tmpSupport }));
    const commits: VNode[][] = [];

    const el = React.createElement(
      Form,
      {
        actions: React.createElement(
          ActionPanel,
          null,
          React.createElement(Action.SubmitForm, { title: 'Submit', onSubmit: () => {} }),
        ),
      },
      React.createElement(Form.TextField, { id: 'name', title: 'Name', defaultValue: 'Meridian' }),
      React.createElement(
        MenuBarExtra,
        { title: 'Weather' },
        React.createElement(MenuBarExtra.Item, { title: '72°F' }),
      ),
    );

    const mounted = mountRaycastRoot(
      session,
      el,
      (tree) => commits.push(tree),
      (err) => {
        throw err;
      },
    );

    await new Promise((r) => setTimeout(r, 20));
    const tree = commits[commits.length - 1];
    expect(findNode(tree, 'Form.TextField')?.props.defaultValue).toBe('Meridian');
    expect(findNode(tree, 'Action.SubmitForm')?.props.title).toBe('Submit');
    expect(findNode(tree, 'MenuBarExtra.Item')?.props.title).toBe('72°F');
    mounted.unmount();
  });
});

describe('built host.cjs child process E2E with real Raycast extensions', () => {
  const hostCjs = path.resolve(__dirname, '../dist/host.cjs');
  const raycastExtRoot = path.join(os.homedir(), '.config/raycast/extensions');

  it('runs bundled host.cjs and renders real installed Raycast extensions (view & menu-bar) if present', async () => {
    if (!fs.existsSync(hostCjs) || !fs.existsSync(raycastExtRoot)) {
      return;
    }

    const desiredView = new Set([
      'git-commands',
      'composerize',
      'icd10-lookup',
      'markdown-reference',
      'installed-extensions',
    ]);
    const desiredMenuBar = new Set(['menubar-weather', 'menubar-calendar']);

    const dirs = fs.readdirSync(raycastExtRoot);
    const targets: Array<{
      dir: string;
      pkg: Record<string, unknown>;
      cmd: string;
      mode: 'view' | 'menu-bar';
    }> = [];
    for (const d of dirs) {
      const full = path.join(raycastExtRoot, d);
      const pj = path.join(full, 'package.json');
      if (!fs.existsSync(pj)) continue;
      const pkg = JSON.parse(fs.readFileSync(pj, 'utf8')) as {
        name?: string;
        author?: string;
        commands?: Array<{ name: string; mode: string }>;
      };
      if (!pkg.name || !pkg.commands?.length) continue;
      if (desiredView.has(pkg.name)) {
        const viewCmd = pkg.commands.find((c) => c.mode === 'view');
        if (viewCmd) {
          targets.push({
            dir: full,
            pkg,
            cmd: viewCmd.name,
            mode: 'view',
          });
        }
      } else if (desiredMenuBar.has(pkg.name)) {
        const mbCmd = pkg.commands.find((c) => c.mode === 'menu-bar');
        if (mbCmd) {
          targets.push({
            dir: full,
            pkg,
            cmd: mbCmd.name,
            mode: 'menu-bar',
          });
        }
      }
    }
    if (targets.length === 0) return;

    const childEnv = { ...process.env };
    delete childEnv.VITEST;
    delete childEnv.VITEST_WORKER_ID;
    const child = spawn(process.execPath, [hostCjs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
    });

    const messages: WorkerToHostMessage[] = [];
    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      let nl = stdoutBuf.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          const msg = JSON.parse(line) as WorkerToHostMessage;
          messages.push(msg);
          if (msg.type === 'rpcCall') {
            const result = msg.method === 'applications.list' ? [] : true;
            child.stdin.write(JSON.stringify({ type: 'rpcResponse', id: msg.id, result }) + '\n');
          }
        }
        nl = stdoutBuf.indexOf('\n');
      }
    });

    const waitFor = async (
      pred: (m: WorkerToHostMessage) => boolean,
      timeoutMs = 5000,
      label = 'message',
    ) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const match = messages.find(pred);
        if (match) return match;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(
        `Timed out waiting for ${label}. Received types: ${messages.map((m) => `${m.type}:${'sessionId' in m ? m.sessionId : ''}`).join(', ')}`,
      );
    };

    await waitFor((m) => m.type === 'ready', 5000, 'ready');

    for (const target of targets) {
      const sid = `e2e_${String(target.pkg.name)}`;
      const launchMsg = {
        type: 'launch',
        payload: {
          sessionId: sid,
          extensionId: `raycast.test.${String(target.pkg.name)}`,
          extensionName: String(target.pkg.name),
          ownerOrAuthorName: String(target.pkg.author ?? 'author'),
          commandName: target.cmd,
          commandMode: target.mode,
          entryPath: path.join(target.dir, `${target.cmd}.js`),
          assetsPath: path.join(target.dir, 'assets'),
          supportPath: fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')),
          isDevelopment: false,
          appearance: 'dark',
          textSize: 'medium',
          launchType: 'userInitiated',
          preferences: {},
        },
      };
      child.stdin.write(JSON.stringify(launchMsg) + '\n');

      const expectedType = target.mode === 'menu-bar' ? 'menuBarUpdate' : 'render';
      const rendered = await waitFor(
        (m) =>
          m.type === expectedType &&
          m.sessionId === sid &&
          m.tree.length > 0 &&
          !findNode(m.tree, 'rc-error'),
        5000,
        `${String(target.pkg.name)} (${expectedType})`,
      );
      expect(rendered.type).toBe(expectedType);
      if (rendered.type === 'render' || rendered.type === 'menuBarUpdate') {
        expect(findNode(rendered.tree, 'rc-error')).toBeUndefined();
      }

      child.stdin.write(JSON.stringify({ type: 'stop', sessionId: sid }) + '\n');
    }

    child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
    await new Promise<void>((resolve) => child.on('exit', () => resolve()));
  }, 20000);

  it('executes a no-view Raycast command with host RPC round-trip via host.cjs', async () => {
    if (!fs.existsSync(hostCjs)) {
      return;
    }

    const tmpExtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-noview-e2e-'));
    const entryFile = path.join(tmpExtDir, 'copy-info.js');
    fs.writeFileSync(
      entryFile,
      `"use strict";
const { Clipboard, showToast, environment } = require("@raycast/api");
module.exports = async function Command() {
  await Clipboard.copy("ext=" + environment.extensionName);
  await showToast({ title: "Copied" });
};
`,
      'utf8',
    );

    const childEnv = { ...process.env };
    delete childEnv.VITEST;
    delete childEnv.VITEST_WORKER_ID;
    const child = spawn(process.execPath, [hostCjs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
    });

    const messages: WorkerToHostMessage[] = [];
    const rpcMethods: string[] = [];
    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      let nl = stdoutBuf.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          const msg = JSON.parse(line) as WorkerToHostMessage;
          messages.push(msg);
          if (msg.type === 'rpcCall') {
            rpcMethods.push(msg.method);
            child.stdin.write(
              JSON.stringify({ type: 'rpcResponse', id: msg.id, result: true }) + '\n',
            );
          }
        }
        nl = stdoutBuf.indexOf('\n');
      }
    });

    const waitFor = async (pred: (m: WorkerToHostMessage) => boolean, timeoutMs = 4000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const match = messages.find(pred);
        if (match) return match;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for message. Received: ${JSON.stringify(messages)}`);
    };

    await waitFor((m) => m.type === 'ready');

    const sid = 'e2e_noview_1';
    child.stdin.write(
      JSON.stringify({
        type: 'launch',
        payload: makeLaunch({
          sessionId: sid,
          extensionName: 'noview-fixture',
          commandName: 'copy-info',
          commandMode: 'no-view',
          entryPath: entryFile,
          supportPath: tmpExtDir,
        }),
      }) + '\n',
    );

    const doneMsg = await waitFor((m) => m.type === 'commandDone' && m.sessionId === sid);
    expect(doneMsg.type).toBe('commandDone');
    if (doneMsg.type === 'commandDone') {
      expect(doneMsg.error).toBeUndefined();
    }
    expect(rpcMethods).toContain('clipboard.copy');
    expect(rpcMethods).toContain('toast.show');

    child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
    await new Promise<void>((resolve) => child.on('exit', () => resolve()));
    fs.rmSync(tmpExtDir, { recursive: true, force: true });
  });

  it('isolates environment, preferences, and LocalStorage across concurrent sessions in host.cjs', async () => {
    if (!fs.existsSync(hostCjs)) {
      return;
    }

    const tmpExtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-concurrent-e2e-'));
    const makeCmd = (file: string) => {
      const p = path.join(tmpExtDir, file);
      fs.writeFileSync(
        p,
        `"use strict";
const { environment, getPreferenceValues, LocalStorage } = require("@raycast/api");
module.exports = async function Command() {
  await new Promise((r) => setTimeout(r, 80));
  const prefs = getPreferenceValues();
  await LocalStorage.setItem("seen", environment.assetsPath + "|" + prefs.token);
};
`,
        'utf8',
      );
      return p;
    };

    const entryA = makeCmd('cmd-a.js');
    const entryB = makeCmd('cmd-b.js');

    const childEnv = { ...process.env };
    delete childEnv.VITEST;
    delete childEnv.VITEST_WORKER_ID;
    const child = spawn(process.execPath, [hostCjs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
    });

    const messages: WorkerToHostMessage[] = [];
    const storageWrites: Array<{ sessionId: string; value: unknown }> = [];
    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      let nl = stdoutBuf.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          const msg = JSON.parse(line) as WorkerToHostMessage;
          messages.push(msg);
          if (msg.type === 'rpcCall') {
            if (msg.method === 'storage.setItem') {
              storageWrites.push({
                sessionId: msg.sessionId,
                value: (msg.params as { value?: unknown })?.value,
              });
            }
            child.stdin.write(
              JSON.stringify({ type: 'rpcResponse', id: msg.id, result: {} }) + '\n',
            );
          }
        }
        nl = stdoutBuf.indexOf('\n');
      }
    });

    const waitFor = async (pred: (m: WorkerToHostMessage) => boolean, timeoutMs = 4000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const match = messages.find(pred);
        if (match) return match;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for message. Received: ${JSON.stringify(messages)}`);
    };

    await waitFor((m) => m.type === 'ready');

    const sidA = 'concurrent_a';
    const sidB = 'concurrent_b';
    child.stdin.write(
      JSON.stringify({
        type: 'launch',
        payload: makeLaunch({
          sessionId: sidA,
          extensionId: 'raycast.test.exta',
          extensionName: 'exta',
          commandName: 'cmd-a',
          commandMode: 'no-view',
          entryPath: entryA,
          assetsPath: '/tmp/assets-ext-a',
          supportPath: path.join(tmpExtDir, 'sup-a'),
          preferences: { token: 'alpha' },
        }),
      }) + '\n',
    );
    child.stdin.write(
      JSON.stringify({
        type: 'launch',
        payload: makeLaunch({
          sessionId: sidB,
          extensionId: 'raycast.test.extb',
          extensionName: 'extb',
          commandName: 'cmd-b',
          commandMode: 'no-view',
          entryPath: entryB,
          assetsPath: '/tmp/assets-ext-b',
          supportPath: path.join(tmpExtDir, 'sup-b'),
          preferences: { token: 'beta' },
        }),
      }) + '\n',
    );

    await waitFor((m) => m.type === 'commandDone' && m.sessionId === sidA);
    await waitFor((m) => m.type === 'commandDone' && m.sessionId === sidB);

    expect(storageWrites).toContainEqual({ sessionId: sidA, value: '/tmp/assets-ext-a|alpha' });
    expect(storageWrites).toContainEqual({ sessionId: sidB, value: '/tmp/assets-ext-b|beta' });

    child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
    await new Promise<void>((resolve) => child.on('exit', () => resolve()));
    fs.rmSync(tmpExtDir, { recursive: true, force: true });
  });

  it('uses Raycast OAuth redirect URIs and raycast:// createDeeplink when raycastDeeplinkEnabled is true', async () => {
    const tmpExtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rc-oauth-'));
    const entryOff = path.join(tmpExtDir, 'off.js');
    const entryOn = path.join(tmpExtDir, 'on.js');
    const makeEntry = () => `
      const { OAuth, LocalStorage } = require('@raycast/api');
      const { createDeeplink } = require('@raycast/utils');
      module.exports = async function Command() {
        const webClient = new OAuth.PKCEClient({ redirectMethod: OAuth.RedirectMethod.Web, providerName: 'Test' });
        const appClient = new OAuth.PKCEClient({ redirectMethod: OAuth.RedirectMethod.App, providerName: 'Test' });
        const appUriClient = new OAuth.PKCEClient({ redirectMethod: OAuth.RedirectMethod.AppURI, providerName: 'Test' });
        const webReq = await webClient.authorizationRequest({ endpoint: 'https://example.com/auth', clientId: 'cid', scope: 'read' });
        const appReq = await appClient.authorizationRequest({ endpoint: 'https://example.com/auth', clientId: 'cid', scope: 'read' });
        const appUriReq = await appUriClient.authorizationRequest({ endpoint: 'https://example.com/auth', clientId: 'cid', scope: 'read' });
        const authRes = await webClient.authorize(webReq);
        const tokens = await webClient.getTokens();
        const deeplink = createDeeplink({ command: 'open-item' });
        await LocalStorage.setItem('result', JSON.stringify({
          web: webReq.redirectURI,
          app: appReq.redirectURI,
          appUri: appUriReq.redirectURI,
          code: authRes.authorizationCode,
          expired: tokens?.isExpired(),
          deeplink,
        }));
      };
    `;
    fs.writeFileSync(entryOff, makeEntry(), 'utf8');
    fs.writeFileSync(entryOn, makeEntry(), 'utf8');

    const childEnv = { ...process.env };
    delete childEnv.VITEST;
    delete childEnv.VITEST_WORKER_ID;
    const child = spawn(process.execPath, [hostCjs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
    });
    const messages: Array<Record<string, unknown>> = [];
    const results: Record<string, Record<string, unknown>> = {};
    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      let nl = stdoutBuf.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          const msg = JSON.parse(line) as Record<string, unknown>;
          messages.push(msg);
          if (msg.type === 'rpcCall') {
            const rpcId = msg.id as string;
            const sid = msg.sessionId as string;
            const method = msg.method as string;
            const params = (msg.params ?? {}) as Record<string, unknown>;
            if (method === 'storage.setItem' && params.key === 'result') {
              results[sid] = JSON.parse(String(params.value));
              child.stdin.write(
                JSON.stringify({ type: 'rpcResponse', id: rpcId, result: true }) + '\n',
              );
            } else if (method === 'oauth.authorize') {
              child.stdin.write(
                JSON.stringify({
                  type: 'rpcResponse',
                  id: rpcId,
                  result: { authorizationCode: `code-for-${sid}` },
                }) + '\n',
              );
            } else if (method === 'oauth.getTokens') {
              child.stdin.write(
                JSON.stringify({
                  type: 'rpcResponse',
                  id: rpcId,
                  result: {
                    tokens: {
                      access_token: 'tok',
                      expires_in: sid === 'oauth_off' ? 0 : 3600,
                      updatedAt: Date.now(),
                    },
                  },
                }) + '\n',
              );
            } else {
              child.stdin.write(
                JSON.stringify({ type: 'rpcResponse', id: rpcId, result: true }) + '\n',
              );
            }
          }
        }
        nl = stdoutBuf.indexOf('\n');
      }
    });

    const waitFor = async (pred: (m: Record<string, unknown>) => boolean, timeoutMs = 4000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const found = messages.find(pred);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for message. Received: ${JSON.stringify(messages)}`);
    };

    await waitFor((m) => m.type === 'ready');

    child.stdin.write(
      JSON.stringify({
        type: 'launch',
        payload: makeLaunch({
          sessionId: 'oauth_off',
          extensionId: 'raycast.acme.github',
          extensionName: 'github',
          ownerOrAuthorName: 'acme',
          commandName: 'login',
          commandMode: 'no-view',
          entryPath: entryOff,
          raycastDeeplinkEnabled: false,
        }),
      }) + '\n',
    );
    await waitFor((m) => m.type === 'commandDone' && m.sessionId === 'oauth_off');

    child.stdin.write(
      JSON.stringify({
        type: 'launch',
        payload: makeLaunch({
          sessionId: 'oauth_on',
          extensionId: 'raycast.acme.github',
          extensionName: 'github',
          ownerOrAuthorName: 'acme',
          commandName: 'login',
          commandMode: 'no-view',
          entryPath: entryOn,
          raycastDeeplinkEnabled: true,
        }),
      }) + '\n',
    );
    await waitFor((m) => m.type === 'commandDone' && m.sessionId === 'oauth_on');

    expect(results.oauth_off).toEqual({
      web: 'meridian://oauth/callback',
      app: 'meridian://oauth/callback',
      appUri: 'meridian://oauth/callback',
      code: 'code-for-oauth_off',
      expired: true,
      deeplink: 'meridian://extensions/acme/github/open-item',
    });

    expect(results.oauth_on).toEqual({
      web: 'https://raycast.com/redirect?packageName=Extension',
      app: 'raycast://oauth?package_name=Extension',
      appUri: 'com.raycast:/oauth?package_name=Extension',
      code: 'code-for-oauth_on',
      expired: false,
      deeplink: 'raycast://extensions/acme/github/open-item',
    });

    child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
    await new Promise<void>((resolve) => child.on('exit', () => resolve()));
    fs.rmSync(tmpExtDir, { recursive: true, force: true });
  });

  it('renders Widget templates and emits widgetUpdate with isLoading transitions', async () => {
    const tmpSupport = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rc-widget-sup-'));
    const session = createSessionState(
      makeLaunch({ supportPath: tmpSupport, commandMode: 'widget' }),
    );
    const commits: VNode[][] = [];

    function DemoWidgets() {
      return React.createElement(
        Widget.List,
        {
          isLoading: false,
          layout: Widget.List.Layout.Rows,
          actions: React.createElement(
            ActionPanel,
            null,
            React.createElement(Action, { title: 'Open', onAction: () => {} }),
          ),
        },
        React.createElement(Widget.List.Item, {
          id: 'item-1',
          title: 'First item',
          subtitle: 'Detail',
          actions: React.createElement(
            ActionPanel,
            null,
            React.createElement(Action.OpenInBrowser, { url: 'https://example.com' }),
          ),
        }),
        React.createElement(Widget.Status, { isLoading: false, title: 'OK', subtitle: 'Healthy' }),
        React.createElement(
          Widget.Stats,
          { isLoading: false },
          React.createElement(Widget.Stats.Item, { id: 'cpu', label: 'CPU', value: '18%' }),
        ),
        React.createElement(
          Widget.Gauges,
          { isLoading: false },
          React.createElement(Widget.Gauges.Item, { label: 'Disk', value: 0.42 }),
        ),
        React.createElement(Widget.Media, { isLoading: false, title: 'Track', isPlaying: true }),
        React.createElement(Widget.Timer, { isLoading: false, title: 'Focus', seconds: 300 }),
        React.createElement(
          Widget.Charts,
          { isLoading: false },
          React.createElement(Widget.Charts.Item, { value: 12 }),
        ),
      );
    }

    const mounted = mountRaycastRoot(
      session,
      React.createElement(NavigationHost, null, React.createElement(DemoWidgets)),
      (tree) => commits.push(tree),
      (err) => {
        throw err;
      },
    );

    await new Promise((r) => setTimeout(r, 20));
    const latest = commits[commits.length - 1];
    expect(findNode(latest, 'Widget.List')?.props.isLoading).toBe(false);
    expect(findNode(latest, 'Widget.List.Item')?.props.title).toBe('First item');
    expect(findNode(latest, 'Widget.Status')?.props.title).toBe('OK');
    expect(findNode(latest, 'Widget.Stats.Item')?.props.value).toBe('18%');
    expect(findNode(latest, 'Widget.Gauges.Item')?.props.value).toBe(0.42);
    expect(findNode(latest, 'Widget.Media')?.props.isPlaying).toBe(true);
    expect(findNode(latest, 'Widget.Timer')?.props.seconds).toBe(300);
    expect(findNode(latest, 'Widget.Charts.Item')?.props.value).toBe(12);
    mounted.unmount();

    // Verify subprocess widgetUpdate protocol message (isLoading true -> false)
    const tmpWidgetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rc-widget-'));
    const entryWidget = path.join(tmpWidgetDir, 'status-widget.js');
    fs.writeFileSync(
      entryWidget,
      `"use strict";
const React = require("react");
const { Widget, ActionPanel, Action } = require("@raycast/api");
module.exports = function StatusWidget() {
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    const t = setTimeout(() => setLoading(false), 30);
    return () => clearTimeout(t);
  }, []);
  return React.createElement(Widget.Status, {
    isLoading: loading,
    title: loading ? "Loading" : "Ready",
    subtitle: "Subprocess widget",
    actions: React.createElement(ActionPanel, null, React.createElement(Action.OpenInBrowser, { url: "https://example.com" }))
  });
};
`,
      'utf8',
    );

    const childEnv = { ...process.env };
    delete childEnv.VITEST;
    delete childEnv.VITEST_WORKER_ID;
    const child = spawn(process.execPath, [hostCjs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
    });
    const widgetUpdates: Array<{ isLoading: boolean; tree: VNode[] }> = [];
    let isReady = false;
    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      let nl = stdoutBuf.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          const msg = JSON.parse(line) as WorkerToHostMessage;
          if (msg.type === 'ready') isReady = true;
          if (msg.type === 'widgetUpdate' && msg.sessionId === 'wdg_1') {
            widgetUpdates.push({ isLoading: msg.isLoading, tree: msg.tree });
          }
        }
        nl = stdoutBuf.indexOf('\n');
      }
    });

    const waitUntil = async (pred: () => boolean, timeoutMs = 4000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (pred()) return;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error(`Timed out waiting for widget condition; updates=${widgetUpdates.length}`);
    };

    await waitUntil(() => isReady);
    child.stdin.write(
      JSON.stringify({
        type: 'launch',
        payload: makeLaunch({
          sessionId: 'wdg_1',
          commandName: 'status-widget',
          commandMode: 'widget',
          entryPath: entryWidget,
          supportPath: tmpWidgetDir,
        }),
      }) + '\n',
    );
    await waitUntil(() => widgetUpdates.some((u) => u.isLoading === false));
    expect(widgetUpdates.some((u) => u.isLoading === true)).toBe(true);
    const doneUpdate = widgetUpdates.find((u) => u.isLoading === false)!;
    expect(findNode(doneUpdate.tree, 'Widget.Status')?.props.title).toBe('Ready');

    child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
    await new Promise<void>((resolve) => child.on('exit', () => resolve()));
    fs.rmSync(tmpWidgetDir, { recursive: true, force: true });
  });
});
