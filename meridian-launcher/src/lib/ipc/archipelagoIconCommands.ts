import { invokeSafe } from './invokeSafe';

export interface ArchipelagoIconsStatus {
  available: boolean;
  archipelagoReachable: boolean;
  externalApiEnabled: boolean;
  nucleoProInstalled: boolean;
  nucleoProCount: number;
  nucleoFreeInstalled: boolean;
  nucleoFreeCount: number;
  activePack: string | null;
}

export async function archipelagoIconsStatus(): Promise<ArchipelagoIconsStatus> {
  return invokeSafe<ArchipelagoIconsStatus>('archipelago_icons_status');
}

export async function archipelagoIconResolve(name: string): Promise<string | null> {
  return invokeSafe<string | null>('archipelago_icon_resolve', { name });
}

export async function archipelagoIconsClearCache(): Promise<void> {
  await invokeSafe('archipelago_icons_clear_cache');
}
