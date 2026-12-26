#!/usr/bin/env node
/**
 * Stage default first-party Tier 2 extensions (.asyar packages) into
 * `meridian-launcher/src-tauri/resources/default-extensions/` for bundling.
 *
 * Looks for the sibling `asyar-extensions` repository (or `ASYAR_EXTENSIONS_DIR`).
 * When the repository is absent (e.g. standalone PR CI), exits 0 without failing
 * unless `--require` is passed.
 *
 * Usage:
 *   node scripts/stage-default-extensions.mjs [--build] [--require]
 */
import { execFileSync } from 'child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { dirname, resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const launcherDir = resolve(root, 'meridian-launcher');
const sdkDir = resolve(root, 'meridian-sdk');
const stagingDir = resolve(launcherDir, 'src-tauri', 'resources', 'default-extensions');
const zipLibPath = resolve(sdkDir, 'dist', 'cli', 'lib', 'zip.js');

const DEFAULT_EXTENSION_DIRS = [
  'clipboard-history',
  'notes',
  'window-layouts',
  'snippets',
  'portals',
  'raycast-import',
  'scripts',
  'url-opener',
  'usage-stats',
  'create-extension',
];

const args = new Set(process.argv.slice(2));
const shouldBuild = args.has('--build');
const requireRepo = args.has('--require');

const meridianExtensionsRepo = resolve(root, '..', 'meridian-extensions');
const extensionsRepo = process.env.ASYAR_EXTENSIONS_DIR
  ? resolve(process.env.ASYAR_EXTENSIONS_DIR)
  : existsSync(meridianExtensionsRepo)
    ? meridianExtensionsRepo
    : resolve(root, '..', 'asyar-extensions');

if (!existsSync(extensionsRepo)) {
  const msg = `asyar-extensions repo not found at ${extensionsRepo}; skipping default-extensions staging.`;
  if (requireRepo) {
    console.error(`✗ ${msg}`);
    process.exit(1);
  }
  console.log(`ℹ ${msg}`);
  process.exit(0);
}

if (!existsSync(zipLibPath)) {
  console.error(
    `✗ meridian-sdk CLI lib not found at ${zipLibPath}. Run \`pnpm --dir meridian-sdk run build:all\` first.`,
  );
  process.exit(1);
}

const { packageExtension } = await import(pathToFileURL(zipLibPath).href);

if (existsSync(stagingDir)) {
  for (const entry of readdirSync(stagingDir)) {
    if (entry.endsWith('.asyar') || entry.endsWith('.meridian')) {
      rmSync(resolve(stagingDir, entry), { force: true });
    }
  }
}
mkdirSync(stagingDir, { recursive: true });

function createSdkShim(shimDir) {
  mkdirSync(shimDir, { recursive: true });
  const sdkPkg = JSON.parse(readFileSync(resolve(sdkDir, 'package.json'), 'utf-8'));
  sdkPkg.name = 'asyar-sdk';
  if (sdkPkg.scripts) {
    delete sdkPkg.scripts.prepare;
  }
  writeFileSync(resolve(shimDir, 'package.json'), JSON.stringify(sdkPkg, null, 2) + '\n');
  for (const sub of ['dist', 'src']) {
    const srcPath = resolve(sdkDir, sub);
    if (existsSync(srcPath)) {
      cpSync(srcPath, resolve(shimDir, sub), { recursive: true, dereference: true });
    }
  }
}

let workExtensionsRoot = extensionsRepo;
let tempWorkDir = null;

try {
  const needsAnyBuild =
    shouldBuild ||
    DEFAULT_EXTENSION_DIRS.some(
      (name) => !existsSync(resolve(extensionsRepo, 'extensions', name, 'dist')),
    );

  if (needsAnyBuild) {
    tempWorkDir = mkdtempSync(resolve(tmpdir(), 'meridian-default-exts-'));
    const shimDir = resolve(tempWorkDir, 'asyar-sdk-shim');
    createSdkShim(shimDir);

    const tempRepo = resolve(tempWorkDir, 'repo');
    mkdirSync(resolve(tempRepo, 'extensions'), { recursive: true });
    for (const file of ['package.json', 'pnpm-workspace.yaml']) {
      const srcFile = resolve(extensionsRepo, file);
      if (existsSync(srcFile)) {
        copyFileSync(srcFile, resolve(tempRepo, file));
      }
    }
    const wsPath = resolve(tempRepo, 'pnpm-workspace.yaml');
    if (!existsSync(wsPath)) {
      writeFileSync(wsPath, "packages:\n  - 'extensions/*'\n\nallowBuilds:\n  esbuild: true\n");
    }

    for (const name of DEFAULT_EXTENSION_DIRS) {
      const srcExt = resolve(extensionsRepo, 'extensions', name);
      if (!existsSync(srcExt)) {
        if (requireRepo) {
          console.error(`✗ Missing required default extension directory: ${srcExt}`);
          process.exit(1);
        }
        continue;
      }
      cpSync(srcExt, resolve(tempRepo, 'extensions', name), {
        recursive: true,
        filter: (src) => !src.includes('/node_modules') && !src.includes('\\node_modules'),
      });
    }

    const rootPkgPath = resolve(tempRepo, 'package.json');
    const rootPkg = JSON.parse(readFileSync(rootPkgPath, 'utf-8'));
    rootPkg.pnpm = {
      ...(rootPkg.pnpm || {}),
      overrides: {
        ...((rootPkg.pnpm && rootPkg.pnpm.overrides) || {}),
        'asyar-sdk': `file:${shimDir}`,
      },
    };
    writeFileSync(rootPkgPath, JSON.stringify(rootPkg, null, 2) + '\n');

    console.log('Installing dependencies for default Tier 2 extensions...');
    execFileSync('pnpm', ['install', '--no-frozen-lockfile'], {
      cwd: tempRepo,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    workExtensionsRoot = tempRepo;
  }

  let stagedCount = 0;
  for (const name of DEFAULT_EXTENSION_DIRS) {
    const extDir = resolve(workExtensionsRoot, 'extensions', name);
    if (!existsSync(extDir)) {
      if (requireRepo) {
        console.error(`✗ Missing required default extension directory: ${extDir}`);
        process.exit(1);
      }
      console.warn(`⚠ Skipping missing default extension directory: ${extDir}`);
      continue;
    }

    const distDir = resolve(extDir, 'dist');
    if (shouldBuild || !existsSync(distDir)) {
      console.log(`Building ${name}...`);
      execFileSync('pnpm', ['build'], {
        cwd: extDir,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
    }

    const manifest = JSON.parse(readFileSync(resolve(extDir, 'manifest.json'), 'utf-8'));
    const isTheme = manifest.type === 'theme';
    const result = packageExtension(extDir, manifest.id, manifest.version, isTheme);
    const destPath = resolve(stagingDir, `${manifest.id}-${manifest.version}.asyar`);
    try {
      copyFileSync(result.zipPath, destPath);
    } finally {
      rmSync(result.zipPath, { force: true });
    }
    console.log(`✓ Staged ${manifest.id}-${manifest.version}.asyar (${result.sizeBytes} bytes)`);
    stagedCount += 1;
  }

  if (requireRepo && stagedCount === 0) {
    console.error('✗ No default extensions were staged.');
    process.exit(1);
  }

  console.log(`✓ Staged ${stagedCount} default extension package(s) in ${stagingDir}`);
} finally {
  if (tempWorkDir) {
    rmSync(tempWorkDir, { recursive: true, force: true });
  }
}
