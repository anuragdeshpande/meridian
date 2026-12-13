import type { WorkerToHostMessage } from './protocol';

export type TransportWriter = (line: string) => void;

let transportWriter: TransportWriter | null = null;

/**
 * Installs the stdout line writer used exclusively for NDJSON IPC frames,
 * and redirects console.* methods to stderr so extension logs never corrupt
 * the NDJSON protocol stream.
 */
export function initIpcTransport(customWriter?: TransportWriter): void {
  if (customWriter) {
    transportWriter = customWriter;
    return;
  }

  const rawWrite = process.stdout.write.bind(process.stdout);
  transportWriter = (line: string) => {
    rawWrite(line);
  };

  const writeStderr = (level: string, args: unknown[]) => {
    const formatted = args
      .map((a) => (typeof a === 'string' ? a : JSON.stringify(a, null, 0)))
      .join(' ');
    process.stderr.write(`[raycast-host:${level}] ${formatted}\n`);
  };

  console.log = (...args: unknown[]) => writeStderr('log', args);
  console.info = (...args: unknown[]) => writeStderr('info', args);
  console.warn = (...args: unknown[]) => writeStderr('warn', args);
  console.error = (...args: unknown[]) => writeStderr('error', args);
  console.debug = (...args: unknown[]) => writeStderr('debug', args);
}

export function sendToHost(msg: WorkerToHostMessage): void {
  if (!transportWriter) {
    initIpcTransport();
  }
  transportWriter!(JSON.stringify(msg) + '\n');
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class RpcClient {
  private nextId = 1;
  private pending = new Map<string, PendingRpc>();

  call<T = unknown>(
    sessionId: string,
    method: string,
    params: unknown = {},
    timeoutMs = 30_000,
  ): Promise<T> {
    const id = `rpc_${this.nextId++}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Raycast host RPC '${method}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });

      sendToHost({
        type: 'rpcCall',
        id,
        sessionId,
        method,
        params,
      });
    });
  }

  handleResponse(id: string, result?: unknown, error?: string): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (error !== undefined) {
      entry.reject(new Error(error));
    } else {
      entry.resolve(result);
    }
  }

  rejectAll(reason: string): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      this.pending.delete(id);
    }
  }
}

export const rpcClient = new RpcClient();
