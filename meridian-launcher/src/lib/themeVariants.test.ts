/** @vitest-environment jsdom */
import { describe, it, expect } from 'vitest';
import {
  formatThemeId,
  matchesThemeExtension,
  parseThemeId,
  resolveThemeVariant,
} from './themeVariants';

describe('themeVariants', () => {
  it('parses and formats single and variant theme IDs', () => {
    expect(parseThemeId('com.archipelago.meridian.catppuccin')).toEqual({
      extensionId: 'com.archipelago.meridian.catppuccin',
      variantId: null,
    });
    expect(parseThemeId('com.archipelago.meridian.tokyo-night#storm')).toEqual({
      extensionId: 'com.archipelago.meridian.tokyo-night',
      variantId: 'storm',
    });
    expect(formatThemeId('com.archipelago.meridian.tokyo-night', 'storm')).toBe(
      'com.archipelago.meridian.tokyo-night#storm',
    );
    expect(formatThemeId('com.archipelago.meridian.catppuccin', null)).toBe(
      'com.archipelago.meridian.catppuccin',
    );
  });

  it('matches active themes belonging to an extension', () => {
    expect(
      matchesThemeExtension(
        'com.archipelago.meridian.tokyo-night#storm',
        'com.archipelago.meridian.tokyo-night',
      ),
    ).toBe(true);
    expect(
      matchesThemeExtension(
        'com.archipelago.meridian.tokyo-night',
        'com.archipelago.meridian.tokyo-night',
      ),
    ).toBe(true);
    expect(
      matchesThemeExtension(
        'com.archipelago.meridian.catppuccin',
        'com.archipelago.meridian.tokyo-night',
      ),
    ).toBe(false);
    expect(matchesThemeExtension(null, 'com.archipelago.meridian.tokyo-night')).toBe(false);
  });

  it('resolves variant variables and falls back to first variant or top-level', () => {
    const multi = {
      variables: { '--font-ui': 'Inter' },
      fonts: [],
      variants: [
        {
          id: 'night',
          name: 'Night',
          appearance: 'dark' as const,
          variables: { '--bg-primary': '#1a1b26' },
          fonts: [],
        },
        {
          id: 'day',
          name: 'Day',
          appearance: 'light' as const,
          variables: { '--bg-primary': '#e1e2e7' },
          fonts: [],
        },
      ],
    };

    expect(resolveThemeVariant(multi, 'day').variables).toEqual({
      '--font-ui': 'Inter',
      '--bg-primary': '#e1e2e7',
    });
    expect(resolveThemeVariant(multi, null).variables).toEqual({
      '--font-ui': 'Inter',
      '--bg-primary': '#1a1b26',
    });
  });
});
