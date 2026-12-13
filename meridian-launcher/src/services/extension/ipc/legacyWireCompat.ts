/**
 * COMPAT(remove in 0.2.0): Single boundary adapter for legacy `asyar:*` extension
 * wire frames so pre-rebrand `.asyar` / `asyar-sdk` bundles keep working in
 * Meridian without duplicating handlers across the router.
 */
export type WirePrefix = 'meridian' | 'asyar';

const extensionWirePrefixes = new Map<string, WirePrefix>();

/**
 * Normalizes an incoming frame `type` to the canonical `meridian:` prefix while
 * remembering whether the caller used the legacy `asyar:` prefix.
 */
export function normalizeIncomingWireType(rawType: unknown): {
  type: string;
  wirePrefix: WirePrefix;
} {
  if (typeof rawType !== 'string') {
    return { type: '', wirePrefix: 'meridian' };
  }
  if (rawType.startsWith('asyar:')) {
    return {
      type: `meridian:${rawType.slice('asyar:'.length)}`,
      wirePrefix: 'asyar',
    };
  }
  return { type: rawType, wirePrefix: 'meridian' };
}

export function recordExtensionWirePrefix(
  extensionId: string | undefined,
  wirePrefix: WirePrefix,
): void {
  if (!extensionId) return;
  if (wirePrefix === 'asyar') {
    extensionWirePrefixes.set(extensionId, 'asyar');
  } else if (!extensionWirePrefixes.has(extensionId)) {
    extensionWirePrefixes.set(extensionId, 'meridian');
  }
}

export function inferWirePrefixFromManifest(manifest?: {
  meridianSdk?: unknown;
  asyarSdk?: unknown;
}): WirePrefix {
  if (!manifest) return 'meridian';
  return !manifest.meridianSdk && manifest.asyarSdk ? 'asyar' : 'meridian';
}

export function getExtensionWirePrefix(extensionId: string | undefined): WirePrefix {
  if (!extensionId) return 'meridian';
  return extensionWirePrefixes.get(extensionId) ?? 'meridian';
}

/**
 * Adapts an outgoing canonical `meridian:*` frame type to `asyar:*` when the
 * target extension was built with legacy `asyar-sdk`.
 */
export function formatOutgoingWireType(
  extensionId: string | undefined,
  canonicalType: string,
): string {
  if (getExtensionWirePrefix(extensionId) === 'asyar' && canonicalType.startsWith('meridian:')) {
    return `asyar:${canonicalType.slice('meridian:'.length)}`;
  }
  return canonicalType;
}

export function clearExtensionWirePrefix(extensionId: string): void {
  extensionWirePrefixes.delete(extensionId);
}
