import { invoke } from '@tauri-apps/api/core';
import type { ActionIntentResult, ArchipelagoIntentsCatalogResponse } from './types';

export async function fetchArchipelagoIntentsCatalog(): Promise<ArchipelagoIntentsCatalogResponse> {
  try {
    return await invoke<ArchipelagoIntentsCatalogResponse>('archipelago_intents_list');
  } catch {
    return { revision: 0, meridianDetected: false, intents: [] };
  }
}

export async function invokeArchipelagoIntent(
  extensionId: string,
  intentId: string,
  query?: string,
): Promise<ActionIntentResult> {
  return invoke<ActionIntentResult>('archipelago_intents_invoke', {
    extensionId,
    intentId,
    query: query ?? null,
  });
}

export async function startArchipelagoIntentStream(intentKeys?: string[]): Promise<void> {
  try {
    await invoke('archipelago_intents_start_stream', {
      intentKeys: intentKeys && intentKeys.length > 0 ? intentKeys : null,
    });
  } catch {
    // Offline fallback: Meridian continues smoothly without Archipelago running.
  }
}

export async function stopArchipelagoIntentStream(): Promise<void> {
  try {
    await invoke('archipelago_intents_stop_stream');
  } catch {
    // Ignore shutdown races.
  }
}
