#!/usr/bin/env node
/**
 * Copies version-matched Draco and Basis (KTX2) WASM decoders from
 * `node_modules/three/examples/jsm/libs/` into `public/decoders/`
 * so `DRACOLoader` and `KTX2Loader` never 404 or mismatch Three.js versions.
 */
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const THREE_LIBS = resolve(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs');
const OUT_DIR = resolve(ROOT, 'public', 'decoders');

const pairs = [
  { name: 'draco', src: resolve(THREE_LIBS, 'draco'), dst: resolve(OUT_DIR, 'draco') },
  { name: 'basis', src: resolve(THREE_LIBS, 'basis'), dst: resolve(OUT_DIR, 'basis') },
];

mkdirSync(OUT_DIR, { recursive: true });

for (const { name, src, dst } of pairs) {
  if (!existsSync(src)) {
    console.error(`[sync:decoders] Missing Three.js decoder folder: ${src}`);
    process.exit(1);
  }
  cpSync(src, dst, { recursive: true, force: true });
  console.log(`[sync:decoders] Synced ${name} decoders -> public/decoders/${name}/`);
}
