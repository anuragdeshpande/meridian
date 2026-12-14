export type CommandMode = 'view' | 'no-view' | 'menu-bar' | 'widget';

export interface SerializedCallbackRef {
  __cb: string;
}

export interface VNode {
  id: number;
  type: string;
  props: Record<string, unknown>;
  children: VNode[];
}

export interface LaunchPayload {
  sessionId: string;
  extensionId: string;
  extensionName: string;
  ownerOrAuthorName: string;
  commandName: string;
  commandMode: CommandMode;
  entryPath: string;
  assetsPath: string;
  supportPath: string;
  isDevelopment: boolean;
  appearance: 'light' | 'dark';
  textSize: 'medium' | 'large';
  launchType: 'userInitiated' | 'background';
  arguments?: Record<string, unknown>;
  fallbackText?: string;
  launchContext?: Record<string, unknown>;
  preferences?: Record<string, unknown>;
  preferenceKeyMap?: Record<string, string>;
  argumentKeyMap?: Record<string, string>;
  displayTitle?: string;
  raycastDeeplinkEnabled?: boolean;
}

export type HostToWorkerMessage =
  | { type: 'launch'; payload: LaunchPayload }
  | { type: 'event'; sessionId: string; callbackId: string; args: unknown[] }
  | { type: 'pop'; sessionId: string }
  | { type: 'stop'; sessionId: string }
  | { type: 'rpcResponse'; id: string; result?: unknown; error?: string }
  | { type: 'shutdown' };

export type WorkerToHostMessage =
  | { type: 'ready' }
  | {
      type: 'render';
      sessionId: string;
      stackDepth: number;
      tree: VNode[];
      navigationTitle?: string;
    }
  | { type: 'menuBarUpdate'; sessionId: string; tree: VNode[] }
  | { type: 'widgetUpdate'; sessionId: string; tree: VNode[]; isLoading: boolean }
  | { type: 'commandDone'; sessionId: string; error?: string }
  | { type: 'rpcCall'; id: string; sessionId: string; method: string; params: unknown };
