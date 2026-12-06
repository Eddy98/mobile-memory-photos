import { MediaAsset } from '../types/media';

export type PanoramaOrientation = 'horizontal' | 'vertical';

/**
 * Detects whether an asset is a panoramic photo via either Apple's PhotoKit
 * `.photoPanorama` subtype or an extreme aspect ratio (while excluding standard
 * tall iPhone screenshots ~2.16:1).
 */
export function isPanoramaAsset(asset: MediaAsset): boolean {
  if (asset.mediaType !== 'photo') {
    return false;
  }
  if (asset.subtypes.includes('panorama')) {
    return true;
  }
  if (asset.width <= 0 || asset.height <= 0) {
    return false;
  }
  const landscapeRatio = asset.width / asset.height;
  if (landscapeRatio >= 2.15) {
    return true;
  }
  const portraitRatio = asset.height / asset.width;
  if (!asset.subtypes.includes('screenshot') && portraitRatio >= 2.5) {
    return true;
  }
  return false;
}

export function getPanoramaOrientation(asset: MediaAsset): PanoramaOrientation {
  if (asset.height > asset.width) {
    return 'vertical';
  }
  return 'horizontal';
}

export function getAspectRatio(asset: MediaAsset): number {
  if (asset.width > 0 && asset.height > 0) {
    return asset.width / asset.height;
  }
  return 4 / 3;
}
