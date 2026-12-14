import { t } from '../../services/i18n';
import { ActionContext, type Extension, type ExtensionContext } from 'meridian-sdk/contracts';
import { scriptsManager } from './scriptsManager.svelte';
import { dispatchScriptCommand } from './dispatch';
import { runSelectedScript } from './runSelected';
import ScriptLibraryView from './ScriptLibraryView.svelte';
import { registerBuiltinDynamicDispatcher } from '../../services/extension/builtinDynamicDispatchers';
import { actionService, type ApplicationAction } from '../../services/action/actionService.svelte';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { writeText } from 'tauri-plugin-clipboard-x-api';
import ScriptOutputView from './ScriptOutputView.svelte';
import { scriptOutputState } from './scriptOutputState.svelte';
import {
  executeInlineShellRow,
  getInlineShellRowActions,
  getInlineShellSearchRows,
  SCRIPT_OUTPUT_VIEW,
} from './inlineShellProvider';
import { registerBuiltinSearchProvider } from '../../services/search/builtinSearchProviders';
import { scriptsRunScriptInTerminal, hideWindow } from '../../lib/ipc/commands';
import { settingsService } from '../../services/settings/settingsService.svelte';

export { ScriptLibraryView, ScriptOutputView };

registerBuiltinDynamicDispatcher('scripts', dispatchScriptCommand);

const LIBRARY_VIEW = 'scripts/ScriptLibraryView';
const LIBRARY_ACTION_IDS = [
  'scripts:run',
  'scripts:run-in-terminal',
  'scripts:reveal',
  'scripts:copy-path',
  'scripts:rescan',
  'scripts:add-directory',
  'scripts:make-executable',
] as const;

const OUTPUT_ACTION_IDS = [
  'scripts:output-rerun',
  'scripts:output-terminal',
  'scripts:output-copy',
] as const;

class ScriptsExtension implements Extension {
  enabled = false;

  async initialize(_context: ExtensionContext): Promise<void> {}

  async activate(): Promise<void> {
    this.enabled = true;
    await scriptsManager.start();
  }

  async deactivate(): Promise<void> {
    this.enabled = false;
    this.unregisterLibraryActions();
    this.unregisterOutputActions();
    await scriptsManager.stop();
  }

  async viewActivated(viewId: string): Promise<void> {
    if (viewId === LIBRARY_VIEW) this.registerLibraryActions();
    if (viewId === SCRIPT_OUTPUT_VIEW) this.registerOutputActions();
  }

  async viewDeactivated(viewId: string): Promise<void> {
    if (viewId === LIBRARY_VIEW) this.unregisterLibraryActions();
    if (viewId === SCRIPT_OUTPUT_VIEW) this.unregisterOutputActions();
  }

  async onViewSubmit(_query: string): Promise<void> {
    if (scriptsManager.selectedScript) {
      await runSelectedScript();
    }
  }

  async executeCommand(commandId: string, args?: Record<string, unknown>): Promise<unknown> {
    if (commandId === 'script-library') {
      return { type: 'view', viewPath: LIBRARY_VIEW };
    }
    const result = await dispatchScriptCommand(commandId, args);
    if (result?.type === 'view') {
      return result;
    }
    return { type: 'no-view' };
  }

  private registerLibraryActions(): void {
    const actions: ApplicationAction[] = [
      {
        id: 'scripts:run',
        label: t('features.scripts.act.run'),
        description: t('features.scripts.act.run_desc'),
        icon: 'icon:activity',
        shortcut: 'Enter',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptsManager.selectedScript !== undefined,
        execute: async () => runSelectedScript(),
      },
      {
        id: 'scripts:run-in-terminal',
        label: t('features.scripts.act.run_terminal'),
        description: t('features.scripts.act.run_terminal_desc'),
        icon: 'icon:terminal',
        shortcut: 'Mod+Enter',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptsManager.selectedScript !== undefined,
        execute: async () => {
          const script = scriptsManager.selectedScript;
          if (!script) return;
          const pref = settingsService.currentSettings.scripts?.preferredTerminal;
          const terminalId = pref && pref !== 'auto' ? pref : undefined;
          await scriptsRunScriptInTerminal(
            terminalId,
            script.absolutePath,
            [],
            script.header.currentDirectoryPath?.trim() || undefined,
          );
          await hideWindow();
        },
      },
      {
        id: 'scripts:reveal',
        label: t('features.scripts.act.reveal'),
        description: t('features.scripts.act.reveal_desc'),
        icon: 'icon:folder',
        shortcut: 'Mod+R',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptsManager.selectedPath !== undefined,
        execute: async () => {
          const path = scriptsManager.selectedPath;
          if (path) await revealItemInDir(path);
        },
      },
      {
        id: 'scripts:copy-path',
        label: t('features.scripts.act.copy_path'),
        description: t('features.scripts.act.copy_path_desc'),
        icon: 'icon:clipboard',
        shortcut: 'Mod+Shift+C',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptsManager.selectedPath !== undefined,
        execute: async () => {
          const path = scriptsManager.selectedPath;
          if (path) await writeText(path);
        },
      },
      {
        id: 'scripts:rescan',
        label: t('features.scripts.act.rescan'),
        description: t('features.scripts.act.rescan_desc'),
        icon: 'icon:refresh',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        execute: async () => scriptsManager.rescan(),
      },
      {
        id: 'scripts:add-directory',
        label: t('features.scripts.act.add_dir'),
        description: t('features.scripts.act.add_dir_desc'),
        icon: 'icon:plus',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        execute: async () => scriptsManager.addDirectory(),
      },
      {
        id: 'scripts:make-executable',
        label: t('features.scripts.act.make_exec'),
        description: t('features.scripts.act.make_exec_desc'),
        icon: 'icon:power',
        shortcut: 'Enter',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptsManager.selectedIssue?.fix === 'makeExecutable',
        execute: async () => scriptsManager.makeSelectedExecutable(),
      },
    ];

    for (const action of actions) actionService.registerAction(action);
  }

  private unregisterLibraryActions(): void {
    for (const id of LIBRARY_ACTION_IDS) actionService.unregisterAction(id);
  }

  private registerOutputActions(): void {
    const actions: ApplicationAction[] = [
      {
        id: 'scripts:output-rerun',
        label: 'Re-run Command',
        description: 'Run the command or script again',
        icon: 'icon:refresh',
        shortcut: 'Mod+R',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        execute: async () => scriptOutputState.rerun(),
      },
      {
        id: 'scripts:output-terminal',
        label: 'Open in Terminal',
        description: 'Open in your preferred terminal app',
        icon: 'icon:terminal',
        shortcut: 'Mod+Shift+T',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        execute: async () => scriptOutputState.openInTerminal(),
      },
      {
        id: 'scripts:output-copy',
        label: 'Copy Output',
        description: 'Copy command output to clipboard',
        icon: 'icon:clipboard',
        shortcut: 'Mod+Shift+C',
        extensionId: 'scripts',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptOutputState.hasOutput,
        execute: async () => scriptOutputState.copyOutput(),
      },
    ];
    for (const action of actions) actionService.registerAction(action);
  }

  private unregisterOutputActions(): void {
    for (const id of OUTPUT_ACTION_IDS) actionService.unregisterAction(id);
  }
}

const extension = new ScriptsExtension();
registerBuiltinSearchProvider({
  extensionId: 'scripts',
  search: async (query) => (extension.enabled ? getInlineShellSearchRows(query) : []),
  execute: (rowId, payload) => executeInlineShellRow(rowId, payload),
  rowActions: (rowId, payload) => getInlineShellRowActions(rowId, payload),
});
export default extension;
