import { describe, it, expect } from 'vitest';
import { legacyIconUrl } from './legacyIconUrl';

// Old-format fixture: the `iconUrl` values responses carried before the icon resolver.
describe('legacyIconUrl', () => {
  it.each([
    [{ kind: 'glyph', name: 'calculator' }, 'icon:calculator'],
    [{ kind: 'emoji', value: '🧪' }, '🧪'],
    [
      { kind: 'image', src: 'meridian-extension://ext/icon.png' },
      'meridian-extension://ext/icon.png',
    ],
    [{ kind: 'image', src: 'meridian-icon://a/icon.png' }, 'meridian-icon://a/icon.png'],
    [{ kind: 'remote', url: 'https://example.com/i.png' }, 'https://example.com/i.png'],
    [null, undefined],
  ] as const)('%o → %s', (icon, iconUrl) => {
    expect(legacyIconUrl(icon)).toBe(iconUrl);
  });
});
