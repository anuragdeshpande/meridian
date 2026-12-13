import { useState, useEffect, useRef, useCallback } from 'react';
import { execFile, exec } from 'node:child_process';
import { promisify } from 'node:util';
import { Cache, showToast, Toast, environment } from './runtimeApi';
import { getActiveSession } from '../context';
import { Color, Icon } from './enums';

const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);

export const FormValidation = {
  Required: 'required',
} as const;

export async function showFailureToast(
  error: unknown,
  options?: { title?: string; message?: string; primaryAction?: unknown },
): Promise<Toast> {
  const errMsg = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  return showToast({
    style: Toast.Style.Failure,
    title: options?.title ?? 'Something went wrong',
    message: options?.message ?? errMsg,
  });
}

export function withCache<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result>,
  options?: {
    maxAge?: number;
    validate?: (data: Result) => boolean;
  },
) {
  const cache = new Cache({ namespace: `withCache_${fn.name || 'fn'}` });
  const maxAge = options?.maxAge ?? Infinity;
  return async (...args: Args): Promise<Result> => {
    const key = JSON.stringify(args);
    const cachedRaw = cache.get(key);
    if (cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw) as { ts: number; data: Result };
        if (
          Date.now() - parsed.ts <= maxAge &&
          (!options?.validate || options.validate(parsed.data))
        ) {
          return parsed.data;
        }
      } catch {
        // Ignore corrupt cache entry
      }
    }
    const data = await fn(...args);
    try {
      cache.set(key, JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // Ignore unserializable data
    }
    return data;
  };
}

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  isLoading: boolean;
  revalidate: () => Promise<T | undefined>;
  mutate: <U = T>(
    asyncUpdate?: Promise<U>,
    options?: {
      optimisticUpdate?: (data: T | undefined) => T;
      rollbackOnError?: boolean | ((data: T | undefined) => T);
      shouldRevalidateAfter?: boolean;
    },
  ) => Promise<U | undefined>;
}

export function usePromise<T, Args extends unknown[]>(
  fn: (...args: Args) => Promise<T>,
  args: Args = [] as unknown as Args,
  options?: {
    execute?: boolean;
    initialData?: T;
    onData?: (data: T) => void;
    onError?: (error: Error) => void;
    failureToastOptions?: { title?: string };
  },
): AsyncState<T> {
  const [data, setData] = useState<T | undefined>(options?.initialData);
  const [error, setError] = useState<Error | undefined>(undefined);
  const [isLoading, setIsLoading] = useState<boolean>(options?.execute !== false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const optRef = useRef(options);
  optRef.current = options;
  const argsKey = JSON.stringify(args);

  const run = useCallback(async () => {
    if (optRef.current?.execute === false) {
      setIsLoading(false);
      return undefined;
    }
    setIsLoading(true);
    setError(undefined);
    try {
      const result = await fnRef.current(...args);
      setData(result);
      optRef.current?.onData?.(result);
      return result;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      setError(e);
      if (optRef.current?.onError) {
        optRef.current.onError(e);
      } else {
        void showFailureToast(e, optRef.current?.failureToastOptions);
      }
      return undefined;
    } finally {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [argsKey, options?.execute]);

  useEffect(() => {
    void run();
  }, [run]);

  const mutate = useCallback(
    async <U = T>(
      asyncUpdate?: Promise<U>,
      mutateOpts?: {
        optimisticUpdate?: (data: T | undefined) => T;
        rollbackOnError?: boolean | ((data: T | undefined) => T);
        shouldRevalidateAfter?: boolean;
      },
    ): Promise<U | undefined> => {
      const snapshot = data;
      if (mutateOpts?.optimisticUpdate) {
        setData(mutateOpts.optimisticUpdate(snapshot));
      }
      try {
        const res = asyncUpdate ? await asyncUpdate : undefined;
        if (mutateOpts?.shouldRevalidateAfter !== false) {
          await run();
        }
        return res;
      } catch (err) {
        if (mutateOpts?.rollbackOnError !== false) {
          setData(
            typeof mutateOpts?.rollbackOnError === 'function'
              ? mutateOpts.rollbackOnError(snapshot)
              : snapshot,
          );
        }
        throw err;
      }
    },
    [data, run],
  );

  return { data, error, isLoading, revalidate: run, mutate };
}

const sharedHookCache = new Cache({ namespace: '__raycast_utils_hooks__' });

export function useCachedPromise<T, Args extends unknown[]>(
  fn: (...args: Args) => Promise<T>,
  args: Args = [] as unknown as Args,
  options?: {
    execute?: boolean;
    initialData?: T;
    keepPreviousData?: boolean;
    onData?: (data: T) => void;
    onError?: (error: Error) => void;
    failureToastOptions?: { title?: string };
  },
): AsyncState<T> {
  const key = `${fn.name || 'fn'}:${JSON.stringify(args)}`;
  let initial = options?.initialData;
  const cached = sharedHookCache.get(key);
  if (cached !== undefined) {
    try {
      initial = JSON.parse(cached) as T;
    } catch {
      // Ignore
    }
  }
  return usePromise(fn, args, {
    ...options,
    initialData: initial,
    onData: (d) => {
      try {
        sharedHookCache.set(key, JSON.stringify(d));
      } catch {
        // Ignore
      }
      options?.onData?.(d);
    },
  });
}

export function useCachedState<T>(
  key: string,
  initialState?: T,
): [T, (val: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState<T>(() => {
    const raw = sharedHookCache.get(`state:${key}`);
    if (raw !== undefined) {
      try {
        return JSON.parse(raw) as T;
      } catch {
        // Ignore
      }
    }
    return initialState as T;
  });

  const update = useCallback(
    (val: T | ((prev: T) => T)) => {
      setState((prev) => {
        const next = typeof val === 'function' ? (val as (p: T) => T)(prev) : val;
        try {
          sharedHookCache.set(`state:${key}`, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    [key],
  );

  return [state, update];
}

export function useForm<T extends Record<string, unknown>>(options: {
  onSubmit: (values: T) => void | boolean | Promise<void | boolean>;
  initialValues?: Partial<T>;
  validation?: Partial<Record<keyof T, string | ((value: unknown) => string | undefined)>>;
}) {
  const [values, setValues] = useState<Record<string, unknown>>({
    ...(options.initialValues ?? {}),
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const validateField = (key: string, val: unknown): string | undefined => {
    const rule = options.validation?.[key as keyof T];
    if (!rule) return undefined;
    if (rule === FormValidation.Required) {
      if (
        val === undefined ||
        val === null ||
        val === '' ||
        (Array.isArray(val) && val.length === 0)
      ) {
        return 'The item is required';
      }
      return undefined;
    }
    if (typeof rule === 'function') return rule(val);
    return undefined;
  };

  const handleSubmit = (submittedValues?: Record<string, unknown>) => {
    const merged = { ...values, ...(submittedValues ?? {}) };
    const nextErrors: Record<string, string | undefined> = {};
    let hasErr = false;
    if (options.validation) {
      for (const key of Object.keys(options.validation)) {
        const err = validateField(key, merged[key]);
        if (err) {
          nextErrors[key] = err;
          hasErr = true;
        }
      }
    }
    setErrors(nextErrors);
    if (!hasErr) {
      void options.onSubmit(merged as T);
    }
  };

  const itemProps = new Proxy(
    {},
    {
      get(_target, prop: string) {
        return {
          id: prop,
          value: values[prop],
          error: errors[prop],
          onChange: (v: unknown) => {
            setValues((prev) => ({ ...prev, [prop]: v }));
            setErrors((prev) => ({ ...prev, [prop]: undefined }));
          },
          onBlur: () => {
            setErrors((prev) => ({ ...prev, [prop]: validateField(prop, values[prop]) }));
          },
        };
      },
    },
  );

  return {
    handleSubmit,
    itemProps,
    values: values as T,
    setValue: (key: keyof T, val: unknown) => setValues((p) => ({ ...p, [String(key)]: val })),
    setValidationError: (key: keyof T, err?: string) =>
      setErrors((p) => ({ ...p, [String(key)]: err })),
    reset: (next?: Partial<T>) => {
      setValues({ ...(next ?? options.initialValues ?? {}) });
      setErrors({});
    },
  };
}

export async function runAppleScript(
  script: string,
  args?: string[],
  options?: { humanReadableOutput?: boolean; timeout?: number },
): Promise<string> {
  const argv = ['-e', script, ...(args ?? [])];
  if (options?.humanReadableOutput === false) {
    argv.unshift('-ss');
  }
  const { stdout } = await execFileAsync('osascript', argv, {
    timeout: options?.timeout ?? 10_000,
  });
  return stdout.trim();
}

export function useExec(
  command: string,
  args: string[] = [],
  options?: { shell?: boolean | string; execute?: boolean; env?: Record<string, string> },
) {
  return usePromise(
    async (_cmd: string, ..._rest: string[]) => {
      if (options?.shell) {
        const cmd = [command, ...args].join(' ');
        const { stdout, stderr } = await execAsync(cmd, {
          shell: typeof options.shell === 'string' ? options.shell : undefined,
          env: { ...process.env, ...(options.env ?? {}) },
        });
        return { stdout, stderr, exitCode: 0 };
      }
      const { stdout, stderr } = await execFileAsync(command, args, {
        env: { ...process.env, ...(options?.env ?? {}) },
      });
      return { stdout, stderr, exitCode: 0 };
    },
    [command, ...args],
    { execute: options?.execute },
  );
}

export function useFetch<T = unknown>(
  url: string,
  options?: RequestInit & {
    execute?: boolean;
    parseResponse?: (res: Response) => Promise<T>;
    initialData?: T;
  },
) {
  return usePromise(
    async (_u: string, _m?: string) => {
      const res = await fetch(url, options);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      if (options?.parseResponse) {
        return options.parseResponse(res);
      }
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('application/json')) {
        return (await res.json()) as T;
      }
      return (await res.text()) as unknown as T;
    },
    [url, options?.method],
    { execute: options?.execute, initialData: options?.initialData },
  );
}

export function getAvatarIcon(
  name: string,
  options?: { background?: string },
): {
  source: string;
  tintColor?: string;
} {
  const initials = (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  const bg = options?.background ?? '#4B5563';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif" font-size="24" font-weight="600">${initials}</text></svg>`;
  return {
    source: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`,
  };
}

export function getProgressIcon(progress: number, color: string = Color.Blue): string {
  if (progress >= 1) return Icon.CircleProgress100;
  if (progress >= 0.75) return Icon.CircleProgress75;
  if (progress >= 0.5) return Icon.CircleProgress50;
  if (progress >= 0.25) return Icon.CircleProgress25;
  void color;
  return Icon.CircleProgress;
}

export async function executeSQL<T = unknown>(databasePath: string, query: string): Promise<T[]> {
  const { stdout } = await execFileAsync('sqlite3', ['-json', databasePath, query]);
  if (!stdout.trim()) return [];
  return JSON.parse(stdout) as T[];
}

export function useSQL<T = unknown>(
  databasePath: string,
  query: string,
  options?: { execute?: boolean },
) {
  return usePromise((db: string, q: string) => executeSQL<T>(db, q), [databasePath, query], {
    execute: options?.execute,
  });
}

export function withAccessToken<T extends (...args: never[]) => unknown>(provider: {
  authorize?: () => Promise<string>;
}) {
  return (fn: T): T => {
    return (async (...args: Parameters<T>) => {
      if (provider.authorize) {
        await provider.authorize();
      }
      return fn(...args);
    }) as T;
  };
}

export const OAuthService = {
  github: (opts: unknown) => opts,
  google: (opts: unknown) => opts,
  slack: (opts: unknown) => opts,
  linear: (opts: unknown) => opts,
  jira: (opts: unknown) => opts,
  asana: (opts: unknown) => opts,
  zoom: (opts: unknown) => opts,
};

export function createDeeplink(options: {
  command: string;
  arguments?: Record<string, unknown>;
  context?: Record<string, unknown>;
}): string {
  const params = new URLSearchParams();
  if (options.arguments) params.set('arguments', JSON.stringify(options.arguments));
  if (options.context) params.set('context', JSON.stringify(options.context));
  const qs = params.toString();
  const scheme = getActiveSession()?.launch.raycastDeeplinkEnabled ? 'raycast' : 'meridian';
  return `${scheme}://extensions/${environment.ownerOrAuthorName}/${environment.extensionName}/${options.command}${qs ? `?${qs}` : ''}`;
}
