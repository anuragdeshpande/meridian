export type WirePrefix = 'meridian' | 'asyar';

const roleWirePrefixes = new Map<string, WirePrefix>();

function roleKey(extensionId: string, role: 'view' | 'worker'): string {
  return `${extensionId}::${role}`;
}

/** Normalize inbound legacy `asyar:*` wire message types to `meridian:*`. */
export function normalizeInboundWireType(rawType: string): string {
  if (rawType.startsWith('asyar:')) {
    return `meridian:${rawType.slice('asyar:'.length)}`;
  }
  return rawType;
}

/** Extract the wire protocol prefix (`meridian` or `asyar`) used by a raw message type. */
export function extractWirePrefix(rawType: string): WirePrefix {
  return rawType.startsWith('asyar:') ? 'asyar' : 'meridian';
}

/** Record which wire prefix an extension endpoint (`view` or `worker`) uses. */
export function recordExtensionWirePrefix(
  extensionId: string,
  role: 'view' | 'worker',
  prefix: WirePrefix,
): void {
  roleWirePrefixes.set(roleKey(extensionId, role), prefix);
}

/** Resolve the preferred wire prefix for an extension endpoint. */
export function getExtensionWirePrefix(extensionId: string, role: 'view' | 'worker'): WirePrefix {
  const recorded = roleWirePrefixes.get(roleKey(extensionId, role));
  if (recorded) return recorded;
  return extensionId.startsWith('org.asyar.') ? 'asyar' : 'meridian';
}

/** Format an outbound `meridian:*` wire message type for the target extension endpoint. */
export function formatOutboundWireType(
  meridianType: string,
  extensionId: string,
  role: 'view' | 'worker',
  explicitPrefix?: WirePrefix,
): string {
  const prefix = explicitPrefix ?? getExtensionWirePrefix(extensionId, role);
  if (prefix === 'asyar' && meridianType.startsWith('meridian:')) {
    return `asyar:${meridianType.slice('meridian:'.length)}`;
  }
  return meridianType;
}

/** Reset recorded prefixes (test-only helper). */
export function resetExtensionWirePrefixesForTest(): void {
  roleWirePrefixes.clear();
}
