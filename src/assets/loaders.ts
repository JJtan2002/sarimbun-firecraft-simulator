import type * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * Default decoder paths inside `public/decoders/` (or CDN override during dev).
 * Copy Three.js's `draco/` and `basis/` decoder bundles into `public/decoders/`
 * when real Draco + KTX2 photogrammetry `.glb` assets are added.
 */
export interface LoaderConfig {
  dracoDecoderPath: string;
  ktx2TranscoderPath: string;
}

export const DEFAULT_LOADER_CONFIG: LoaderConfig = {
  dracoDecoderPath: '/decoders/draco/',
  ktx2TranscoderPath: '/decoders/basis/',
};

let gltfLoaderSingleton: GLTFLoader | null = null;
let dracoLoaderSingleton: DRACOLoader | null = null;
let ktx2LoaderSingleton: KTX2Loader | null = null;

/**
 * Initializes and returns the singleton GLTFLoader wired with BOTH DRACOLoader
 * and KTX2Loader so compressed photogrammetry textures decode cleanly in WebGL2.
 */
export function getConfiguredGLTFLoader(
  renderer: THREE.WebGLRenderer,
  config: LoaderConfig = DEFAULT_LOADER_CONFIG,
): GLTFLoader {
  if (!gltfLoaderSingleton) {
    gltfLoaderSingleton = new GLTFLoader();
  }

  if (!dracoLoaderSingleton) {
    dracoLoaderSingleton = new DRACOLoader();
    dracoLoaderSingleton.setDecoderPath(config.dracoDecoderPath);
    gltfLoaderSingleton.setDRACOLoader(dracoLoaderSingleton);
  }

  if (!ktx2LoaderSingleton) {
    ktx2LoaderSingleton = new KTX2Loader();
    ktx2LoaderSingleton.setTranscoderPath(config.ktx2TranscoderPath);
    ktx2LoaderSingleton.detectSupport(renderer);
    gltfLoaderSingleton.setKTX2Loader(ktx2LoaderSingleton);
  }

  return gltfLoaderSingleton;
}

export function loadCompressedGLB(
  url: string,
  renderer: THREE.WebGLRenderer,
): Promise<GLTF> {
  const loader = getConfiguredGLTFLoader(renderer);
  return loader.loadAsync(url);
}

export function disposeAssetLoaders(): void {
  dracoLoaderSingleton?.dispose();
  ktx2LoaderSingleton?.dispose();
  dracoLoaderSingleton = null;
  ktx2LoaderSingleton = null;
  gltfLoaderSingleton = null;
}
