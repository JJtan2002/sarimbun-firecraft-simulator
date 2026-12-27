export interface PreloadProgress {
  phase: 'idle' | 'probing' | 'streaming' | 'ready' | 'error';
  loadedCount: number;
  totalCount: number;
  fraction: number;
  currentLabel: string;
}

export type PreloadListener = (progress: PreloadProgress) => void;

/**
 * Async asset preloader run behind the Sarimbun Lobby screen so heavy
 * KTX2/Draco photogrammetry bundles, HDRI, and audio stems stream before
 * entering the interactive Firecraft Stage.
 */
export class AssetPreloader {
  private progress: PreloadProgress = {
    phase: 'idle',
    loadedCount: 0,
    totalCount: 0,
    fraction: 0,
    currentLabel: '',
  };

  getProgress(): PreloadProgress {
    return this.progress;
  }

  async preloadStageAssets(
    _urls: readonly string[],
    onProgress?: PreloadListener,
  ): Promise<void> {
    // TODO(stage-assets): Stream public/models/*.glb, public/hdri/*.hdr, flipbooks, and audio stems.
    this.progress = {
      phase: 'ready',
      loadedCount: 0,
      totalCount: 0,
      fraction: 1,
      currentLabel: 'Placeholder assets ready',
    };
    onProgress?.(this.progress);
  }
}

export const assetPreloader = new AssetPreloader();
