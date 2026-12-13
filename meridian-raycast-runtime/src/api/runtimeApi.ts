import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getActiveSession, type SessionState } from '../context';
import { rpcClient } from '../rpcClient';
import { AI, Alert, LaunchType, PopToRootType, Toast as ToastNs } from './enums';

// ── environment ───────────────────────────────────────────────────────────────

function requireSession(
  resolveSession: () => SessionState | null = getActiveSession,
): SessionState {
  const session = resolveSession();
  if (!session) {
    throw new Error('No active Raycast extension session');
  }
  return session;
}

function makeEnvironmentProxy(resolveSession: () => SessionState | null): Record<string, unknown> {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        const session = resolveSession();
        const l = session?.launch;
        switch (prop) {
          case 'extensionName':
            return l?.extensionName ?? '';
          case 'commandName':
            return l?.commandName ?? '';
          case 'commandMode':
            return l?.commandMode ?? 'view';
          case 'assetsPath':
            return l?.assetsPath ?? '';
          case 'supportPath':
            return l?.supportPath ?? '';
          case 'isDevelopment':
            return l?.isDevelopment ?? false;
          case 'appearance':
            return l?.appearance ?? 'dark';
          case 'theme':
            return l?.appearance ?? 'dark';
          case 'textSize':
            return l?.textSize ?? 'medium';
          case 'launchType':
            return l?.launchType ?? LaunchType.UserInitiated;
          case 'raycastVersion':
            return '1.84.0';
          case 'ownerOrAuthorName':
            return l?.ownerOrAuthorName ?? '';
          case 'canAccess':
            return (api: unknown) => api !== AI;
          default:
            return undefined;
        }
      },
      ownKeys() {
        return [
          'extensionName',
          'commandName',
          'commandMode',
          'assetsPath',
          'supportPath',
          'isDevelopment',
          'appearance',
          'theme',
          'textSize',
          'launchType',
          'raycastVersion',
          'ownerOrAuthorName',
          'canAccess',
        ];
      },
      getOwnPropertyDescriptor(target, prop): PropertyDescriptor {
        return {
          enumerable: true,
          configurable: true,
          value: Reflect.get(target, prop),
        };
      },
    },
  );
}

// ── Cache (synchronous file-backed LRU) ───────────────────────────────────────

export namespace Cache {
  export interface Options {
    namespace?: string;
    capacity?: number;
  }
  export type Subscriber = (key: string | undefined, data: string | undefined) => void;
}

interface CacheEntry {
  value: string;
  size: number;
}

export class Cache {
  static readonly DEFAULT_CAPACITY = 10 * 1024 * 1024;
  private readonly capacity: number;
  private readonly filePath: string | null;
  private entries = new Map<string, CacheEntry>();
  private totalSize = 0;
  private subscribers = new Set<Cache.Subscriber>();

  constructor(options?: Cache.Options, supportPathOverride?: string) {
    this.capacity = options?.capacity ?? Cache.DEFAULT_CAPACITY;
    const ns = (options?.namespace ?? 'default').replace(/[^a-zA-Z0-9._-]/g, '_');
    const supportPath = supportPathOverride ?? getActiveSession()?.launch.supportPath;
    if (supportPath) {
      const cacheDir = path.join(supportPath, '.cache');
      fs.mkdirSync(cacheDir, { recursive: true });
      this.filePath = path.join(cacheDir, `${ns}.json`);
      this.loadFromDisk();
    } else {
      this.filePath = null;
    }
    this.get = this.get.bind(this);
    this.set = this.set.bind(this);
    this.has = this.has.bind(this);
    this.remove = this.remove.bind(this);
    this.clear = this.clear.bind(this);
    this.subscribe = this.subscribe.bind(this);
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Array<[string, string]>;
      if (Array.isArray(raw)) {
        for (const [k, v] of raw) {
          if (typeof k === 'string' && typeof v === 'string') {
            const size = Buffer.byteLength(v, 'utf8');
            this.entries.set(k, { value: v, size });
            this.totalSize += size;
          }
        }
      }
    } catch {
      // Ignore corrupt cache file
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    try {
      const arr = Array.from(this.entries.entries()).map(([k, e]) => [k, e.value]);
      fs.writeFileSync(this.filePath, JSON.stringify(arr), 'utf8');
    } catch {
      // Best-effort persistence
    }
  }

  get storageDirectoryPath(): string {
    return this.filePath ? path.dirname(this.filePath) : '';
  }

  get isEmpty(): boolean {
    return this.entries.size === 0;
  }

  get(key: string): string | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    // Refresh LRU order
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, data: string): void {
    const str = String(data);
    const size = Buffer.byteLength(str, 'utf8');
    const prev = this.entries.get(key);
    if (prev) {
      this.totalSize -= prev.size;
      this.entries.delete(key);
    }
    this.entries.set(key, { value: str, size });
    this.totalSize += size;

    while (this.totalSize > this.capacity && this.entries.size > 1) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      if (oldest) this.totalSize -= oldest.size;
      this.entries.delete(oldestKey);
    }

    this.persistToDisk();
    for (const sub of this.subscribers) {
      try {
        sub(key, str);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  remove(key: string): boolean {
    const prev = this.entries.get(key);
    if (!prev) return false;
    this.totalSize -= prev.size;
    this.entries.delete(key);
    this.persistToDisk();
    for (const sub of this.subscribers) {
      try {
        sub(key, undefined);
      } catch {
        // Ignore
      }
    }
    return true;
  }

  clear(options?: { notifySubscribers?: boolean }): void {
    this.entries.clear();
    this.totalSize = 0;
    this.persistToDisk();
    if (options?.notifySubscribers !== false) {
      for (const sub of this.subscribers) {
        try {
          sub(undefined, undefined);
        } catch {
          // Ignore
        }
      }
    }
  }

  subscribe(subscriber: Cache.Subscriber): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }
}

// ── Shared Types & Classes ────────────────────────────────────────────────────

export interface ToastOptions {
  style?: ToastNs.Style | string;
  title: string;
  message?: string;
  primaryAction?: { title: string; shortcut?: unknown; onAction: (toast: Toast) => void };
  secondaryAction?: { title: string; shortcut?: unknown; onAction: (toast: Toast) => void };
}

export class Toast {
  static Style = ToastNs.Style;
  readonly id: string;
  private _style: string;
  private _title: string;
  private _message?: string;
  private _primaryAction?: ToastOptions['primaryAction'];
  private _secondaryAction?: ToastOptions['secondaryAction'];
  private readonly sessionId: string;

  constructor(options: ToastOptions, sessionId: string) {
    this.id = crypto.randomUUID();
    this.sessionId = sessionId;
    this._style = options.style ?? ToastNs.Style.Success;
    this._title = options.title;
    this._message = options.message;
    this._primaryAction = options.primaryAction;
    this._secondaryAction = options.secondaryAction;
  }

  get style(): string {
    return this._style;
  }
  set style(v: string) {
    this._style = v;
    void this.show();
  }

  get title(): string {
    return this._title;
  }
  set title(v: string) {
    this._title = v;
    void this.show();
  }

  get message(): string | undefined {
    return this._message;
  }
  set message(v: string | undefined) {
    this._message = v;
    void this.show();
  }

  get primaryAction() {
    return this._primaryAction;
  }
  set primaryAction(v: ToastOptions['primaryAction']) {
    this._primaryAction = v;
  }

  get secondaryAction() {
    return this._secondaryAction;
  }
  set secondaryAction(v: ToastOptions['secondaryAction']) {
    this._secondaryAction = v;
  }

  async show(): Promise<void> {
    await rpcClient.call(this.sessionId, 'toast.show', {
      id: this.id,
      style: this._style,
      title: this._title,
      message: this._message,
    });
  }

  async hide(): Promise<void> {
    await rpcClient.call(this.sessionId, 'toast.hide', { id: this.id });
  }
}

export interface ConfirmAlertOptions {
  title: string;
  message?: string;
  icon?: unknown;
  primaryAction?: { title: string; style?: Alert.ActionStyle | string; onAction?: () => void };
  dismissAction?: { title: string; style?: Alert.ActionStyle | string; onAction?: () => void };
  rememberUserChoice?: boolean;
}

export interface ApplicationInfo {
  name: string;
  path: string;
  bundleId?: string;
  localizedName?: string;
}

// ── OAuth ─────────────────────────────────────────────────────────────────────

export namespace OAuth {
  export enum RedirectMethod {
    Web = 'web',
    App = 'app',
    AppURI = 'appURI',
  }

  export interface AuthorizationOptions {
    endpoint: string;
    clientId: string;
    scope: string;
    extraParameters?: Record<string, string>;
  }

  export interface AuthorizationRequest {
    url: string;
    state: string;
    codeVerifier: string;
    codeChallenge: string;
    redirectURI: string;
  }

  export interface TokenSet {
    accessToken: string;
    refreshToken?: string;
    idToken?: string;
    expiresIn?: number;
    scope?: string;
    updatedAt?: Date;
    isExpired: () => boolean;
  }

  export interface TokenResponse {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
    scope?: string;
  }

  export function resolveRedirectUri(
    redirectMethod: RedirectMethod,
    raycastDeeplinkEnabled: boolean,
  ): string {
    if (!raycastDeeplinkEnabled) {
      return 'meridian://oauth/callback';
    }
    switch (redirectMethod) {
      case RedirectMethod.Web:
        return 'https://raycast.com/redirect?packageName=Extension';
      case RedirectMethod.App:
        return 'raycast://oauth?package_name=Extension';
      case RedirectMethod.AppURI:
        return 'com.raycast:/oauth?package_name=Extension';
      default:
        return 'https://raycast.com/redirect?packageName=Extension';
    }
  }

  export class PKCEClient {
    readonly redirectMethod: RedirectMethod;
    readonly providerName: string;
    readonly providerIcon?: unknown;
    readonly description?: string;
    readonly providerId?: string;
    private readonly resolveSession: () => SessionState | null;

    constructor(
      options: {
        redirectMethod: RedirectMethod;
        providerName: string;
        providerIcon?: unknown;
        description?: string;
        providerId?: string;
      },
      resolveSession: () => SessionState | null = getActiveSession,
    ) {
      this.redirectMethod = options.redirectMethod;
      this.providerName = options.providerName;
      this.providerIcon = options.providerIcon;
      this.description = options.description;
      this.providerId =
        options.providerId ?? options.providerName.toLowerCase().replace(/\s+/g, '-');
      this.resolveSession = resolveSession;
    }

    async authorizationRequest(options: AuthorizationOptions): Promise<AuthorizationRequest> {
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
      const state = crypto.randomBytes(16).toString('hex');
      const session = this.resolveSession();
      const redirectURI = resolveRedirectUri(
        this.redirectMethod,
        Boolean(session?.launch.raycastDeeplinkEnabled),
      );
      const u = new URL(options.endpoint);
      u.searchParams.set('client_id', options.clientId);
      u.searchParams.set('redirect_uri', redirectURI);
      u.searchParams.set('response_type', 'code');
      u.searchParams.set('scope', options.scope);
      u.searchParams.set('state', state);
      u.searchParams.set('code_challenge', codeChallenge);
      u.searchParams.set('code_challenge_method', 'S256');
      if (options.extraParameters) {
        for (const [k, v] of Object.entries(options.extraParameters)) {
          u.searchParams.set(k, v);
        }
      }
      return {
        url: u.toString(),
        state,
        codeVerifier,
        codeChallenge,
        redirectURI,
      };
    }

    async authorize(
      request: AuthorizationRequest | AuthorizationOptions,
    ): Promise<{ authorizationCode: string }> {
      const session = requireSession(this.resolveSession);
      const req = 'codeVerifier' in request ? request : await this.authorizationRequest(request);
      return rpcClient.call<{ authorizationCode: string }>(
        session.launch.sessionId,
        'oauth.authorize',
        {
          providerId: this.providerId,
          providerName: this.providerName,
          url: req.url,
          state: req.state,
        },
        180_000,
      );
    }

    async setTokens(tokens: TokenResponse | TokenSet): Promise<void> {
      const session = requireSession(this.resolveSession);
      const raw =
        'access_token' in tokens
          ? tokens
          : {
              access_token: tokens.accessToken,
              refresh_token: tokens.refreshToken,
              id_token: tokens.idToken,
              expires_in: tokens.expiresIn,
              scope: tokens.scope,
            };
      await rpcClient.call(session.launch.sessionId, 'oauth.setTokens', {
        providerId: this.providerId,
        tokens: raw,
      });
    }

    async getTokens(): Promise<TokenSet | undefined> {
      const session = requireSession(this.resolveSession);
      const res = await rpcClient.call<{
        tokens: (TokenResponse & { updatedAt?: number }) | null;
      }>(session.launch.sessionId, 'oauth.getTokens', {
        providerId: this.providerId,
      });
      if (!res.tokens) return undefined;
      const t = res.tokens;
      const updatedAt = t.updatedAt ? new Date(t.updatedAt) : new Date();
      return {
        accessToken: t.access_token,
        refreshToken: t.refresh_token,
        idToken: t.id_token,
        expiresIn: t.expires_in,
        scope: t.scope,
        updatedAt,
        isExpired() {
          if (t.expires_in === undefined || t.expires_in === null) return false;
          return Date.now() >= updatedAt.getTime() + (t.expires_in - 60) * 1000;
        },
      };
    }

    async removeTokens(): Promise<void> {
      const session = requireSession(this.resolveSession);
      await rpcClient.call(session.launch.sessionId, 'oauth.removeTokens', {
        providerId: this.providerId,
      });
    }
  }
}

// ── AI, Diagnostics & Misc ────────────────────────────────────────────────────

export function captureException(exception: unknown): void {
  const msg =
    exception instanceof Error ? (exception.stack ?? exception.message) : String(exception);
  console.error('[captureException]', msg);
}

export const BrowserExtension = {
  async getContent(): Promise<string> {
    throw new Error('BrowserExtension API is not available in Meridian');
  },
  async getTabs(): Promise<Array<{ id: number; url: string; title?: string; active: boolean }>> {
    return [];
  },
};

export const WindowManagement = {
  async getActiveWindow() {
    throw new Error('WindowManagement API from Raycast is not available in extension host');
  },
  async getWindowsOnActiveDesktop() {
    return [];
  },
};

export function createSessionRuntimeApi(resolveSession: () => SessionState | null) {
  const getSessionOrThrow = () => requireSession(resolveSession);
  const sessionEnvironment = makeEnvironmentProxy(resolveSession);

  function sessionGetPreferenceValues<T = Record<string, unknown>>(): T {
    const session = resolveSession();
    return { ...(session?.preferences ?? {}) } as T;
  }

  async function sessionOpenExtensionPreferences(): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'preferences.open', {
      extensionId: session.launch.extensionId,
    });
  }

  async function sessionOpenCommandPreferences(): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'preferences.open', {
      extensionId: session.launch.extensionId,
      commandName: session.launch.commandName,
    });
  }

  class SessionCache extends Cache {
    constructor(options?: Cache.Options) {
      super(options, resolveSession()?.launch.supportPath);
    }
  }

  const SessionLocalStorage = {
    async getItem<T extends string | number | boolean = string>(
      key: string,
    ): Promise<T | undefined> {
      const session = getSessionOrThrow();
      const res = await rpcClient.call<{ value: T | null }>(
        session.launch.sessionId,
        'storage.getItem',
        { key },
      );
      return res.value === null || res.value === undefined ? undefined : res.value;
    },
    async setItem(key: string, value: string | number | boolean): Promise<void> {
      const session = getSessionOrThrow();
      await rpcClient.call(session.launch.sessionId, 'storage.setItem', { key, value });
    },
    async removeItem(key: string): Promise<void> {
      const session = getSessionOrThrow();
      await rpcClient.call(session.launch.sessionId, 'storage.removeItem', { key });
    },
    async allItems<T = Record<string, unknown>>(): Promise<T> {
      const session = getSessionOrThrow();
      const res = await rpcClient.call<{ items: T }>(
        session.launch.sessionId,
        'storage.allItems',
        {},
      );
      return (res.items ?? {}) as T;
    },
    async clear(): Promise<void> {
      const session = getSessionOrThrow();
      await rpcClient.call(session.launch.sessionId, 'storage.clear', {});
    },
  };

  const SessionClipboard = {
    async copy(
      content: string | number | { text?: string; html?: string; file?: string },
      options?: { concealed?: boolean },
    ): Promise<void> {
      const session = getSessionOrThrow();
      const payload =
        typeof content === 'object' && content !== null ? content : { text: String(content) };
      await rpcClient.call(session.launch.sessionId, 'clipboard.copy', {
        ...payload,
        concealed: options?.concealed ?? false,
      });
    },
    async paste(
      content: string | number | { text?: string; html?: string; file?: string },
    ): Promise<void> {
      const session = getSessionOrThrow();
      const payload =
        typeof content === 'object' && content !== null ? content : { text: String(content) };
      await rpcClient.call(session.launch.sessionId, 'clipboard.paste', payload);
    },
    async read(options?: { offset?: number }): Promise<{ text: string; file?: string }> {
      const session = getSessionOrThrow();
      return rpcClient.call<{ text: string; file?: string }>(
        session.launch.sessionId,
        'clipboard.read',
        { offset: options?.offset ?? 0 },
      );
    },
    async readText(options?: { offset?: number }): Promise<string | undefined> {
      const session = getSessionOrThrow();
      const res = await rpcClient.call<{ text?: string | null }>(
        session.launch.sessionId,
        'clipboard.readText',
        { offset: options?.offset ?? 0 },
      );
      return res.text ?? undefined;
    },
    async clear(): Promise<void> {
      const session = getSessionOrThrow();
      await rpcClient.call(session.launch.sessionId, 'clipboard.clear', {});
    },
  };

  async function sessionShowToast(
    styleOrOptions: ToastOptions | ToastNs.Style | string,
    title?: string,
    message?: string,
  ): Promise<Toast> {
    const session = getSessionOrThrow();
    const options: ToastOptions =
      typeof styleOrOptions === 'object'
        ? styleOrOptions
        : {
            style: styleOrOptions,
            title: title ?? '',
            message,
          };
    const toast = new Toast(options, session.launch.sessionId);
    await toast.show();
    return toast;
  }

  async function sessionShowHUD(
    title: string,
    options?: { clearRootSearch?: boolean; popToRootType?: PopToRootType },
  ): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'hud.show', {
      title,
      clearRootSearch: options?.clearRootSearch,
      popToRootType: options?.popToRootType,
    });
  }

  async function sessionConfirmAlert(options: ConfirmAlertOptions): Promise<boolean> {
    const session = getSessionOrThrow();
    const res = await rpcClient.call<{ confirmed: boolean }>(
      session.launch.sessionId,
      'alert.confirm',
      {
        title: options.title,
        message: options.message,
        primaryActionTitle: options.primaryAction?.title ?? 'Confirm',
        primaryActionStyle: options.primaryAction?.style ?? Alert.ActionStyle.Default,
        dismissActionTitle: options.dismissAction?.title ?? 'Cancel',
      },
      120_000,
    );
    if (res.confirmed) {
      options.primaryAction?.onAction?.();
    } else {
      options.dismissAction?.onAction?.();
    }
    return Boolean(res.confirmed);
  }

  async function sessionOpen(
    target: string,
    application?: string | { path?: string; name?: string },
  ): Promise<void> {
    const session = getSessionOrThrow();
    const appArg =
      typeof application === 'string' ? application : (application?.path ?? application?.name);
    await rpcClient.call(session.launch.sessionId, 'opener.open', {
      target,
      application: appArg,
    });
  }

  async function sessionShowInFinder(filePath: string): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'opener.showInFinder', { path: filePath });
  }

  async function sessionTrash(paths: string | string[]): Promise<void> {
    const session = getSessionOrThrow();
    const list = Array.isArray(paths) ? paths : [paths];
    await rpcClient.call(session.launch.sessionId, 'opener.trash', { paths: list });
  }

  async function sessionGetApplications(filePath?: string): Promise<ApplicationInfo[]> {
    const session = getSessionOrThrow();
    const res = await rpcClient.call<{ applications: ApplicationInfo[] }>(
      session.launch.sessionId,
      'applications.list',
      { path: filePath },
    );
    return res.applications ?? [];
  }

  async function sessionGetDefaultApplication(filePath: string): Promise<ApplicationInfo> {
    const session = getSessionOrThrow();
    return rpcClient.call<ApplicationInfo>(session.launch.sessionId, 'applications.default', {
      path: filePath,
    });
  }

  async function sessionGetFrontmostApplication(): Promise<ApplicationInfo> {
    const session = getSessionOrThrow();
    return rpcClient.call<ApplicationInfo>(session.launch.sessionId, 'applications.frontmost', {});
  }

  async function sessionGetSelectedText(): Promise<string> {
    const session = getSessionOrThrow();
    const res = await rpcClient.call<{ text: string }>(
      session.launch.sessionId,
      'selection.text',
      {},
    );
    return res.text ?? '';
  }

  async function sessionGetSelectedFinderItems(): Promise<Array<{ path: string }>> {
    const session = getSessionOrThrow();
    const res = await rpcClient.call<{ items: Array<{ path: string }> }>(
      session.launch.sessionId,
      'selection.finderItems',
      {},
    );
    return res.items ?? [];
  }

  async function sessionCloseMainWindow(options?: {
    clearRootSearch?: boolean;
    popToRootType?: PopToRootType;
  }): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'window.close', {
      clearRootSearch: options?.clearRootSearch,
      popToRootType: options?.popToRootType,
    });
  }

  async function sessionPopToRoot(options?: { clearSearchBar?: boolean }): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'window.popToRoot', {
      clearSearchBar: options?.clearSearchBar,
    });
  }

  async function sessionClearSearchBar(): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'window.clearSearchBar', {});
  }

  async function sessionLaunchCommand(options: {
    name: string;
    type?: LaunchType | string;
    arguments?: Record<string, unknown>;
    context?: Record<string, unknown>;
    extensionName?: string;
    ownerOrAuthorName?: string;
  }): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'command.launch', {
      extensionId: session.launch.extensionId,
      name: options.name,
      launchType: options.type ?? LaunchType.UserInitiated,
      arguments: options.arguments ?? {},
      context: options.context,
      extensionName: options.extensionName,
      ownerOrAuthorName: options.ownerOrAuthorName,
    });
  }

  async function sessionUpdateCommandMetadata(metadata: {
    subtitle?: string | null;
  }): Promise<void> {
    const session = getSessionOrThrow();
    await rpcClient.call(session.launch.sessionId, 'command.updateMetadata', {
      extensionId: session.launch.extensionId,
      commandName: session.launch.commandName,
      subtitle: metadata.subtitle ?? null,
    });
  }

  const SessionOAuth = {
    RedirectMethod: OAuth.RedirectMethod,
    PKCEClient: class extends OAuth.PKCEClient {
      constructor(options: ConstructorParameters<typeof OAuth.PKCEClient>[0]) {
        super(options, resolveSession);
      }
    },
  };

  const SessionAIWithAsk = Object.assign(
    {
      async ask(
        prompt: string,
        options?: { model?: string; creativity?: string | number; signal?: AbortSignal },
      ): Promise<string> {
        const session = getSessionOrThrow();
        const res = await rpcClient.call<{ text: string }>(session.launch.sessionId, 'ai.ask', {
          prompt,
          model: options?.model,
          creativity: options?.creativity,
        });
        return res.text ?? '';
      },
    },
    AI,
  );

  return {
    environment: sessionEnvironment,
    getPreferenceValues: sessionGetPreferenceValues,
    openExtensionPreferences: sessionOpenExtensionPreferences,
    openCommandPreferences: sessionOpenCommandPreferences,
    Cache: SessionCache,
    LocalStorage: SessionLocalStorage,
    Clipboard: SessionClipboard,
    Toast,
    showToast: sessionShowToast,
    showHUD: sessionShowHUD,
    confirmAlert: sessionConfirmAlert,
    open: sessionOpen,
    showInFinder: sessionShowInFinder,
    trash: sessionTrash,
    getApplications: sessionGetApplications,
    getDefaultApplication: sessionGetDefaultApplication,
    getFrontmostApplication: sessionGetFrontmostApplication,
    getSelectedText: sessionGetSelectedText,
    getSelectedFinderItems: sessionGetSelectedFinderItems,
    closeMainWindow: sessionCloseMainWindow,
    popToRoot: sessionPopToRoot,
    clearSearchBar: sessionClearSearchBar,
    launchCommand: sessionLaunchCommand,
    updateCommandMetadata: sessionUpdateCommandMetadata,
    OAuth: SessionOAuth,
    AIWithAsk: SessionAIWithAsk,
    captureException,
    BrowserExtension,
    WindowManagement,
  };
}

const defaultApi = createSessionRuntimeApi(getActiveSession);

export const environment = defaultApi.environment;
export const getPreferenceValues = defaultApi.getPreferenceValues;
export const openExtensionPreferences = defaultApi.openExtensionPreferences;
export const openCommandPreferences = defaultApi.openCommandPreferences;
export const LocalStorage = defaultApi.LocalStorage;
export const Clipboard = defaultApi.Clipboard;
export const showToast = defaultApi.showToast;
export const showHUD = defaultApi.showHUD;
export const confirmAlert = defaultApi.confirmAlert;
export const open = defaultApi.open;
export const showInFinder = defaultApi.showInFinder;
export const trash = defaultApi.trash;
export const getApplications = defaultApi.getApplications;
export const getDefaultApplication = defaultApi.getDefaultApplication;
export const getFrontmostApplication = defaultApi.getFrontmostApplication;
export const getSelectedText = defaultApi.getSelectedText;
export const getSelectedFinderItems = defaultApi.getSelectedFinderItems;
export const closeMainWindow = defaultApi.closeMainWindow;
export const popToRoot = defaultApi.popToRoot;
export const clearSearchBar = defaultApi.clearSearchBar;
export const launchCommand = defaultApi.launchCommand;
export const updateCommandMetadata = defaultApi.updateCommandMetadata;
export const AIWithAsk = defaultApi.AIWithAsk;
