#!/usr/bin/env node
/**
 * Compresses raw .glb photogrammetry scans from raw_models/ into public/models/
 * using @gltf-transform/cli with Draco geometry compression and KTX2 textures.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT = process.cwd();
const RAW_DIR = resolve(ROOT, 'raw_models');
const OUT_DIR = resolve(ROOT, 'public', 'models');

mkdirSync(RAW_DIR, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });

const files = readdirSync(RAW_DIR).filter((file) =>
  file.toLowerCase().endsWith('.glb'),
);

if (files.length === 0) {
  console.log(
    '[compress:models] No .glb files found in raw_models/. Drop CC0 scans there and re-run.',
  );
  process.exit(0);
}

const binName = process.platform === 'win32' ? 'gltf-transform.cmd' : 'gltf-transform';
const localBin = resolve(ROOT, 'node_modules', '.bin', binName);
const command = existsSync(localBin) ? localBin : 'npx';

for (const file of files) {
  const inputPath = join(RAW_DIR, file);
  const outputPath = join(OUT_DIR, basename(file));

  const baseArgs =
    command === 'npx'
      ? ['gltf-transform', 'optimize', inputPath, outputPath]
      : ['optimize', inputPath, outputPath];

  const ktxArgs = [
    ...baseArgs,
    '--compress',
    'draco',
    '--texture-compress',
    'ktx2',
  ];

  console.log(`[compress:models] Optimizing ${file} (Draco + KTX2)...`);

  try {
    execFileSync(command, ktxArgs, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    console.log(`[compress:models] Saved -> public/models/${basename(file)}`);
  } catch (err) {
    console.warn(
      `[compress:models] KTX2 compression failed for ${file} (is KTX-Software 'toktx' installed on PATH?). Falling back to Draco + WebP...`,
    );
    const fallbackArgs = [
      ...baseArgs,
      '--compress',
      'draco',
      '--texture-compress',
      'webp',
    ];
    execFileSync(command, fallbackArgs, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    console.log(
      `[compress:models] Saved (Draco + WebP fallback) -> public/models/${basename(file)}`,
    );
  }
}
