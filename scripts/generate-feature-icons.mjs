#!/usr/bin/env node
/**
 * Generates uniform 512x512 HSV/HSB hue-arc squircle icons with centered white
 * Nucleo `core` 32px hero glyphs (~55% optical bounds) for all Tier-1 built-in
 * features and (with `--extensions-dir <path>`) all Tier-2 default extensions.
 *
 * Rasterizes every SVG to transparent PNG via headless Google Chrome so
 * `<feDropShadow>` filters render faithfully (unlike macOS `sips`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const nucleoCorePath = resolve(homedir(), '.nucleo/skills/core/icons.json');
const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function parseExtensionsDir(argv) {
  const idx = argv.indexOf('--extensions-dir');
  if (idx !== -1 && argv[idx + 1]) return resolve(argv[idx + 1]);
  return null;
}

const extensionsDir = parseExtensionsDir(process.argv.slice(2));
const onlyExtensions = process.argv.includes('--only-extensions');

const coreRaw = JSON.parse(readFileSync(nucleoCorePath, 'utf8')).icons;
const coreGlyph32 = new Map();
for (const icon of coreRaw) {
  if ((icon.fills ?? []).includes('glyph') && (icon.sizes ?? []).includes('32px')) {
    coreGlyph32.set(icon.label, icon);
  }
}

function hexToHSB(hex) {
  const cleaned = hex.trim().replace(/^#/, '');
  const val = parseInt(cleaned, 16);
  const r = ((val >> 16) & 0xff) / 255;
  const g = ((val >> 8) & 0xff) / 255;
  const b = (val & 0xff) / 255;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const delta = maxC - minC;
  let h = 0;
  if (delta > 0) {
    if (maxC === r) h = 60 * (((g - b) / delta) % 6);
    else if (maxC === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
    if (h < 0) h += 360;
  }
  return { h, s: maxC === 0 ? 0 : delta / maxC, b: maxC };
}

function hsbToHex(h, s, b) {
  const hue = ((h % 360) + 360) % 360;
  const c = b * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = b - c;
  let rp = 0,
    gp = 0,
    bp = 0;
  if (hue < 60) [rp, gp, bp] = [c, x, 0];
  else if (hue < 120) [rp, gp, bp] = [x, c, 0];
  else if (hue < 180) [rp, gp, bp] = [0, c, x];
  else if (hue < 240) [rp, gp, bp] = [0, x, c];
  else if (hue < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  const toByte = (v) =>
    Math.round(Math.min(1, Math.max(0, v + m)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rp)}${toByte(gp)}${toByte(bp)}`.toUpperCase();
}

/** 5-stop shortest-arc HSV/HSB hue-arc stops (matches Archipelago StorePrototypeCatalog). */
function hueArcHexStops(hexA, hexB, intermediateStops = 3) {
  const a = hexToHSB(hexA);
  const b = hexToHSB(hexB);
  let deltaH = b.h - a.h;
  if (deltaH > 180) deltaH -= 360;
  if (deltaH <= -180) deltaH += 360;
  const total = intermediateStops + 1;
  const stops = [];
  for (let i = 0; i <= total; i++) {
    const t = i / total;
    stops.push(hsbToHex(a.h + deltaH * t, a.s + (b.s - a.s) * t, a.b + (b.b - a.b) * t));
  }
  return stops;
}

function normalizeCoreGlyph(rawSvg) {
  let body = rawSvg
    .trim()
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '')
    .trim();
  // Two-tone depth: primary shapes pure white, secondary `data-color="color-2"` softly translucent white
  body = body.replace(/<(path|circle|rect|polygon|ellipse)\b([^>]*)>/g, (_m, tag, attrs) => {
    const isColor2 = /data-color="color-2"/.test(attrs);
    let cleaned = attrs
      .replace(/\s+data-color="[^"]*"/g, '')
      .replace(/\s+data-cap="[^"]*"/g, '')
      .replace(/\s+fill="currentColor"/gi, '')
      .replace(/\s+stroke="currentColor"/gi, '');
    const isStrokeOnly = /\bfill="none"/i.test(cleaned);
    if (isStrokeOnly) {
      cleaned += ` stroke="#FFFFFF"${isColor2 ? ' stroke-opacity="0.82"' : ''}`;
    } else {
      cleaned += ` fill="#FFFFFF"${isColor2 ? ' fill-opacity="0.82"' : ''}`;
    }
    return `<${tag}${cleaned}>`;
  });
  return body;
}

function buildSquircleSvg({ id, from, to, glyphLabel }) {
  const icon = coreGlyph32.get(glyphLabel);
  if (!icon) {
    throw new Error(`Missing Nucleo core 32px glyph: "${glyphLabel}" (for ${id})`);
  }
  const stops = hueArcHexStops(from, to, 3);
  const stopMarkup = stops
    .map(
      (color, i) =>
        `      <stop offset="${(i / (stops.length - 1)) * 100}%" stop-color="${color}" />`,
    )
    .join('\n');

  // Uniform ~55.4% optical coverage inside the 448x448 squircle: 248px target / 32px glyph = 7.75 scale.
  // Offset centers 248x248 inside [32..480, 32..480] (center 256, 256 -> origin 132, 132).
  const targetSize = 248;
  const scale = (targetSize / 32).toFixed(4);
  const origin = (256 - targetSize / 2).toFixed(1);
  const inner = normalizeCoreGlyph(icon.svg);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="32 32 448 448">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
${stopMarkup}
    </linearGradient>
    <linearGradient id="specularRim" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.38" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0.14" />
    </linearGradient>
    <filter id="glyphShadow" filterUnits="userSpaceOnUse" x="32" y="32" width="448" height="448">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#0F172A" flood-opacity="0.28" />
    </filter>
  </defs>
  <rect x="32" y="32" width="448" height="448" rx="104" fill="url(#bg)" />
  <rect x="33" y="33" width="446" height="446" rx="103" fill="none" stroke="url(#specularRim)" stroke-width="2" />
  <g filter="url(#glyphShadow)">
    <g transform="translate(${origin} ${origin}) scale(${scale})">
      ${inner}
    </g>
  </g>
</svg>
`;
}

// 18 Tier-1 Built-In Feature squircle assets (every pair travels along a clean HSV hue arc)
const BUILTIN_SPECS = [
  {
    id: 'agents',
    rel: 'meridian-launcher/src/built-in-features/agents/assets/icon',
    from: '#7C3AED',
    to: '#C026D3',
    glyphLabel: 'sparkle',
  },
  {
    id: 'ask-ai',
    rel: 'meridian-launcher/src/built-in-features/agents/assets/ask-ai',
    from: '#6366F1',
    to: '#A855F7',
    glyphLabel: 'chat-bot',
  },
  {
    id: 'archipelago-bridge',
    rel: 'meridian-launcher/src/built-in-features/archipelago-bridge/assets/icon',
    from: '#3B82F6',
    to: '#06B6D4',
    glyphLabel: 'nodes-2',
  },
  {
    id: 'calculator',
    rel: 'meridian-launcher/src/built-in-features/calculator/assets/icon',
    from: '#F97316',
    to: '#F59E0B',
    glyphLabel: 'calculator',
  },
  {
    id: 'feedback',
    rel: 'meridian-launcher/src/built-in-features/feedback/assets/icon',
    from: '#F43F5E',
    to: '#EC4899',
    glyphLabel: 'msg-content',
  },
  {
    id: 'file-search',
    rel: 'meridian-launcher/src/built-in-features/file-search/assets/icon',
    from: '#F59E0B',
    to: '#EAB308',
    glyphLabel: 'folder-search',
  },
  {
    id: 'help',
    rel: 'meridian-launcher/src/built-in-features/help/assets/icon',
    from: '#0EA5E9',
    to: '#2563EB',
    glyphLabel: 'circle-question',
  },
  {
    id: 'mcp',
    rel: 'meridian-launcher/src/built-in-features/mcp/assets/icon',
    from: '#4F46E5',
    to: '#7C3AED',
    glyphLabel: 'plug',
  },
  {
    id: 'quit',
    rel: 'meridian-launcher/src/built-in-features/quit/assets/icon',
    from: '#EF4444',
    to: '#F43F5E',
    glyphLabel: 'power-off',
  },
  {
    id: 'runs',
    rel: 'meridian-launcher/src/built-in-features/runs/assets/icon',
    from: '#0D9488',
    to: '#06B6D4',
    glyphLabel: 'square-activity-chart',
  },
  {
    id: 'settings',
    rel: 'meridian-launcher/src/built-in-features/settings/assets/icon',
    from: '#475569',
    to: '#334155',
    glyphLabel: 'gear',
  },
  {
    id: 'shortcuts',
    rel: 'meridian-launcher/src/built-in-features/shortcuts/assets/icon',
    from: '#4338CA',
    to: '#6366F1',
    glyphLabel: 'command',
  },
  {
    id: 'store',
    rel: 'meridian-launcher/src/built-in-features/store/assets/icon',
    from: '#2563EB',
    to: '#3B82F6',
    glyphLabel: 'bag-shopping',
  },
  {
    id: 'system',
    rel: 'meridian-launcher/src/built-in-features/system/assets/icon',
    from: '#334155',
    to: '#1E293B',
    glyphLabel: 'monitor',
  },
  {
    id: 'system-settings',
    rel: 'meridian-launcher/src/built-in-features/system-settings/assets/icon',
    from: '#64748B',
    to: '#475569',
    glyphLabel: 'sliders-2',
  },
  {
    id: 'walkthrough',
    rel: 'meridian-launcher/src/built-in-features/walkthrough/assets/icon',
    from: '#8B5CF6',
    to: '#6366F1',
    glyphLabel: 'compass',
  },
  {
    id: 'beyond',
    rel: 'meridian-launcher/src/built-in-features/walkthrough/assets/beyond',
    from: '#EC4899',
    to: '#8B5CF6',
    glyphLabel: 'rocket',
  },
  {
    id: 'widgets',
    rel: 'meridian-launcher/src/built-in-features/widgets/assets/icon',
    from: '#14B8A6',
    to: '#0EA5E9',
    glyphLabel: 'square-layout-grid',
  },
];

// 16 Tier-2 Default Extension squircle assets (relative to extensionsDir)
const EXTENSION_SPECS = [
  {
    id: 'clipboard-history',
    rel: 'extensions/clipboard-history/assets/icon',
    from: '#0D9488',
    to: '#10B981',
    glyphLabel: 'clipboard-content',
  },
  {
    id: 'create-extension',
    rel: 'extensions/create-extension/assets/icon',
    from: '#1E40AF',
    to: '#3B82F6',
    glyphLabel: 'puzzle-piece',
  },
  {
    id: 'build-ai',
    rel: 'extensions/create-extension/assets/build-ai',
    from: '#059669',
    to: '#14B8A6',
    glyphLabel: 'wand-sparkle',
  },
  {
    id: 'notes',
    rel: 'extensions/notes/assets/icon',
    from: '#E11D48',
    to: '#F97316',
    glyphLabel: 'note',
  },
  {
    id: 'quick-note',
    rel: 'extensions/notes/assets/quick-note',
    from: '#D97706',
    to: '#F59E0B',
    glyphLabel: 'file-pen',
  },
  {
    id: 'sticky-note',
    rel: 'extensions/notes/assets/sticky-note',
    from: '#CA8A04',
    to: '#EAB308',
    glyphLabel: 'bookmark',
  },
  {
    id: 'append-today',
    rel: 'extensions/notes/assets/append-today',
    from: '#EA580C',
    to: '#F59E0B',
    glyphLabel: 'calendar-plus',
  },
  {
    id: 'portals',
    rel: 'extensions/portals/assets/icon',
    from: '#06B6D4',
    to: '#3B82F6',
    glyphLabel: 'link',
  },
  {
    id: 'raycast-import',
    rel: 'extensions/raycast-import/assets/icon',
    from: '#DC2626',
    to: '#EA580C',
    glyphLabel: 'inbox-arrow-down',
  },
  {
    id: 'scripts',
    rel: 'extensions/scripts/assets/icon',
    from: '#047857',
    to: '#0D9488',
    glyphLabel: 'code-editor',
  },
  {
    id: 'snippets',
    rel: 'extensions/snippets/assets/icon',
    from: '#9333EA',
    to: '#D946EF',
    glyphLabel: 'code',
  },
  {
    id: 'url-opener',
    rel: 'extensions/url-opener/assets/icon',
    from: '#0284C7',
    to: '#06B6D4',
    glyphLabel: 'square-arrow-up-right',
  },
  {
    id: 'usage-stats',
    rel: 'extensions/usage-stats/assets/icon',
    from: '#2563EB',
    to: '#6366F1',
    glyphLabel: 'chart',
  },
  {
    id: 'window-layouts',
    rel: 'extensions/window-layouts/assets/icon',
    from: '#4F46E5',
    to: '#3B82F6',
    glyphLabel: 'window',
  },
  {
    id: 'manage-layouts',
    rel: 'extensions/window-layouts/assets/manage-layouts',
    from: '#0284C7',
    to: '#2563EB',
    glyphLabel: 'layout-left',
  },
  {
    id: 'switch-windows',
    rel: 'extensions/window-layouts/assets/switch-windows',
    from: '#0369A1',
    to: '#0EA5E9',
    glyphLabel: 'arrows-opposite-direction-x-2',
  },
];

function rasterizeSvgToPng(svgPath, pngPath, tempDir) {
  const htmlPath = join(tempDir, 'render.html');
  const profileDir = join(tempDir, 'chrome-profile');
  mkdirSync(profileDir, { recursive: true });
  const svgMarkup = readFileSync(svgPath, 'utf8');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:512px;height:512px;background:transparent;overflow:hidden;}
    svg{display:block;width:512px;height:512px;}
  </style></head><body>${svgMarkup}</body></html>`;
  writeFileSync(htmlPath, html, 'utf8');

  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-sandbox',
    '--no-first-run',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-crash-reporter',
    '--disable-dev-shm-usage',
    `--user-data-dir=${profileDir}`,
    '--default-background-color=00000000',
    '--force-device-scale-factor=1',
    '--window-size=512,512',
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ];
  try {
    execFileSync(CHROME_BIN, args, { stdio: 'ignore' });
  } catch {
    execFileSync(CHROME_BIN, args, { stdio: 'ignore' });
  }
}

const jobs = [];
if (!onlyExtensions) {
  for (const spec of BUILTIN_SPECS) {
    jobs.push({ ...spec, basePath: resolve(root, spec.rel) });
  }
}
if (extensionsDir && existsSync(extensionsDir)) {
  for (const spec of EXTENSION_SPECS) {
    jobs.push({ ...spec, basePath: resolve(extensionsDir, spec.rel) });
  }
}

if (!existsSync(CHROME_BIN)) {
  throw new Error(`Headless Google Chrome not found at ${CHROME_BIN}`);
}

const tempDir = mkdtempSync(join(tmpdir(), 'meridian-icon-raster-'));
try {
  for (const job of jobs) {
    const svgPath = `${job.basePath}.svg`;
    const pngPath = `${job.basePath}.png`;
    mkdirSync(dirname(svgPath), { recursive: true });
    writeFileSync(svgPath, buildSquircleSvg(job), 'utf8');
    rasterizeSvgToPng(svgPath, pngPath, tempDir);
    console.log(`✓ ${job.id} (${job.glyphLabel}) -> ${pngPath}`);
  }
  console.log(`\nGenerated and rasterized ${jobs.length} uniform squircle icon(s).`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
