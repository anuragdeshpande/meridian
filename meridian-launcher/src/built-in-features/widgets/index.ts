import type { Extension, ExtensionContext } from 'meridian-sdk/contracts';
import { widgetService } from './widgetService.svelte';
import WidgetManagerView from './WidgetManagerView.svelte';

export { WidgetManagerView, widgetService };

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
}

export default new WidgetsExtension();
