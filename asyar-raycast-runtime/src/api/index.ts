import * as enums from './enums';
import * as components from './components';
import { createSessionRuntimeApi } from './runtimeApi';
import { useNavigation } from '../navigation';
import type { SessionState } from '../context';

export * from './enums';
export * from './components';
export {
  environment,
  getPreferenceValues,
  openExtensionPreferences,
  openCommandPreferences,
  Cache,
  LocalStorage,
  Clipboard,
  Toast,
  showToast,
  showHUD,
  confirmAlert,
  open,
  showInFinder,
  trash,
  getApplications,
  getDefaultApplication,
  getFrontmostApplication,
  getSelectedText,
  getSelectedFinderItems,
  closeMainWindow,
  popToRoot,
  clearSearchBar,
  launchCommand,
  updateCommandMetadata,
  OAuth,
  AIWithAsk as AI,
  captureException,
  BrowserExtension,
  WindowManagement,
} from './runtimeApi';
export { useNavigation } from '../navigation';

/**
 * Builds a `@raycast/api` surface whose stateful APIs (`environment`,
 * `getPreferenceValues`, `Cache`, `LocalStorage`, etc.) are permanently
 * bound to `session`, preventing cross-extension leakage when async
 * callbacks outlive an `AsyncLocalStorage` tick.
 */
export function createRaycastApiForSession(session: SessionState) {
  const api = createSessionRuntimeApi(() => session);
  return {
    ...enums,
    ...components,
    ...api,
    AI: api.AIWithAsk,
    useNavigation,
  };
}
