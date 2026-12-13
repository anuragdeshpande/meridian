import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateUpdaterManifest } from './generate-updater-manifest.mjs';

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'meridian-updater-manifest-'));
}

test('generates full 6-platform manifest from CI artifact subdirs', () => {
  const dir = makeTempDir();
  try {
    const entries = [
      ['macos-arm64-artifacts', 'meridian_arm64.app.tar.gz', 'sig-mac-arm'],
      ['macos-x64-artifacts', 'meridian_x64.app.tar.gz', 'sig-mac-x64'],
      ['windows-artifacts', 'meridian_0.1.3_x64_en-US.msi', 'sig-win-x64'],
      ['windows-arm64-artifacts', 'meridian_0.1.3_arm64_en-US.msi', 'sig-win-arm'],
      ['linux-amd64-artifacts', 'meridian_0.1.3_amd64.AppImage', 'sig-lin-amd64'],
      ['linux-arm64-artifacts', 'meridian_0.1.3_aarch64.AppImage', 'sig-lin-arm64'],
    ];

    for (const [sub, file, sig] of entries) {
      mkdirSync(join(dir, sub), { recursive: true });
      writeFileSync(join(dir, sub, file), 'bundle');
      writeFileSync(join(dir, sub, `${file}.sig`), `${sig}\n`);
    }

    const manifest = generateUpdaterManifest({
      artifactsDir: dir,
      repo: 'anuragdeshpande/meridian',
      tag: 'v0.1.3',
      notes: 'Release notes',
      pubDate: '2026-11-29T18:00:00Z',
    });

    assert.equal(manifest.version, '0.1.3');
    assert.equal(manifest.notes, 'Release notes');
    assert.equal(manifest.pub_date, '2026-11-29T18:00:00Z');
    assert.deepEqual(manifest.platforms['darwin-aarch64'], {
      url: 'https://github.com/anuragdeshpande/meridian/releases/download/v0.1.3/meridian_arm64.app.tar.gz',
      signature: 'sig-mac-arm',
    });
    assert.deepEqual(manifest.platforms['darwin-x86_64'], {
      url: 'https://github.com/anuragdeshpande/meridian/releases/download/v0.1.3/meridian_x64.app.tar.gz',
      signature: 'sig-mac-x64',
    });
    assert.equal(Object.keys(manifest.platforms).length, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('supports flat macOS-only local release directory layout', () => {
  const dir = makeTempDir();
  try {
    writeFileSync(join(dir, 'meridian_arm64.app.tar.gz'), 'mac-arm-bundle');
    writeFileSync(join(dir, 'meridian_arm64.app.tar.gz.sig'), 'sig-local-arm');
    writeFileSync(join(dir, 'meridian_0.1.2-5_aarch64.dmg'), 'dmg-installer');

    const manifest = generateUpdaterManifest({
      artifactsDir: dir,
      repo: 'anuragdeshpande/meridian',
      tag: 'v0.1.2-5',
      pubDate: '2026-11-29T18:00:00Z',
    });

    assert.equal(manifest.version, '0.1.2-5');
    assert.deepEqual(manifest.platforms, {
      'darwin-aarch64': {
        url: 'https://github.com/anuragdeshpande/meridian/releases/download/v0.1.2-5/meridian_arm64.app.tar.gz',
        signature: 'sig-local-arm',
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('throws when an updater bundle is missing its .sig file', () => {
  const dir = makeTempDir();
  try {
    mkdirSync(join(dir, 'macos-arm64-artifacts'), { recursive: true });
    writeFileSync(join(dir, 'macos-arm64-artifacts', 'meridian_arm64.app.tar.gz'), 'bundle');

    assert.throws(
      () =>
        generateUpdaterManifest({
          artifactsDir: dir,
          repo: 'anuragdeshpande/meridian',
          tag: 'v0.1.3',
        }),
      /Missing signature file/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('throws when no updater bundles exist in artifactsDir', () => {
  const dir = makeTempDir();
  try {
    assert.throws(
      () =>
        generateUpdaterManifest({
          artifactsDir: dir,
          repo: 'anuragdeshpande/meridian',
          tag: 'v0.1.3',
        }),
      /No updater bundles found/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
