import { describe, expect, it } from 'vitest';
import { iconUrlExtensionId, toResolvedIcon } from './icon';

describe('toResolvedIcon', () => {
  it('classifies host strings and normalizes legacy emojis to Nucleo glyphs', () => {
    expect(toResolvedIcon('icon:timer')).toEqual({ kind: 'glyph', name: 'timer' });
    expect(toResolvedIcon('🍅')).toEqual({ kind: 'glyph', name: 'clock' });
    expect(toResolvedIcon('🔗')).toEqual({ kind: 'glyph', name: 'link' });
    expect(toResolvedIcon('🌐')).toEqual({ kind: 'glyph', name: 'globe' });
    expect(toResolvedIcon('meridian-thumb://localhost/a.png')).toEqual({
      kind: 'image',
      src: 'meridian-thumb://localhost/a.png',
    });
    expect(toResolvedIcon('https://x.dev/a.png')).toEqual({
      kind: 'remote',
      url: 'https://x.dev/a.png',
    });
  });

  it('passes typed icons through', () => {
    const icon = { kind: 'glyph', name: 'star' } as const;
    expect(toResolvedIcon(icon)).toBe(icon);
  });

  it('rejects what it cannot resolve without an owner', () => {
    for (const raw of [
      '',
      'icon:',
      'assets/x.png',
      '../x.png',
      'file:///x.png',
      'http://x.dev/a.png',
      'http://meridian-icon.localhost/a.png',
      'http://meridian-thumb.localhost/a.png',
      'http://meridian-extension.localhost/org.x/a.png',
    ]) {
      expect(toResolvedIcon(raw, 'macos')).toBeNull();
      expect(toResolvedIcon(raw, 'other')).toBeNull();
    }
  });

  it('accepts and normalizes host schemes on Windows while keeping non-Windows strict', () => {
    expect(toResolvedIcon('http://meridian-icon.localhost/app.png', 'windows')).toEqual({
      kind: 'image',
      src: 'http://meridian-icon.localhost/app.png',
    });
    expect(toResolvedIcon('http://meridian-thumb.localhost/thumb.png', 'windows')).toEqual({
      kind: 'image',
      src: 'http://meridian-thumb.localhost/thumb.png',
    });
    expect(
      toResolvedIcon('http://meridian-extension.localhost/org.x/a.png?icon', 'windows'),
    ).toEqual({
      kind: 'image',
      src: 'http://meridian-extension.localhost/org.x/a.png?icon',
    });

    expect(toResolvedIcon('meridian-icon://localhost/app.png', 'windows')).toEqual({
      kind: 'image',
      src: 'http://meridian-icon.localhost/app.png',
    });
    expect(toResolvedIcon('meridian-thumb://localhost/thumb.png', 'windows')).toEqual({
      kind: 'image',
      src: 'http://meridian-thumb.localhost/thumb.png',
    });
    expect(toResolvedIcon('meridian-extension://org.x/a.png?icon', 'windows')).toEqual({
      kind: 'image',
      src: 'http://meridian-extension.localhost/org.x/a.png?icon',
    });
    expect(
      toResolvedIcon(
        {
          kind: 'image',
          src: 'meridian-extension://org.x/a.png?icon',
          dark: 'meridian-extension://org.x/b.png?icon',
        },
        'windows',
      ),
    ).toEqual({
      kind: 'image',
      src: 'http://meridian-extension.localhost/org.x/a.png?icon',
      dark: 'http://meridian-extension.localhost/org.x/b.png?icon',
    });
  });
});

describe('iconUrlExtensionId', () => {
  it('reads the extension id from macOS and Windows icon URLs', () => {
    expect(iconUrlExtensionId('meridian-extension://store/assets/icon.png?icon')).toBe('store');
    expect(iconUrlExtensionId('http://meridian-extension.localhost/store/assets/icon.png')).toBe(
      'store',
    );
    expect(iconUrlExtensionId('meridian-icon://localhost/Safari.png')).toBeNull();
  });
});
