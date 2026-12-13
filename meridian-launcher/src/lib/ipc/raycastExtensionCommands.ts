import { invokeSafe } from './invokeSafe';

export interface RaycastDetectedExtension {
  id: string;
  raycastUuid: string | null;
  name: string;
  title: string;
  author: string;
  description: string;
  sourcePath: string;
  iconPath: string | null;
  commandCount: number;
  viewCount: number;
  noViewCount: number;
  menuBarCount: number;
  alreadyImported: boolean;
}

export interface RaycastImportFailure {
  sourcePath: string;
  name: string;
  error: string;
}

export interface RaycastImportSummary {
  imported: string[];
  skipped: string[];
  failed: RaycastImportFailure[];
}

export interface RaycastRuntimeStatus {
  runtimeAvailable: boolean;
  runtimeKind: string | null;
  runtimePath: string | null;
  hostScriptAvailable: boolean;
  hostScriptPath: string | null;
}

export interface RaycastLaunchRequest {
  sessionId?: string;
  extensionId: string;
  commandName: string;
  commandMode?: string;
  arguments?: Record<string, unknown>;
  fallbackText?: string;
  launchType?: 'userInitiated' | 'background';
  appearance?: 'light' | 'dark';
}

export interface RaycastLaunchResponse {
  sessionId: string;
  mode: string;
}

export async function raycastScanInstalledExtensions(
  customDir?: string,
): Promise<RaycastDetectedExtension[]> {
  return invokeSafe<RaycastDetectedExtension[]>('raycast_scan_installed_extensions', {
    customDir: customDir ?? null,
  });
}

export async function raycastImportExtensions(
  sourcePaths: string[],
): Promise<RaycastImportSummary> {
  return invokeSafe<RaycastImportSummary>('raycast_import_extensions', {
    sourcePaths,
  });
}

export async function raycastImportAllInstalledExtensions(
  customDir?: string,
): Promise<RaycastImportSummary> {
  return invokeSafe<RaycastImportSummary>('raycast_import_all_installed_extensions', {
    customDir: customDir ?? null,
  });
}

export async function raycastRuntimeStatus(): Promise<RaycastRuntimeStatus> {
  return invokeSafe<RaycastRuntimeStatus>('raycast_runtime_status');
}

export async function raycastLaunchCommand(
  request: RaycastLaunchRequest,
): Promise<RaycastLaunchResponse> {
  return invokeSafe<RaycastLaunchResponse>('raycast_launch_command', { request });
}

export async function raycastDispatchEvent(
  sessionId: string,
  callbackId: string,
  args: unknown[] = [],
): Promise<void> {
  await invokeSafe('raycast_dispatch_event', { sessionId, callbackId, args });
}

export async function raycastPopNavigation(sessionId: string): Promise<void> {
  await invokeSafe('raycast_pop_navigation', { sessionId });
}

export async function raycastStopSession(sessionId: string): Promise<void> {
  await invokeSafe('raycast_stop_session', { sessionId });
}

export interface RaycastDeeplinkStatus {
  enabled: boolean;
  raycastInstalled: boolean;
  raycastHandler: string | null;
  comRaycastHandler: string | null;
  meridianBundleId: string;
}

export async function raycastConfirmReply(confirmId: string, confirmed: boolean): Promise<void> {
  await invokeSafe('raycast_confirm_reply', { confirmId, confirmed });
}

export async function raycastDeeplinkStatus(): Promise<RaycastDeeplinkStatus | null> {
  return invokeSafe<RaycastDeeplinkStatus>('raycast_deeplink_status');
}

export async function raycastSetDeeplinkEnabled(
  enabled: boolean,
): Promise<RaycastDeeplinkStatus | null> {
  return invokeSafe<RaycastDeeplinkStatus>('raycast_set_deeplink_enabled', { enabled });
}
