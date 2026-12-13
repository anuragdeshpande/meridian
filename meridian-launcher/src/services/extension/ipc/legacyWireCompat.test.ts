import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearExtensionWirePrefix,
  formatOutgoingWireType,
  getExtensionWirePrefix,
  inferWirePrefixFromManifest,
  normalizeIncomingWireType,
  recordExtensionWirePrefix,
} from './legacyWireCompat';

describe('legacyWireCompat', () => {
  beforeEach(() => {
    clearExtensionWirePrefix('com.example.legacy');
    clearExtensionWirePrefix('com.example.modern');
  });

  it('normalizes legacy asyar:* incoming frames to meridian:* and preserves reply prefix', () => {
    expect(normalizeIncomingWireType('asyar:api:application:quit')).toEqual({
      type: 'meridian:api:application:quit',
      wirePrefix: 'asyar',
    });
    expect(normalizeIncomingWireType('meridian:api:application:quit')).toEqual({
      type: 'meridian:api:application:quit',
      wirePrefix: 'meridian',
    });
  });

  it('adapts outgoing host frames back to asyar:* for legacy extensions', () => {
    recordExtensionWirePrefix('com.example.legacy', 'asyar');
    recordExtensionWirePrefix('com.example.modern', 'meridian');

    expect(getExtensionWirePrefix('com.example.legacy')).toBe('asyar');
    expect(formatOutgoingWireType('com.example.legacy', 'meridian:event:preferences:set-all')).toBe(
      'asyar:event:preferences:set-all',
    );
    expect(formatOutgoingWireType('com.example.modern', 'meridian:event:preferences:set-all')).toBe(
      'meridian:event:preferences:set-all',
    );
  });

  it('infers legacy prefix when only asyarSdk is declared in manifest', () => {
    expect(inferWirePrefixFromManifest({ asyarSdk: '^4.21.0' })).toBe('asyar');
    expect(inferWirePrefixFromManifest({ meridianSdk: '^4.22.0', asyarSdk: '^4.21.0' })).toBe(
      'meridian',
    );
  });
});
