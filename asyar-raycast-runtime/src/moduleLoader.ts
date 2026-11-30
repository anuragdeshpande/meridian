import Module from 'node:module';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as jsxDevRuntime from 'react/jsx-dev-runtime';
import * as raycastApi from './api/index';
import { createRaycastApiForSession } from './api/index';
import * as raycastUtils from './api/utils';
import type { SessionState } from './context';

let installed = false;
let loadingRaycastApi: ReturnType<typeof createRaycastApiForSession> | null = null;

const reactDomShim = {
  createPortal: (children: unknown) => children,
  flushSync: (fn: () => unknown) => fn(),
};

const reactDomClientShim = {
  createRoot: () => ({
    render: () => {},
    unmount: () => {},
  }),
};

const BUILTIN_OVERRIDES: Record<string, unknown> = {
  '@raycast/api': raycastApi,
  react: React,
  'react/jsx-runtime': jsxRuntime,
  'react/jsx-dev-runtime': jsxDevRuntime,
  'react-dom': reactDomShim,
  'react-dom/client': reactDomClientShim,
};

/**
 * Patches Node's CommonJS module loader so Raycast extension bundles
 * resolve `@raycast/api`, `react`, `react/jsx-runtime`, and `react-dom`
 * directly to our bundled shims, and fall back to our `@raycast/utils`
 * shim when an extension does not ship `@raycast/utils` in its own
 * `node_modules/`.
 */
export function installModuleHooks(): void {
  if (installed) return;
  installed = true;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const M = Module as any;
  const origLoad = M._load;
  const origResolveFilename = M._resolveFilename;

  M._resolveFilename = function patchedResolveFilename(
    request: string,
    parent: unknown,
    isMain: boolean,
    options: unknown,
  ) {
    if (request in BUILTIN_OVERRIDES) {
      return request;
    }
    try {
      return origResolveFilename.call(this, request, parent, isMain, options);
    } catch (err) {
      if (request === '@raycast/utils') {
        return request;
      }
      throw err;
    }
  };

  M._load = function patchedLoad(request: string, parent: unknown, isMain: boolean) {
    if (request === '@raycast/api' && loadingRaycastApi) {
      return loadingRaycastApi;
    }
    if (request in BUILTIN_OVERRIDES) {
      return BUILTIN_OVERRIDES[request];
    }
    try {
      return origLoad.call(this, request, parent, isMain);
    } catch (err) {
      if (request === '@raycast/utils') {
        return raycastUtils;
      }
      throw err;
    }
  };
}

export function loadExtensionModule(
  entryPath: string,
  session?: SessionState,
): Record<string, unknown> {
  installModuleHooks();
  const req = Module.createRequire(entryPath);
  const resolved = req.resolve(entryPath);
  delete req.cache[resolved];
  const prevApi = loadingRaycastApi;
  if (session) {
    loadingRaycastApi = createRaycastApiForSession(session);
  }
  try {
    return req(resolved) as Record<string, unknown>;
  } finally {
    loadingRaycastApi = prevApi;
  }
}
