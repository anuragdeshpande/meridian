import type { ResolvedIcon } from '../bindings';
import { hasIcon } from 'meridian-sdk/contracts';
import { getHostPlatform, type HostPlatform } from './keyboard/hostPlatform';

/**
 * An icon as callers hold it: a `ResolvedIcon` resolved in Rust
 * (`src-tauri/src/icons.rs`), or a host-internal string such as
 * `'icon:timer'`, a bare glyph name, or a host image URL.
 */
export type IconSource = ResolvedIcon | string | null | undefined;

const HOST_SCHEMES = ['meridian-extension', 'meridian-icon', 'meridian-thumb'] as const;

const EMOJI_OR_BARE_TO_GLYPH: Readonly<Record<string, string>> = {
  '🔗': 'link',
  '🌐': 'globe',
  '🌍': 'globe',
  '🌎': 'globe',
  '🌏': 'globe',
  '🐙': 'github',
  '📖': 'book',
  '📚': 'book',
  '🔍': 'search',
  '🔎': 'search',
  '📁': 'folder',
  '📂': 'folder',
  '📝': 'file-text',
  '📄': 'file-text',
  '📜': 'file-text',
  '📋': 'clipboard',
  '⚡': 'zap',
  '⚡️': 'zap',
  '🛠': 'dev-tools',
  '🛠️': 'dev-tools',
  '🔧': 'dev-tools',
  '🔨': 'dev-tools',
  '⚙': 'settings',
  '⚙️': 'settings',
  '🧮': 'calculator',
  '📏': 'calc-units',
  '💵': 'calc-currency',
  '💰': 'calc-currency',
  '📅': 'calc-date',
  '📆': 'calc-date',
  '🕒': 'clock',
  '🕐': 'clock',
  '⏱': 'clock',
  '⏱️': 'clock',
  '🍅': 'clock',
  '🔢': 'calc-base',
  '🎨': 'palette',
  '％': 'calc-percent',
  '➗': 'calc-ratio',
  '✨': 'sparkles',
  '✦': 'sparkles',
  '✳': 'sparkles',
  '▲': 'sparkles',
  '✏': 'pencil',
  '✏️': 'pencil',
  '🗑': 'trash',
  '🗑️': 'trash',
  '💬': 'ai-chat',
  '⛔': 'x-circle',
  '❌': 'x-circle',
  '✅': 'check-circle',
  '✓': 'check',
  '✗': 'x',
  '✕': 'x',
  '🧪': 'flask',
  '➕': 'plus',
  '📥': 'download',
  '📤': 'upload',
  '🔄': 'refresh',
  '🔑': 'key',
  '🔒': 'lock',
  '🛡': 'shield',
  '🛡️': 'shield',
  '📱': 'window',
  '🖥': 'display',
  '🖥️': 'display',
  '🤖': 'bot',
  '🧩': 'puzzle',
  '☕': 'coffee',
  '⚠': 'alert-triangle',
  '⚠️': 'alert-triangle',
  '👤': 'user',
  '🔌': 'plug',
  '🎵': 'music',
  '🎧': 'music',
  '🎬': 'play',
  '✉': 'mail',
  '✉️': 'mail',
  '⌨': 'keyboard',
  '⌨️': 'keyboard',
  '⭐': 'star',
  '📌': 'pin',
  '🔖': 'bookmark',
  '🚀': 'rocket',
  '🔥': 'zap',
  '❤': 'heart',
  '❤️': 'heart',
  '💡': 'sparkles',
  '❯_': 'terminal',
};

/**
 * Deterministic boundary adapter turning any legacy emoji or bare icon name
 * into a semantic Nucleo glyph name so emojis never render as UI icons.
 */
export function emojiOrBareToGlyph(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'command';
  const stripped = trimmed.replace(/\uFE0F/g, '');
  const mapped = EMOJI_OR_BARE_TO_GLYPH[trimmed] ?? EMOJI_OR_BARE_TO_GLYPH[stripped];
  if (mapped) return mapped;
  const normalized = trimmed.toLowerCase().replace(/[._]/g, '-');
  if (hasIcon(normalized)) return normalized;
  return 'command';
}

/**
 * Normalizes a host scheme or data image URL for the current webview.
 * On Windows, WebView2 loads custom schemes from `http://<scheme>.localhost/`;
 * on macOS and Linux, `http://meridian-*.localhost/` URLs are rejected so plain
 * HTTP loopback URLs can never reach an `<img>`.
 */
export function normalizeHostImageUrl(
  raw: string,
  platform: HostPlatform = getHostPlatform(),
): string | null {
  if (raw.startsWith('data:image/')) return raw;

  const isWindows = platform === 'windows';
  for (const scheme of HOST_SCHEMES) {
    const localhostPrefix = `${scheme}://localhost/`;
    const barePrefix = `${scheme}://`;
    const windowsPrefix = `http://${scheme}.localhost/`;

    if (raw.startsWith(localhostPrefix)) {
      const rest = raw.slice(localhostPrefix.length);
      if (!rest) return null;
      return isWindows ? `${windowsPrefix}${rest}` : raw;
    }
    if (raw.startsWith(barePrefix)) {
      const rest = raw.slice(barePrefix.length);
      if (!rest) return null;
      return isWindows ? `${windowsPrefix}${rest}` : raw;
    }
    if (isWindows && raw.startsWith(windowsPrefix)) {
      return raw.length > windowsPrefix.length ? raw : null;
    }
  }

  return null;
}

/** The extension that serves an `meridian-extension://` icon URL, if any. */
export function iconUrlExtensionId(src: string): string | null {
  return (
    /^(?:meridian-extension:\/\/|http:\/\/meridian-extension\.localhost\/)([^/?#]+)\//.exec(
      src,
    )?.[1] ?? null
  );
}

/**
 * Adapter for icon strings that never pass through the Rust resolver
 * (built-in literals, runtime actions). Same rules as `resolve_icon` with no
 * owning extension: relative paths and unknown schemes resolve to `null`.
 */
export function toResolvedIcon(
  icon: IconSource,
  platform: HostPlatform = getHostPlatform(),
): ResolvedIcon | null {
  if (!icon) return null;
  if (typeof icon !== 'string') {
    if (icon.kind !== 'image') return icon;
    const src = normalizeHostImageUrl(icon.src, platform);
    if (!src) return null;
    const dark = icon.dark ? normalizeHostImageUrl(icon.dark, platform) : null;
    if (src === icon.src && (dark ?? undefined) === (icon.dark ?? undefined)) return icon;
    return {
      ...icon,
      src,
      ...(icon.dark !== undefined ? { dark } : {}),
    };
  }
  const raw = icon.trim();
  if (raw.startsWith('icon:')) return raw.length > 5 ? { kind: 'glyph', name: raw.slice(5) } : null;
  const hostImage = normalizeHostImageUrl(raw, platform);
  if (hostImage) return { kind: 'image', src: hostImage };
  if (raw.startsWith('https://')) return { kind: 'remote', url: raw };
  if (!raw || /[:./\\]/.test(raw)) return null;
  return { kind: 'glyph', name: emojiOrBareToGlyph(raw) };
}
