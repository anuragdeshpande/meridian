import { registerBuiltinDynamicDispatcher } from '../extension/builtinDynamicDispatchers';
import { registerBuiltinSearchProvider } from '../search/builtinSearchProviders';
import { commandArgumentsService } from '../search/commandArguments';
import { settingsService } from '../settings/settingsService.svelte';
import { logService } from '../log/logService';
import { dispatchScriptCommand } from './dispatch';
import {
  executeInlineShellRow,
  getInlineShellRowActions,
  getInlineShellSearchRows,
} from './inlineShellProvider';
import { registerScriptArgumentPrompter } from './runSelected';
import { scriptsManager } from './scriptsManager.svelte';

const SCRIPTS_EXTENSION_ID = 'scripts';
const SCRIPTS_TIER2_EXTENSION_ID = 'org.asyar.scripts';

let unsubEnablement: (() => void) | null = null;

/** Register the host dynamic script dispatcher, inline shell search provider,
 *  argument prompting, subscribe to Tier 2 enablement changes, and start
 *  watching script directories. */
export async function initScriptsHost(): Promise<void> {
  registerBuiltinDynamicDispatcher(SCRIPTS_EXTENSION_ID, dispatchScriptCommand);
  registerBuiltinSearchProvider({
    extensionId: SCRIPTS_TIER2_EXTENSION_ID,
    search: async (query) => getInlineShellSearchRows(query),
    execute: (rowId, payload) => executeInlineShellRow(rowId, payload),
    rowActions: (rowId, payload) => getInlineShellRowActions(rowId, payload),
  });
  registerScriptArgumentPrompter((objectId) => commandArgumentsService.enter(objectId));

  unsubEnablement?.();
  let lastEnabled: boolean | null = null;
  unsubEnablement = settingsService.subscribe(() => {
    const enabled = settingsService.isExtensionEnabled(SCRIPTS_TIER2_EXTENSION_ID);
    if (lastEnabled === null) {
      lastEnabled = enabled;
      return;
    }
    if (enabled !== lastEnabled) {
      lastEnabled = enabled;
      void scriptsManager.rescan().catch((err) => {
        logService.warn(`[scripts] rescan on enablement change failed: ${err}`);
      });
    }
  });

  await scriptsManager.start();
}
