import type { Extension, ExtensionContext } from 'meridian-sdk/contracts';
import { registerBuiltinDynamicDispatcher } from '../../services/extension/builtinDynamicDispatchers';
// @ts-ignore
import DefaultView from './DefaultView.svelte';
import { ARCHIPELAGO_BRIDGE_EXTENSION_ID, archipelagoBridgeManager } from './manager.svelte';

registerBuiltinDynamicDispatcher(ARCHIPELAGO_BRIDGE_EXTENSION_ID, (dynamicId) =>
  archipelagoBridgeManager.executeDynamicCommand(dynamicId),
);

class ArchipelagoBridgeExtension implements Extension {
  async initialize(_context: ExtensionContext): Promise<void> {}

  async activate(): Promise<void> {
    await archipelagoBridgeManager.init();
  }

  async deactivate(): Promise<void> {
    await archipelagoBridgeManager.destroy();
  }

  async executeCommand(commandId: string): Promise<unknown> {
    await archipelagoBridgeManager.executeDynamicCommand(commandId);
    return { type: 'no-view' };
  }
}

export default new ArchipelagoBridgeExtension();
export { DefaultView };
