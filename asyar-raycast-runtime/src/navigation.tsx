import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { getActiveSession } from './context';

export interface NavigationApi {
  push: (component: React.ReactNode, onPop?: () => void) => void;
  pop: () => void;
}

interface StackEntry {
  id: number;
  node: React.ReactNode;
  onPop?: () => void;
}

const NavigationContext = createContext<NavigationApi | null>(null);

export function useNavigation(): NavigationApi {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    return {
      push: () => {},
      pop: () => {},
    };
  }
  return ctx;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class RaycastErrorBoundary extends React.Component<
  { children: React.ReactNode; onError?: (err: Error) => void },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; onError?: (err: Error) => void }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  componentDidCatch(error: unknown): void {
    const err = error instanceof Error ? error : new Error(String(error));
    this.props.onError?.(err);
  }

  render() {
    if (this.state.error) {
      return React.createElement('rc-error', {
        message: this.state.error.message,
        stack: this.state.error.stack,
      });
    }
    return this.props.children;
  }
}

export function NavigationHost({
  children,
  onStackDepthChange,
  onRegisterPop,
}: {
  children: React.ReactNode;
  onStackDepthChange?: (depth: number) => void;
  onRegisterPop?: (pop: () => void) => (() => void) | void;
}) {
  const [stack, setStack] = useState<StackEntry[]>([]);
  const nextIdRef = React.useRef(1);

  const push = useCallback((node: React.ReactNode, onPop?: () => void) => {
    const id = nextIdRef.current++;
    setStack((prev) => [...prev, { id, node, onPop }]);
  }, []);

  const pop = useCallback(() => {
    setStack((prev) => {
      if (prev.length === 0) return prev;
      const popped = prev[prev.length - 1];
      if (popped?.onPop) {
        queueMicrotask(() => {
          try {
            popped.onPop?.();
          } catch (err) {
            console.error('Error in navigation onPop callback:', err);
          }
        });
      }
      return prev.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    onStackDepthChange?.(stack.length + 1);
  }, [stack.length, onStackDepthChange]);

  useEffect(() => {
    if (onRegisterPop) {
      return onRegisterPop(pop);
    }
    const session = getActiveSession();
    if (session) {
      session.popStack = pop;
      return () => {
        if (session.popStack === pop) {
          session.popStack = undefined;
        }
      };
    }
    return undefined;
  }, [pop, onRegisterPop]);

  const activeNode = stack.length > 0 ? stack[stack.length - 1].node : children;

  return React.createElement(
    NavigationContext.Provider,
    { value: { push, pop } },
    React.createElement(
      'rc-navigation',
      { stackDepth: stack.length + 1 },
      React.createElement(RaycastErrorBoundary, { key: stack.length, children: activeNode }),
    ),
  );
}
