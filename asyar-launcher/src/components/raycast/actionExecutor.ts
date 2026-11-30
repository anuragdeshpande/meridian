import { writeText } from 'tauri-plugin-clipboard-x-api';
import * as commands from '../../lib/ipc/commands';
import { resetLauncherState } from '../../lib/launcher/launcherReset';
import { feedbackService } from '../../services/feedback/feedbackService.svelte';
import { openerService } from '../../services/opener/openerService';
import { raycastExtensionService } from '../../services/raycast/raycastExtensionService.svelte';
import { getCallbackId, type FlattenedAction } from './types';

function toClipboardString(val: unknown): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val && typeof val === 'object') {
    if ('text' in val && typeof (val as { text?: unknown }).text === 'string') {
      return (val as { text: string }).text;
    }
    if ('file' in val && typeof (val as { file?: unknown }).file === 'string') {
      return (val as { file: string }).file;
    }
  }
  return '';
}

export async function executeRaycastAction(
  extensionId: string,
  action: FlattenedAction,
  formValues?: Record<string, unknown>,
): Promise<void> {
  const { type, props } = action;

  switch (type) {
    case 'Action.OpenInBrowser': {
      const url = typeof props.url === 'string' ? props.url : '';
      if (url) {
        await openerService.open(extensionId, url);
      }
      const cb = getCallbackId(props, 'onAction');
      if (cb) await raycastExtensionService.dispatchEvent(cb, []);
      return;
    }

    case 'Action.CopyToClipboard': {
      const text = toClipboardString(props.content);
      if (text) {
        await writeText(text);
        if (!props.concealed) {
          void feedbackService.report({
            source: 'extension',
            extensionId,
            kind: 'info',
            severity: 'info',
            retryable: false,
            context: { message: 'Copied to clipboard' },
          });
        }
      }
      const cb = getCallbackId(props, 'onCopy');
      if (cb) await raycastExtensionService.dispatchEvent(cb, [text]);
      return;
    }

    case 'Action.Paste': {
      const text = toClipboardString(props.content);
      if (text) {
        await writeText(text);
        await commands.hideWindow().then(resetLauncherState);
        await commands.simulatePaste();
      }
      const cb = getCallbackId(props, 'onPaste');
      if (cb) await raycastExtensionService.dispatchEvent(cb, [text]);
      return;
    }

    case 'Action.Open': {
      const target = typeof props.target === 'string' ? props.target : '';
      const app =
        typeof props.application === 'string'
          ? props.application
          : typeof (props.application as { path?: unknown } | undefined)?.path === 'string'
            ? (props.application as { path: string }).path
            : undefined;
      if (target) {
        if (/^https?:\/\//i.test(target)) {
          await openerService.open(extensionId, target);
        } else {
          await openerService.openPath(extensionId, target, app ? { with: app } : undefined);
        }
      }
      const cb = getCallbackId(props, 'onOpen');
      if (cb) await raycastExtensionService.dispatchEvent(cb, []);
      return;
    }

    case 'Action.ShowInFinder': {
      const path = typeof props.path === 'string' ? props.path : '';
      if (path) {
        await openerService.reveal(extensionId, path);
      }
      const cb = getCallbackId(props, 'onShow');
      if (cb) await raycastExtensionService.dispatchEvent(cb, []);
      return;
    }

    case 'Action.SubmitForm': {
      const cb = getCallbackId(props, 'onSubmit');
      if (cb) {
        await raycastExtensionService.dispatchEvent(cb, [formValues ?? {}]);
      }
      return;
    }

    default: {
      const cb = getCallbackId(props, 'onAction');
      if (cb) {
        await raycastExtensionService.dispatchEvent(cb, []);
      }
    }
  }
}
