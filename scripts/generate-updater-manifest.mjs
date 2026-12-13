#!/usr/bin/env node
/**
 * Generate Tauri v2 updater `latest.json` from release artifacts and `.sig` files.
 *
 * Works both with GitHub Actions `download-artifact` layout (`macos-arm64-artifacts/`,
 * `macos-x64-artifacts/`, `windows-artifacts/`, `windows-arm64-artifacts/`,
 * `linux-amd64-artifacts/`, `linux-arm64-artifacts/`) and with a flat local release
 * directory (`release-artifacts/v0.1.2-5/`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CI_SUBDIR_RULES = [
  { target: 'darwin-aarch64', subdir: 'macos-arm64-artifacts', suffix: '.app.tar.gz' },
  { target: 'darwin-x86_64', subdir: 'macos-x64-artifacts', suffix: '.app.tar.gz' },
  { target: 'windows-x86_64', subdir: 'windows-artifacts', suffix: '.msi' },
  { target: 'windows-aarch64', subdir: 'windows-arm64-artifacts', suffix: '.msi' },
  { target: 'linux-x86_64', subdir: 'linux-amd64-artifacts', suffix: '.AppImage' },
  { target: 'linux-aarch64', subdir: 'linux-arm64-artifacts', suffix: '.AppImage' },
];

const FLAT_FILENAME_RULES = [
  { target: 'darwin-aarch64', match: /(?:_|-)(?:arm64|aarch64)\.app\.tar\.gz$/i },
  { target: 'darwin-x86_64', match: /(?:_|-)(?:x64|x86_64)\.app\.tar\.gz$/i },
  { target: 'windows-aarch64', match: /(?:_|-)(?:arm64|aarch64).*\.(?:msi|nsis\.zip|exe)$/i },
  { target: 'windows-x86_64', match: /(?:_|-)(?:x64|x86_64).*\.(?:msi|nsis\.zip|exe)$/i },
  { target: 'linux-aarch64', match: /(?:_|-)(?:arm64|aarch64)\.AppImage$/i },
  { target: 'linux-x86_64', match: /(?:_|-)(?:amd64|x86_64|x64)\.AppImage$/i },
];

function walkFiles(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (st.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

function readSignatureFor(bundlePath) {
  const sigPath = `${bundlePath}.sig`;
  if (!existsSync(sigPath)) {
    throw new Error(`Missing signature file for updater bundle: ${sigPath}`);
  }
  const sig = readFileSync(sigPath, 'utf8').trim();
  if (!sig) {
    throw new Error(`Signature file is empty: ${sigPath}`);
  }
  return sig;
}

/**
 * Build a Tauri v2 `latest.json` object from built artifacts + `.sig` files.
 *
 * @param {object} options
 * @param {string} options.artifactsDir Root directory containing built release artifacts.
 * @param {string} options.repo GitHub `owner/repo` slug (e.g. `anuragdeshpande/meridian`).
 * @param {string} options.tag Release git tag (e.g. `v0.1.2-5`).
 * @param {string} [options.version] Optional semver version; defaults to `tag` without leading `v`.
 * @param {string} [options.notes] Release notes markdown text.
 * @param {string} [options.pubDate] ISO-8601 UTC publish timestamp; defaults to now.
 */
export function generateUpdaterManifest({
  artifactsDir,
  repo,
  tag,
  version,
  notes = '',
  pubDate = new Date().toISOString(),
}) {
  if (!artifactsDir) throw new Error('artifactsDir is required');
  if (!repo) throw new Error('repo is required');
  if (!tag) throw new Error('tag is required');

  const resolvedVersion = version || (tag.startsWith('v') ? tag.slice(1) : tag);
  const baseUrl = `https://github.com/${repo}/releases/download/${tag}`;
  const platforms = {};

  // 1. Prefer deterministic per-platform CI artifact folders when present
  for (const rule of CI_SUBDIR_RULES) {
    const subPath = join(artifactsDir, rule.subdir);
    if (!existsSync(subPath)) continue;
    const match = walkFiles(subPath).find((file) => file.endsWith(rule.suffix));
    if (!match) continue;
    const fileName = basename(match);
    platforms[rule.target] = {
      url: `${baseUrl}/${encodeURIComponent(fileName)}`,
      signature: readSignatureFor(match),
    };
  }

  // 2. Fallback to filename matching for flat / custom layouts
  const allFiles = walkFiles(artifactsDir);
  for (const rule of FLAT_FILENAME_RULES) {
    if (platforms[rule.target]) continue;
    const match = allFiles.find((file) => rule.match.test(basename(file)));
    if (!match) continue;
    const fileName = basename(match);
    platforms[rule.target] = {
      url: `${baseUrl}/${encodeURIComponent(fileName)}`,
      signature: readSignatureFor(match),
    };
  }

  if (Object.keys(platforms).length === 0) {
    throw new Error(`No updater bundles found in ${artifactsDir}`);
  }

  return {
    version: resolvedVersion,
    notes,
    pub_date: pubDate,
    platforms,
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const name = key.slice(2);
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) {
      throw new Error(`Missing value for flag --${name}`);
    }
    args[name] = val;
    i++;
  }
  return args;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseCliArgs(process.argv.slice(2));
  const artifactsDir = resolve(args['artifacts-dir'] || 'artifacts');
  const repo = args.repo;
  const tag = args.tag;
  const version = args.version;
  const output = resolve(args.output || join(artifactsDir, 'latest.json'));

  let notes = args.notes || '';
  if (!notes && args['notes-file'] && existsSync(args['notes-file'])) {
    notes = readFileSync(args['notes-file'], 'utf8');
  }
  if (!notes) {
    notes = `Release ${tag}`;
  }

  const manifest = generateUpdaterManifest({
    artifactsDir,
    repo,
    tag,
    version,
    notes,
    pubDate: args['pub-date'] || new Date().toISOString(),
  });

  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `Generated updater manifest at ${output} (${Object.keys(manifest.platforms).length} platform(s): ${Object.keys(manifest.platforms).join(', ')})`,
  );
}
