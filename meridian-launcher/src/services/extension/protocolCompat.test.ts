import { describe, it, expect, beforeEach } from 'vitest';
import {
  extractWirePrefix,
  formatOutboundWireType,
  getExtensionWirePrefix,
  normalizeInboundWireType,
  recordExtensionWirePrefix,
  resetExtensionWirePrefixesForTest,
} from './protocolCompat';

describe('protocolCompat', () => {
  beforeEach(() => {
    resetExtensionWirePrefixesForTest();
  });

  it('normalizes inbound asyar:* wire types to meridian:*', () => {
    expect(normalizeInboundWireType('asyar:extension:loaded')).toBe('meridian:extension:loaded');
    expect(normalizeInboundWireType('asyar:api:notes:getAll')).toBe('meridian:api:notes:getAll');
    expect(normalizeInboundWireType('meridian:view:search')).toBe('meridian:view:search');
  });

  it('extracts prefix from raw wire types', () => {
    expect(extractWirePrefix('asyar:api:storage:get')).toBe('asyar');
    expect(extractWirePrefix('meridian:api:storage:get')).toBe('meridian');
    expect(extractWirePrefix('other')).toBe('meridian');
  });

  it('tracks recorded wire prefixes per extension and role', () => {
    expect(getExtensionWirePrefix('com.example.ext', 'worker')).toBe('meridian');
    expect(getExtensionWirePrefix('org.asyar.notes', 'worker')).toBe('asyar');

    recordExtensionWirePrefix('com.example.ext', 'worker', 'asyar');
    expect(getExtensionWirePrefix('com.example.ext', 'worker')).toBe('asyar');
    expect(getExtensionWirePrefix('com.example.ext', 'view')).toBe('meridian');

    recordExtensionWirePrefix('org.asyar.notes', 'view', 'meridian');
    expect(getExtensionWirePrefix('org.asyar.notes', 'view')).toBe('meridian');
  });

  it('formats outbound wire types for target endpoint', () => {
    recordExtensionWirePrefix('org.asyar.clipboard-history', 'worker', 'asyar');
    recordExtensionWirePrefix('org.asyar.clipboard-history', 'view', 'meridian');

    expect(
      formatOutboundWireType('meridian:worker:command', 'org.asyar.clipboard-history', 'worker'),
    ).toBe('asyar:worker:command');
    expect(
      formatOutboundWireType('meridian:view:search', 'org.asyar.clipboard-history', 'view'),
    ).toBe('meridian:view:search');
    expect(formatOutboundWireType('meridian:response', 'com.acme.ext', 'view', 'asyar')).toBe(
      'asyar:response',
    );
  });
});
