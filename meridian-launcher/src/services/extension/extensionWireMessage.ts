import type { IpcPendingMessage } from '../../lib/ipc/iframeLifecycleCommands';
import { formatOutboundWireType } from './protocolCompat';

const WIRE: Record<IpcPendingMessage['kind'], string | null> = {
  command: 'meridian:command:execute',
  action: 'meridian:action:execute',
  viewSubmit: 'meridian:view:submit',
  viewSearch: 'meridian:view:search',
  predictiveWarm: null,
};

export function toWireMessage(
  message: IpcPendingMessage,
  extensionId?: string,
  role: 'view' | 'worker' = 'view',
): { type: string; payload: Record<string, unknown> } | null {
  const rawType = WIRE[message.kind];
  if (!rawType) return null;
  const type = extensionId ? formatOutboundWireType(rawType, extensionId, role) : rawType;
  return { type, payload: message.payload };
}
