import { getExtensionFrameOrigin } from '../../lib/ipc/extensionOrigin';
import type { IpcPendingMessage } from '../../lib/ipc/iframeLifecycleCommands';
import { toWireMessage } from './extensionWireMessage';
import { formatOutboundWireType } from './protocolCompat';
import { workerHost } from './workerHost.svelte';
import { pickExtensionIframe } from './extensionIframeSelector';
import { logService } from '../log/logService';

export { toWireMessage } from './extensionWireMessage';

/** Delivers to a mounted worker first, then its compatibility iframe. */
export function postToExtension(
  extensionId: string,
  role: 'worker' | 'view',
  message: unknown,
  options: { fallback?: boolean; logTag?: string } = {},
): boolean {
  const outbound =
    message &&
    typeof message === 'object' &&
    typeof (message as { type?: unknown }).type === 'string'
      ? {
          ...(message as Record<string, unknown>),
          type: formatOutboundWireType((message as { type: string }).type, extensionId, role),
        }
      : message;
  if (role === 'worker' && workerHost.hasWorker(extensionId)) {
    workerHost.post(extensionId, outbound);
    return true;
  }
  const iframe = pickExtensionIframe(
    extensionId,
    role,
    options.fallback === undefined ? {} : { fallback: options.fallback },
  );
  if (iframe?.contentWindow) {
    iframe.contentWindow.postMessage(outbound, getExtensionFrameOrigin(extensionId));
    return true;
  }
  logService.warn(
    `[${options.logTag ?? 'extensionDelivery'}] no target for ${extensionId} role=${role}; message dropped`,
  );
  return false;
}

export function post(iframe: HTMLIFrameElement, message: IpcPendingMessage): void {
  const extensionId = iframe.getAttribute('data-extension-id');
  const rawRole = iframe.getAttribute('data-role');
  const role: 'view' | 'worker' = rawRole === 'worker' ? 'worker' : 'view';
  const wire = toWireMessage(message, extensionId ?? undefined, role);
  if (!wire) return;
  if (!extensionId || !iframe.contentWindow) return;
  iframe.contentWindow.postMessage(wire, getExtensionFrameOrigin(extensionId));
}
