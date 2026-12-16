import { ActionContext, type Extension, type ExtensionContext } from 'meridian-sdk/contracts';
import { actionService, type ApplicationAction } from '../../services/action/actionService.svelte';
import { scriptOutputState } from '../../services/scripts/scriptOutputState.svelte';
import { t } from '../../services/i18n';
import { widgetService } from './widgetService.svelte';
import WidgetManagerView from './WidgetManagerView.svelte';
import ScriptOutputView from './ScriptOutputView.svelte';

export { ScriptOutputView, WidgetManagerView, widgetService };

const SCRIPT_OUTPUT_ACTION_IDS = [
  'scripts:output-rerun',
  'scripts:output-terminal',
  'scripts:output-copy',
] as const;

class WidgetsExtension implements Extension {
  enabled = false;

  async initialize(_context: ExtensionContext): Promise<void> {}

  async activate(): Promise<void> {
    this.enabled = true;
    await widgetService.init();
  }

  async deactivate(): Promise<void> {
    this.enabled = false;
    widgetService.destroy();
  }

  async executeCommand(commandId: string): Promise<unknown> {
    if (commandId === 'manage') {
      return { type: 'view', viewPath: 'widgets/WidgetManagerView' };
    }
    return { type: 'no-view' };
  }

  async viewActivated(viewPath: string): Promise<void> {
    if (viewPath === 'widgets/ScriptOutputView') {
      this.registerOutputActions();
    }
  }

  async viewDeactivated(viewPath: string): Promise<void> {
    if (viewPath === 'widgets/ScriptOutputView') {
      this.unregisterOutputActions();
    }
  }

  private registerOutputActions(): void {
    const actions: ApplicationAction[] = [
      {
        id: 'scripts:output-rerun',
        label: 'Re-run Command',
        description: 'Run the command or script again',
        icon: 'icon:refresh',
        shortcut: 'Mod+R',
        extensionId: 'widgets',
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
        extensionId: 'widgets',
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
        extensionId: 'widgets',
        category: t('categories.scripts'),
        context: ActionContext.EXTENSION_VIEW,
        visible: () => scriptOutputState.hasOutput,
        execute: async () => scriptOutputState.copyOutput(),
      },
    ];
    for (const action of actions) actionService.registerAction(action);
  }

  private unregisterOutputActions(): void {
    for (const id of SCRIPT_OUTPUT_ACTION_IDS) actionService.unregisterAction(id);
  }
}

export default new WidgetsExtension();
