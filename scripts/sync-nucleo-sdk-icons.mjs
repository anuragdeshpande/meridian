#!/usr/bin/env node
/**
 * Syncs `meridian-sdk/src/icons/iconData.ts` from the locally installed Nucleo
 * icon packs (`~/.nucleo/skills/{ui,core,social-media}/icons.json`).
 *
 * Uses Nucleo `ui` (18px outline, stroke 1.5, round caps/joins) as the unified
 * UI icon family across Meridian, with `core` 24px outline for `bluetooth` and
 * `social-media` 32px glyph for brand marks (`github`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const nucleoRoot = resolve(homedir(), '.nucleo/skills');
const outFile = resolve(root, 'meridian-sdk/src/icons/iconData.ts');

function loadFamily(family) {
  const raw = readFileSync(resolve(nucleoRoot, family, 'icons.json'), 'utf8');
  return JSON.parse(raw).icons;
}

const uiIcons = loadFamily('ui');
const coreIcons = loadFamily('core');
const socialIcons = loadFamily('social-media');

const uiOutline18 = new Map();
for (const icon of uiIcons) {
  if ((icon.fills ?? []).includes('outline') && (icon.sizes ?? []).includes('18px')) {
    uiOutline18.set(icon.label, icon);
  }
}

const coreOutline24 = new Map();
for (const icon of coreIcons) {
  if ((icon.fills ?? []).includes('outline') && (icon.sizes ?? []).includes('24px')) {
    coreOutline24.set(icon.label, icon);
  }
}

const socialGlyph = new Map();
for (const icon of socialIcons) {
  socialGlyph.set(icon.label, icon);
}

/**
 * Curated semantic Meridian icon name -> Nucleo source descriptor.
 * Every existing 52+ key in `iconData.ts` is preserved alongside all semantic
 * icons needed across Launcher, Settings, Portals, Widgets, and System panes.
 */
const ICON_MAP = [
  // Original Meridian keys
  ['calculator', { family: 'ui', label: 'calculator' }],
  ['ai-chat', { family: 'ui', label: 'msg-sparkle' }],
  ['settings', { family: 'ui', label: 'gear' }],
  ['keyboard', { family: 'ui', label: 'keyboard' }],
  ['dev-tools', { family: 'ui', label: 'wrench' }],
  ['clipboard', { family: 'ui', label: 'clipboard' }],
  ['snippets', { family: 'ui', label: 'brackets-curly' }],
  ['store', { family: 'ui', label: 'bag-shopping' }],
  ['calc-currency', { family: 'ui', label: 'circle-dollar' }],
  ['calc-units', { family: 'ui', label: 'ruler' }],
  ['calc-date', { family: 'ui', label: 'calendar-days' }],
  ['calc-base', { family: 'ui', label: 'hashtag' }],
  ['calc-time', { family: 'ui', label: 'clock' }],
  ['calc-percent', { family: 'ui', label: 'percentage' }],
  ['calc-ratio', { family: 'ui', label: 'aspect-ratio-square' }],
  ['globe', { family: 'ui', label: 'globe' }],
  ['plus', { family: 'ui', label: 'plus' }],
  ['trash', { family: 'ui', label: 'trash' }],
  ['refresh', { family: 'ui', label: 'refresh' }],
  ['star', { family: 'ui', label: 'star' }],
  ['pin', { family: 'ui', label: 'pin' }],
  ['pencil', { family: 'ui', label: 'pencil' }],
  ['scissors', { family: 'ui', label: 'scissors' }],
  ['filter', { family: 'ui', label: 'filter' }],
  ['copy', { family: 'ui', label: 'copy' }],
  ['layers', { family: 'ui', label: 'layers' }],
  ['type', { family: 'ui', label: 'text' }],
  ['image', { family: 'ui', label: 'image' }],
  ['file-text', { family: 'ui', label: 'file-content' }],
  ['link', { family: 'ui', label: 'link' }],
  ['eye', { family: 'ui', label: 'eye' }],
  ['power', { family: 'ui', label: 'power-off' }],
  ['palette', { family: 'ui', label: 'palette' }],
  ['puzzle', { family: 'ui', label: 'puzzle-piece' }],
  ['cloud-upload', { family: 'ui', label: 'cloud-upload' }],
  ['user', { family: 'ui', label: 'user' }],
  ['info', { family: 'ui', label: 'circle-info' }],
  ['tag', { family: 'ui', label: 'tag' }],
  ['sparkles', { family: 'ui', label: 'sparkle' }],
  ['history', { family: 'ui', label: 'history' }],
  ['chevron-left', { family: 'ui', label: 'chevron-left' }],
  ['chevron-right', { family: 'ui', label: 'chevron-right' }],
  ['x', { family: 'ui', label: 'xmark' }],
  ['arrow-up-circle', { family: 'ui', label: 'circle-arrow-up' }],
  ['download', { family: 'ui', label: 'download' }],
  ['activity', { family: 'ui', label: 'chart-activity' }],
  ['lock', { family: 'ui', label: 'lock' }],
  ['server', { family: 'ui', label: 'server' }],
  ['terminal', { family: 'ui', label: 'terminal' }],
  ['folder', { family: 'ui', label: 'folder' }],
  ['folder-search', { family: 'ui', label: 'folder-search' }],
  ['bookmark', { family: 'ui', label: 'bookmark' }],
  ['moon', { family: 'ui', label: 'moon' }],
  ['log-out', { family: 'ui', label: 'exit-door' }],
  ['search', { family: 'ui', label: 'magnifier' }],
  ['sliders', { family: 'ui', label: 'sliders' }],
  ['window', { family: 'ui', label: 'window' }],
  ['camera', { family: 'ui', label: 'camera' }],
  ['arrow-down', { family: 'ui', label: 'arrow-down' }],
  ['arrow-up', { family: 'ui', label: 'arrow-up' }],
  ['arrow-left', { family: 'ui', label: 'arrow-left' }],
  ['arrow-right', { family: 'ui', label: 'arrow-right' }],
  ['minimize', { family: 'ui', label: 'caret-minimize-diagonal' }],
  ['maximize', { family: 'ui', label: 'caret-maximize-diagonal' }],
  ['eye-off', { family: 'ui', label: 'eye-slash' }],

  // Additional semantic icons across Meridian, Settings, Portals & Bridges
  ['external-link', { family: 'ui', label: 'external-link' }],
  ['check', { family: 'ui', label: 'check' }],
  ['check-circle', { family: 'ui', label: 'circle-check' }],
  ['x-circle', { family: 'ui', label: 'circle-xmark' }],
  ['help-circle', { family: 'ui', label: 'circle-question' }],
  ['minus', { family: 'ui', label: 'minus' }],
  ['code', { family: 'ui', label: 'code' }],
  ['bot', { family: 'ui', label: 'robot' }],
  ['layout', { family: 'ui', label: 'window-layout' }],
  ['zap', { family: 'ui', label: 'bolt' }],
  ['clock', { family: 'ui', label: 'clock' }],
  ['calendar', { family: 'ui', label: 'calendar-days' }],
  ['key', { family: 'ui', label: 'key' }],
  ['alert-triangle', { family: 'ui', label: 'triangle-warning' }],
  ['shield', { family: 'ui', label: 'shield' }],
  ['play', { family: 'ui', label: 'media-play' }],
  ['pause', { family: 'ui', label: 'media-pause' }],
  ['square', { family: 'ui', label: 'media-stop' }],
  ['edit', { family: 'ui', label: 'pen' }],
  ['volume-2', { family: 'ui', label: 'volume-up' }],
  ['wifi', { family: 'ui', label: 'wifi' }],
  ['bluetooth', { family: 'core', label: 'bluetooth' }],
  ['bell', { family: 'ui', label: 'bell' }],
  ['battery', { family: 'ui', label: 'battery' }],
  ['display', { family: 'ui', label: 'monitor' }],
  ['hard-drive', { family: 'ui', label: 'hard-drive' }],
  ['fingerprint', { family: 'ui', label: 'fingerprint' }],
  ['mouse', { family: 'ui', label: 'mouse' }],
  ['cursor', { family: 'ui', label: 'cursor-default' }],
  ['printer', { family: 'ui', label: 'print' }],
  ['share', { family: 'ui', label: 'share-right' }],
  ['compass', { family: 'ui', label: 'compass' }],
  ['book', { family: 'ui', label: 'book' }],
  ['heart', { family: 'ui', label: 'heart' }],
  ['circle', { family: 'ui', label: 'shape-circle' }],
  ['flask', { family: 'ui', label: 'flask' }],
  ['upload', { family: 'ui', label: 'upload' }],
  ['users', { family: 'ui', label: 'users' }],
  ['mail', { family: 'ui', label: 'envelope' }],
  ['coffee', { family: 'ui', label: 'coffee' }],
  ['music', { family: 'ui', label: 'music' }],
  ['plug', { family: 'ui', label: 'plug' }],
  ['dots', { family: 'ui', label: 'dots' }],
  ['cpu', { family: 'ui', label: 'microchip' }],
  ['command', { family: 'ui', label: 'command' }],
  ['chart-bar', { family: 'ui', label: 'chart-bar' }],
  ['github', { family: 'social-media', label: 'github' }],
  ['accessibility', { family: 'ui', label: 'accessibility' }],
  ['hourglass', { family: 'ui', label: 'hourglass' }],
  ['radio', { family: 'ui', label: 'radio' }],
  ['laptop', { family: 'ui', label: 'laptop' }],
  ['note', { family: 'ui', label: 'note' }],
  ['dock', { family: 'ui', label: 'desktop-dock' }],
  ['rocket', { family: 'ui', label: 'rocket' }],
  ['grid', { family: 'ui', label: 'grid' }],
  ['square-terminal', { family: 'ui', label: 'square-terminal' }],
  ['arrow-up-right', { family: 'ui', label: 'arrow-up-right' }],
  ['stars', { family: 'ui', label: 'stars' }],
];

function normalizeInnerSvg(rawSvg, { isGlyph = false }) {
  let body = rawSvg.trim();
  // Strip outer <svg ...>...</svg> if present
  body = body
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '')
    .trim();
  // Convert Nucleo's `data-stroke="none"` into explicit `stroke="none"` so filled
  // dots/shapes never inherit the host <svg>'s `stroke="currentColor"`.
  body = body.replace(/\s+data-stroke="none"/g, ' stroke="none"');
  // Remove data-color / data-cap markers
  body = body.replace(/\s+data-color="[^"]*"/g, '');
  body = body.replace(/\s+data-cap="[^"]*"/g, '');
  // Normalize CSS var stroke-width and linecap/linejoin so host <svg> controls them uniformly
  body = body.replace(/\s+stroke-width="var\(--nucleo-stroke-width,\s*[\d.]+\)"/g, '');
  body = body.replace(/\s+stroke-linecap="var\(--nucleo-stroke-linecap[^"]*\)"/g, '');
  body = body.replace(/\s+stroke-linejoin="var\(--nucleo-stroke-linejoin[^"]*\)"/g, '');
  if (!isGlyph) {
    // Let parent <svg stroke-width="..."> govern uniform stroke weight across outline icons
    body = body.replace(/\s+stroke-width="[\d.]+"/g, '');
  }
  // Normalize explicit dark fills on social-media brand marks to currentColor
  if (isGlyph) {
    body = body.replace(/fill="#(?:212121|000000|000)"/gi, 'fill="currentColor"');
    if (!/fill=/.test(body)) {
      body = body.replace(
        /<(path|circle|rect|polygon|ellipse)\b/g,
        '<$1 fill="currentColor" stroke="none"',
      );
    }
  }
  // Ensure any filled-only element without an explicit stroke attribute gets stroke="none"
  // so it never inherits stroke="currentColor" from the wrapper <svg>.
  body = body.replace(/<(path|circle|rect|polygon|ellipse)\b([^>]*)>/g, (match, tag, attrs) => {
    const hasFill = /\bfill="(?!none")[^"]+"/i.test(attrs);
    const hasStroke = /\bstroke="/i.test(attrs);
    if (hasFill && !hasStroke) {
      return `<${tag}${attrs} stroke="none">`;
    }
    return match;
  });
  return body.replace(/\s{2,}/g, ' ').trim();
}

const dataEntries = [];
const viewBoxEntries = [];
const missing = [];

for (const [key, spec] of ICON_MAP) {
  let icon;
  let viewBox = '0 0 18 18';
  let isGlyph = false;

  if (spec.family === 'ui') {
    icon = uiOutline18.get(spec.label);
    viewBox = '0 0 18 18';
  } else if (spec.family === 'core') {
    icon = coreOutline24.get(spec.label);
    viewBox = '0 0 24 24';
  } else if (spec.family === 'social-media') {
    icon = socialGlyph.get(spec.label);
    viewBox = '0 0 32 32';
    isGlyph = true;
  }

  if (!icon) {
    missing.push(`${key} (${spec.family}:${spec.label})`);
    continue;
  }

  const normalized = normalizeInnerSvg(icon.svg, { isGlyph });
  const escaped = normalized.replace(/`/g, '\\`').replace(/\$/g, '\\$');
  const quotedKey = /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key) ? key : `'${key}'`;
  dataEntries.push(`  ${quotedKey}: \`${escaped}\`,`);
  if (viewBox !== '0 0 18 18') {
    viewBoxEntries.push(`  ${quotedKey}: '${viewBox}',`);
  }
}

if (missing.length > 0) {
  console.error('Missing Nucleo icons:', missing);
  process.exit(1);
}

const output = `// Generated from locally installed Nucleo icon packs via scripts/sync-nucleo-sdk-icons.mjs.
// Primary family: Nucleo UI (18px outline, stroke 1.5, round caps/joins).

export const DEFAULT_ICON_VIEWBOX = '0 0 18 18';

export const ICON_VIEWBOXES: Record<string, string> = {
${viewBoxEntries.join('\n')}
};

export const ICON_DATA: Record<string, string> = {
${dataEntries.join('\n')}
};

export const ICON_NAMES: readonly string[] = Object.keys(ICON_DATA);
`;

writeFileSync(outFile, output, 'utf8');
console.log(`Synced ${dataEntries.length} Nucleo icons to ${outFile}`);
