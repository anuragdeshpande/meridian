#!/usr/bin/env node
/**
 * Local macOS release packager for Meridian fork (`anuragdeshpande/meridian`).
 *
 * Builds the signed (local Apple Development cert or `--unsigned` ad-hoc) `.app` + `.dmg`,
 * generates the Tauri updater bundle (`.app.tar.gz` + `.app.tar.gz.sig`) signed with
 * `~/.tauri/meridian-updater.key`, writes `latest.json`, and optionally publishes to GitHub
 * Releases (`--publish`).
 */
import { execFileSync, execSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateUpdaterManifest } from './generate-updater-manifest.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const launcherDir = resolve(root, 'meridian-launcher');
const tauriDir = resolve(launcherDir, 'src-tauri');

function parseArgs(argv) {
  let unsigned = false;
  let publish = false;
  let skipNotarize = false;
  let identity = null;
  let repo = 'anuragdeshpande/meridian';
  let tag = null;
  let notes = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--unsigned') {
      unsigned = true;
    } else if (arg === '--publish') {
      publish = true;
    } else if (arg === '--skip-notarize') {
      skipNotarize = true;
    } else if (arg === '--identity') {
      identity = argv[++i];
    } else if (arg === '--repo') {
      repo = argv[++i];
    } else if (arg === '--tag') {
      tag = argv[++i];
    } else if (arg === '--notes') {
      notes = argv[++i];
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(64);
    }
  }
  return { unsigned, publish, skipNotarize, identity, repo, tag, notes };
}

function detectLocalSigningIdentity() {
  try {
    const out = execSync('security find-identity -v -p codesigning', { encoding: 'utf8' });
    const identities = [...out.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const developerId = identities.find((id) => id.startsWith('Developer ID Application:'));
    if (developerId) return developerId;
    const appleDev = identities.find((id) => id.startsWith('Apple Development:'));
    return appleDev ?? identities[0] ?? null;
  } catch {
    return null;
  }
}

const opts = parseArgs(process.argv.slice(2));
const tauriConf = JSON.parse(readFileSync(resolve(tauriDir, 'tauri.conf.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(resolve(launcherDir, 'package.json'), 'utf8'));
const version = pkg.version;
const tag = opts.tag || `v${version}`;
const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
const outDir = resolve(root, 'release-artifacts', tag);

const signingKey =
  process.env.TAURI_SIGNING_PRIVATE_KEY ||
  (() => {
    const keyPath = join(homedir(), '.tauri', 'meridian-updater.key');
    if (existsSync(keyPath)) return readFileSync(keyPath, 'utf8');
    return null;
  })();

if (!signingKey) {
  console.error(
    'No Tauri updater signing key found. Set TAURI_SIGNING_PRIVATE_KEY or run `pnpm --dir meridian-launcher tauri signer generate -w ~/.tauri/meridian-updater.key`.',
  );
  process.exit(1);
}

const signingIdentity = opts.unsigned
  ? null
  : opts.identity || process.env.APPLE_SIGNING_IDENTITY || detectLocalSigningIdentity();

console.log(`Packaging ${tauriConf.productName} ${tag} (${arch})`);
console.log(
  `Code signing identity: ${signingIdentity ? signingIdentity : 'unsigned / ad-hoc (no Apple cert)'}`,
);

// 1. Prerequisites
execSync('pnpm --dir meridian-sdk run build:all', { cwd: root, stdio: 'inherit' });
execSync('pnpm --dir meridian-raycast-runtime run build', { cwd: root, stdio: 'inherit' });
execSync('node scripts/stage-default-extensions.mjs --build --require', {
  cwd: root,
  stdio: 'inherit',
});

const sidecarDir = resolve(root, 'meridian-ext-builder');
const sidecarDest = resolve(sidecarDir, 'dist', 'sidecar.js');
let hasBun = false;
try {
  execSync('command -v bun', { stdio: 'ignore' });
  hasBun = true;
} catch {
  hasBun = false;
}
if (existsSync(resolve(sidecarDir, 'package.json')) && (hasBun || !existsSync(sidecarDest))) {
  execSync('bun install && bun run build:js', { cwd: sidecarDir, stdio: 'inherit' });
} else if (existsSync(sidecarDest)) {
  console.log(`Reusing prebuilt ext-builder sidecar at ${sidecarDest} (bun not on PATH)`);
} else {
  const installedSidecar =
    '/Applications/Meridian.app/Contents/Resources/resources/ext-builder/sidecar.js';
  if (existsSync(installedSidecar)) {
    mkdirSync(dirname(sidecarDest), { recursive: true });
    copyFileSync(installedSidecar, sidecarDest);
  }
}

// 2. Build Tauri app + dmg + updater tarball/sig
const buildEnv = {
  ...process.env,
  CI: 'true',
  CARGO_PROFILE_RELEASE_STRIP: 'none',
  TAURI_SIGNING_PRIVATE_KEY: signingKey,
};
delete buildEnv.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
if (signingIdentity) {
  buildEnv.APPLE_SIGNING_IDENTITY = signingIdentity;
} else {
  delete buildEnv.APPLE_SIGNING_IDENTITY;
}

const configOverride = JSON.stringify({
  bundle: {
    createUpdaterArtifacts: true,
    macOS: { signingIdentity },
  },
});

execSync(`pnpm tauri build --bundles app --config '${configOverride}'`, {
  cwd: launcherDir,
  env: buildEnv,
  stdio: 'inherit',
});

// 3. Collect outputs into release-artifacts/<tag>/
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const macBundleDir = resolve(tauriDir, 'target', 'release', 'bundle', 'macos');

for (const entry of readdirSync(macBundleDir)) {
  if (entry.endsWith('.app.tar.gz')) {
    const base = entry.slice(0, -'.app.tar.gz'.length);
    const taggedName = `${base}_${arch}.app.tar.gz`;
    copyFileSync(join(macBundleDir, entry), join(outDir, taggedName));
    copyFileSync(join(macBundleDir, `${entry}.sig`), join(outDir, `${taggedName}.sig`));
  }
}

// Create compressed UDZO .dmg directly from a clean staging directory (avoids HFS+ UDRW mount races).
const dmgArch = arch === 'arm64' ? 'aarch64' : 'x64';
const dmgPath = join(outDir, `${tauriConf.productName}_${version}_${dmgArch}.dmg`);
const stageDir = mkdtempSync(join(tmpdir(), 'meridian-dmg-stage-'));
try {
  const builtAppPath = join(macBundleDir, `${tauriConf.productName}.app`);
  if (signingIdentity) {
    execFileSync('codesign', ['--verify', '--deep', '--strict', builtAppPath], {
      stdio: 'inherit',
    });
  }
  execFileSync('ditto', [builtAppPath, join(stageDir, `${tauriConf.productName}.app`)], {
    stdio: 'inherit',
  });
  symlinkSync('/Applications', join(stageDir, 'Applications'));
  execFileSync(
    'hdiutil',
    [
      'create',
      '-volname',
      tauriConf.productName,
      '-srcfolder',
      stageDir,
      '-ov',
      '-format',
      'UDZO',
      dmgPath,
    ],
    { stdio: 'inherit' },
  );
  if (signingIdentity) {
    execFileSync('codesign', ['--force', '--timestamp', '--sign', signingIdentity, dmgPath], {
      stdio: 'inherit',
    });
    if (signingIdentity.startsWith('Developer ID Application:') && !opts.skipNotarize) {
      const notaryProfile = process.env.ARCHIPELAGO_NOTARY_PROFILE || 'archipelago-notary';
      console.log(`Submitting ${dmgPath} for Apple notarization (profile: ${notaryProfile})...`);
      execFileSync(
        'xcrun',
        ['notarytool', 'submit', dmgPath, '--keychain-profile', notaryProfile, '--wait'],
        { stdio: 'inherit' },
      );
      execFileSync('xcrun', ['stapler', 'staple', dmgPath], { stdio: 'inherit' });
      execFileSync('xcrun', ['stapler', 'validate', dmgPath], { stdio: 'inherit' });
      execFileSync(
        'spctl',
        ['-a', '-t', 'open', '--context', 'context:primary-signature', '-v', dmgPath],
        { stdio: 'inherit' },
      );
    }
  }
} finally {
  rmSync(stageDir, { recursive: true, force: true });
}

const manifest = generateUpdaterManifest({
  artifactsDir: outDir,
  repo: opts.repo,
  tag,
  version,
  notes: opts.notes || `Meridian ${tag} (${arch})`,
});
const manifestPath = join(outDir, 'latest.json');
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`\nRelease artifacts written to ${outDir}:`);
for (const f of readdirSync(outDir)) {
  console.log(`  - ${f}`);
}

const artifactFiles = readdirSync(outDir).map((f) => join(outDir, f));

if (opts.publish) {
  const isPre = version.includes('-');
  const ghArgs = [
    'release',
    'create',
    tag,
    ...artifactFiles,
    '--repo',
    opts.repo,
    '--title',
    `Meridian ${tag}`,
    ...(isPre ? ['--prerelease'] : []),
    '--notes',
    manifest.notes,
  ];
  execFileSync('gh', ghArgs, { cwd: root, stdio: 'inherit' });
} else {
  const quoted = artifactFiles.map((f) => `"${f}"`).join(' ');
  console.log('\nTo publish manually via GitHub CLI:');
  console.log(
    `  gh release create "${tag}" ${quoted} --repo "${opts.repo}" --title "Meridian ${tag}" ${version.includes('-') ? '--prerelease ' : ''}--generate-notes`,
  );
}
