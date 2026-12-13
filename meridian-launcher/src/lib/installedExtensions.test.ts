import { describe, it, expect } from 'vitest';
import { isExtensionInstalled, isEmojiInstalled } from './installedExtensions';

describe('isExtensionInstalled', () => {
  it('returns false for null/empty extension or paths', () => {
    expect(isExtensionInstalled(null, ['/path/to/com.archipelago.meridian.browser'])).toBe(false);
    expect(isExtensionInstalled(undefined, ['/path/to/com.archipelago.meridian.browser'])).toBe(
      false,
    );
    expect(isExtensionInstalled({ id: 'com.archipelago.meridian.browser' }, null)).toBe(false);
    expect(isExtensionInstalled({ id: 'com.archipelago.meridian.browser' }, [])).toBe(false);
    expect(isExtensionInstalled({}, ['/path/to/com.archipelago.meridian.browser'])).toBe(false);
  });

  it('matches exact manifest ID in flat array (e.g. test mock)', () => {
    const ext = {
      id: 101,
      slug: 'github-assistant',
      manifest: { id: 'org.example.github' },
    };
    expect(isExtensionInstalled(ext, ['org.example.github'])).toBe(true);
    expect(isExtensionInstalled(ext, ['org.other.ext'])).toBe(false);
  });

  it('matches full macOS path by manifest ID', () => {
    const ext = {
      id: 'com.archipelago.meridian.browser',
      slug: 'browser',
      manifest: { id: 'com.archipelago.meridian.browser' },
    };
    const paths = [
      '/Users/khoshbin/Library/Application Support/com.archipelago.meridian/extensions/com.archipelago.meridian.browser',
    ];
    expect(isExtensionInstalled(ext, paths)).toBe(true);
  });

  it('matches full Windows path with backslashes', () => {
    const ext = {
      id: 'com.archipelago.meridian.browser',
      slug: 'browser',
      manifest: { id: 'com.archipelago.meridian.browser' },
    };
    const paths = [
      'C:\\Users\\User\\AppData\\Roaming\\com.archipelago.meridian\\extensions\\com.archipelago.meridian.browser',
    ];
    expect(isExtensionInstalled(ext, paths)).toBe(true);
  });

  it('matches path with trailing slash', () => {
    const ext = {
      id: 'com.archipelago.meridian.coffee',
      slug: 'coffee',
      manifest: { id: 'com.archipelago.meridian.coffee' },
    };
    const paths = [
      '/Users/khoshbin/Library/Application Support/com.archipelago.meridian/extensions/com.archipelago.meridian.coffee/',
    ];
    expect(isExtensionInstalled(ext, paths)).toBe(true);
  });

  it('matches numeric store ID folder', () => {
    const ext = {
      id: 42,
      slug: 'my-extension',
      manifest: { id: 'com.example.myextension' },
    };
    const paths = ['/path/to/extensions/42'];
    expect(isExtensionInstalled(ext, paths)).toBe(true);
  });

  it('matches slug folder name', () => {
    const ext = {
      id: 'ext_999',
      slug: 'speed-test',
      manifest: { id: 'com.archipelago.meridian.speedtest' },
    };
    const paths = ['/path/to/extensions/speed-test'];
    expect(isExtensionInstalled(ext, paths)).toBe(true);
  });

  it('supports Set input', () => {
    const ext = {
      id: 'com.archipelago.meridian.browser',
      manifest: { id: 'com.archipelago.meridian.browser' },
    };
    const set = new Set(['/path/to/extensions/com.archipelago.meridian.browser']);
    expect(isExtensionInstalled(ext, set)).toBe(true);
  });
});

describe('isEmojiInstalled', () => {
  it('returns true when emoji manifest ID is in paths', () => {
    expect(isEmojiInstalled(['com.archipelago.meridian.emoji'])).toBe(true);
    expect(isEmojiInstalled(['/path/to/com.archipelago.meridian.emoji'])).toBe(true);
    expect(isEmojiInstalled(['/path/to/emoji'])).toBe(true);
  });

  it('returns false when emoji is not installed', () => {
    expect(isEmojiInstalled([])).toBe(false);
    expect(isEmojiInstalled(['/path/to/com.archipelago.meridian.browser'])).toBe(false);
    expect(isEmojiInstalled(null)).toBe(false);
  });
});
