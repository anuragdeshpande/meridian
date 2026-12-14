import type {
  BuiltinRowAction,
  BuiltinSearchRow,
} from '../../services/search/builtinSearchProviders';
import { scriptsRunInTerminal, hideWindow } from '../../lib/ipc/commands';
import { settingsService } from '../../services/settings/settingsService.svelte';
import { viewManager } from '../../services/extension/viewManager.svelte';
import { feedbackService } from '../../services/feedback/feedbackService.svelte';
import { writeText } from 'tauri-plugin-clipboard-x-api';
import { scriptOutputState } from './scriptOutputState.svelte';

export const SCRIPT_OUTPUT_VIEW = 'scripts/ScriptOutputView';
const INLINE_SHELL_ROW_ID = 'scripts_inline_shell_run';

export function parseInlineShellQuery(query: string, prefix = '>'): string | null {
  const trimmedStart = query.trimStart();
  if (!trimmedStart.startsWith(prefix)) return null;
  const cmd = trimmedStart.slice(prefix.length).trim();
  return cmd.length > 0 ? cmd : null;
}

function commandFromPayload(payload: unknown): string | null {
  const cmd = (payload as { command?: unknown } | undefined)?.command;
  return typeof cmd === 'string' && cmd.trim().length > 0 ? cmd.trim() : null;
}

export function getInlineShellSearchRows(query: string): BuiltinSearchRow[] {
  const scriptsCfg = settingsService.currentSettings.scripts;
  if (scriptsCfg?.enableInlineShellRunner === false) return [];
  const prefix = scriptsCfg?.inlineShellPrefix?.trim() || '>';
  const command = parseInlineShellQuery(query, prefix);
  if (!command) return [];

  const term = scriptsCfg?.preferredTerminal;
  const termHint =
    term && term !== 'auto'
      ? `Inline shell output • ⌘K to open in ${term}`
      : 'Inline shell output • ⌘K to open in Terminal';

  return [
    {
      id: INLINE_SHELL_ROW_ID,
      title: `Run "${command}"`,
      subtitle: termHint,
      score: 1.0,
      icon: 'icon:terminal',
      priority: 'top',
      primaryActionLabel: 'Run Inline',
      actionPayload: { command },
    },
  ];
}

export async function executeInlineShellRow(_rowId: string, payload?: unknown): Promise<void> {
  const command = commandFromPayload(payload);
  if (!command) return;
  viewManager.navigateToView(SCRIPT_OUTPUT_VIEW);
  await scriptOutputState.runAdHoc(command);
}

export function getInlineShellRowActions(_rowId: string, payload?: unknown): BuiltinRowAction[] {
  const command = commandFromPayload(payload);
  if (!command) return [];
  const term = settingsService.currentSettings.scripts?.preferredTerminal;
  const terminalId = term && term !== 'auto' ? term : undefined;

  return [
    {
      id: 'scripts:run-inline-shell',
      label: 'Run Inline',
      description: 'Execute command inside Meridian and view output',
      icon: 'icon:terminal',
      shortcut: 'Enter',
      execute: async () => {
        viewManager.navigateToView(SCRIPT_OUTPUT_VIEW);
        await scriptOutputState.runAdHoc(command);
      },
    },
    {
      id: 'scripts:run-in-terminal',
      label: terminalId ? `Run in ${terminalId}` : 'Run in Terminal',
      description: 'Open your preferred terminal and run this command',
      icon: 'icon:terminal',
      shortcut: 'Mod+Enter',
      execute: async () => {
        try {
          await scriptsRunInTerminal(terminalId, command);
          await hideWindow();
        } catch (err) {
          await feedbackService.report({
            source: 'frontend',
            kind: 'action_failed',
            severity: 'error',
            retryable: false,
            context: { message: `Could not open terminal for "${command}"` },
            developerDetail: String(err),
          });
        }
      },
    },
    {
      id: 'scripts:copy-inline-command',
      label: 'Copy Command',
      description: 'Copy the shell command to clipboard',
      icon: 'icon:clipboard',
      shortcut: 'Mod+Shift+C',
      execute: async () => {
        await writeText(command);
        await feedbackService.showHUD('Copied command');
      },
    },
  ];
}
