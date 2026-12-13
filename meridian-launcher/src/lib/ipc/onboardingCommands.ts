// meridian-launcher/src/lib/ipc/onboardingCommands.ts
// Tauri command wrappers, re-exported through ./commands (the barrel).
import { invokeSafe } from './invokeSafe';

// ── Onboarding ────────────────────────────────────────────────────────────────

export type OnboardingStepKind =
  'welcome' | 'hotkey' | 'interactivePreview' | 'permissions' | 'personalize' | 'aiSetup' | 'ready';

export interface OnboardingState {
  current: OnboardingStepKind;
  total: number;
  position: number;
  isMacos: boolean;
  resumedFromRelaunch?: boolean;
}

export interface OnboardingPermissionsStatus {
  isMacos: boolean;
  accessibility: string;
  filesAndFolders: string;
  calendar: string;
  reminders: string;
  screenRecording: string;
}

export type OnboardingPermissionKind =
  'accessibility' | 'filesAndFolders' | 'calendar' | 'reminders' | 'screenRecording';

export interface AsyarDetection {
  detected: boolean;
  appInstalled: boolean;
  dataDir: string | null;
  portalsCount: number;
  aliasesCount: number;
  extensionsCount: number;
  scriptDirsCount: number;
  hasSettings: boolean;
}

export interface RaycastDetection {
  detected: boolean;
  appInstalled: boolean;
  dataDir: string | null;
  extensionsCount: number;
}

export interface ExistingLaunchersStatus {
  asyar: AsyarDetection;
  raycast: RaycastDetection;
}

export interface AsyarImportReport {
  portalsImported: number;
  aliasesImported: number;
  extensionsImported: number;
  scriptDirsImported: number;
  settingsImported: boolean;
}

export const onboardingCommands = {
  getState: () => invokeSafe<OnboardingState>('get_onboarding_state'),
  advance: () => invokeSafe<OnboardingState>('advance_onboarding_step'),
  goBack: () => invokeSafe<OnboardingState>('go_back_onboarding_step'),
  goToStep: (step: OnboardingStepKind) =>
    invokeSafe<OnboardingState>('go_to_onboarding_step', { step }),
  complete: () => invokeSafe<void>('complete_onboarding'),
  dismiss: () => invokeSafe<void>('dismiss_onboarding'),
  reset: () => invokeSafe<void>('reset_onboarding'),
};

export function checkOnboardingPermissions(): Promise<OnboardingPermissionsStatus> {
  return invokeSafe<OnboardingPermissionsStatus>('check_onboarding_permissions');
}

export function requestOnboardingPermission(
  kind: OnboardingPermissionKind,
): Promise<OnboardingPermissionsStatus> {
  return invokeSafe<OnboardingPermissionsStatus>('request_onboarding_permission', { kind });
}

export function openSpotlightShortcutsSettings(): Promise<void> {
  return invokeSafe<void>('open_spotlight_shortcuts_settings');
}

export function detectExistingLaunchers(): Promise<ExistingLaunchersStatus> {
  return invokeSafe<ExistingLaunchersStatus>('detect_existing_launchers');
}

export function importFromAsyar(): Promise<AsyarImportReport> {
  return invokeSafe<AsyarImportReport>('import_from_asyar');
}

export async function completeAiOnboarding(): Promise<void> {
  await invokeSafe<void>('complete_ai_onboarding');
}

// Silent: onboardingService.svelte.ts is the sole caller and reports its own diagnostic.
export async function isAiOnboardingCompleted(): Promise<boolean> {
  return invokeSafe<boolean>('is_ai_onboarding_completed', undefined, { silent: true });
}

export async function resetExtensionOnboarding(extensionId: string): Promise<void> {
  await invokeSafe('reset_extension_onboarding', { extensionId });
}

/** Whether the given extension has completed its onboarding flow. Used by
 *  the launcher's frontend interception for Tier 2 view-mode commands
 *  (which bypass the Rust dispatch path and therefore Plan B's Rust
 *  interception). */
export function isExtensionOnboarded(extensionId: string): Promise<boolean> {
  return invokeSafe<boolean>('is_extension_onboarded', { extensionId });
}
