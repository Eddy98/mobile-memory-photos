import { Platform } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import {
  addDownloadProgressListener,
  getPhotoCleanerNativeModule,
  isNativePhotoCleanerAvailable,
  NativeMediaAssetRecord,
} from '../../modules/photo-cleaner-native';
import {
  LibraryPermissionStatus,
  MediaAsset,
  MediaSubtype,
} from '../types/media';
import { isPanoramaAsset } from '../utils/mediaHelpers';

export type MediaBackendMode = 'native-ios' | 'expo-media-library' | 'demo';

export interface BatchDeleteOutcome {
  deleted: boolean;
  deletedCount: number;
  cancelled: boolean;
  error?: string;
}

export interface ResolvedAssetMedia {
  uri: string;
  isInCloud: boolean;
  fromCache: boolean;
}

const VALID_SUBTYPES = new Set<MediaSubtype>([
  'screenshot',
  'livePhoto',
  'hdr',
  'panorama',
  'slomo',
  'timelapse',
  'cinematic',
]);

function normalizeSubtypes(raw?: string[]): MediaSubtype[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: MediaSubtype[] = [];
  for (const item of raw) {
    const mapped =
      item === 'highFrameRate'
        ? 'slomo'
        : item === 'videoCinematic'
          ? 'cinematic'
          : item;
    if (VALID_SUBTYPES.has(mapped as MediaSubtype)) {
      result.push(mapped as MediaSubtype);
    }
  }
  return result;
}

function estimateFallbackFileSize(
  mediaType: 'photo' | 'video',
  width: number,
  height: number,
  duration: number
): number {
  if (mediaType === 'video') {
    const safeDuration = Math.max(1, duration || 5);
    const pixels = Math.max(1, width * height);
    const bytesPerSec = pixels >= 8_000_000 ? 5_500_000 : 2_000_000;
    return Math.round(safeDuration * bytesPerSec);
  }
  const megapixels = Math.max(1, (width * height) / 1_000_000);
  return Math.round(Math.max(450_000, megapixels * 260_000));
}

function mapNativeRecordToAsset(record: NativeMediaAssetRecord): MediaAsset {
  return {
    id: record.id,
    uri: '',
    filename: record.filename,
    mediaType: record.mediaType,
    subtypes: normalizeSubtypes(record.subtypes),
    width: record.width,
    height: record.height,
    creationTime: record.creationTime,
    modificationTime: record.modificationTime,
    duration: record.duration,
    fileSize: record.fileSize,
    fileSizeKnown: record.fileSizeKnown,
    isInCloud: record.isInCloud,
    isFavorite: record.isFavorite,
  };
}

export function detectBestBackend(): MediaBackendMode {
  if (Platform.OS === 'web') {
    return 'demo';
  }
  if (Platform.OS === 'ios' && isNativePhotoCleanerAvailable()) {
    return 'native-ios';
  }
  return 'expo-media-library';
}

export async function getLibraryPermissionStatus(
  backend: MediaBackendMode
): Promise<LibraryPermissionStatus> {
  if (backend === 'demo') {
    return 'granted';
  }

  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (native) {
      return await native.getAuthorizationStatusAsync();
    }
  }

  try {
    const res = await MediaLibrary.getPermissionsAsync();
    if (res.accessPrivileges === 'limited') {
      return 'limited';
    }
    if (res.granted) {
      return 'granted';
    }
    return res.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function requestLibraryPermission(
  backend: MediaBackendMode
): Promise<LibraryPermissionStatus> {
  if (backend === 'demo') {
    return 'granted';
  }

  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (native) {
      return await native.requestAuthorizationAsync();
    }
  }

  try {
    const res = await MediaLibrary.requestPermissionsAsync();
    if (res.accessPrivileges === 'limited') {
      return 'limited';
    }
    if (res.granted) {
      return 'granted';
    }
    return 'denied';
  } catch {
    return 'denied';
  }
}

export async function openLimitedAccessPicker(backend: MediaBackendMode): Promise<void> {
  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (native) {
      await native.presentLimitedLibraryPickerAsync();
      return;
    }
  }
  if (backend === 'expo-media-library') {
    try {
      await MediaLibrary.presentPermissionsPicker();
    } catch {
      // No-op if unsupported
    }
  }
}

/**
 * Normalizes timestamps from expo-media-library (iOS SDK 58 AssetMapper returns ms,
 * while older/other bridges may return seconds).
 */
export function normalizeTimestampMs(raw: number | null | undefined): number {
  if (!raw || !Number.isFinite(raw) || raw <= 0) {
    return Date.now();
  }
  return raw > 1e11 ? raw : raw * 1000;
}

/**
 * Normalizes video duration from expo-media-library SDK 58 (iOS AssetMapper & Android
 * MediaStore both return milliseconds) into seconds.
 */
export function normalizeMediaLibraryDurationSeconds(raw: number | null | undefined): number {
  if (!raw || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return raw / 1000;
}

export async function fetchAllLibraryAssets(
  backend: MediaBackendMode,
  onProgress?: (loaded: number, total: number) => void
): Promise<MediaAsset[]> {
  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (!native) {
      return [];
    }

    const batchSize = 600;
    let offset = 0;
    let totalCount = 0;
    const all: MediaAsset[] = [];

    do {
      const page = await native.fetchLibraryMetadataAsync(offset, batchSize);
      totalCount = page.totalCount;
      for (const rec of page.assets) {
        all.push(mapNativeRecordToAsset(rec));
      }
      offset += page.assets.length;
      onProgress?.(all.length, totalCount);
      if (page.assets.length === 0) {
        break;
      }
    } while (offset < totalCount);

    return all;
  }

  if (backend === 'expo-media-library') {
    // SDK 58 Query API fallback (used in Expo Go / Android)
    const metadataList = await new MediaLibrary.Query()
      .within(MediaLibrary.AssetField.MEDIA_TYPE, [
        MediaLibrary.MediaType.IMAGE,
        MediaLibrary.MediaType.VIDEO,
      ])
      .limit(2000)
      .exeForMetadata();

    onProgress?.(metadataList.length, metadataList.length);

    return metadataList.map((item) => {
      const isVideo = item.mediaType === MediaLibrary.MediaType.VIDEO;
      const width = item.width ?? 0;
      const height = item.height ?? 0;
      const duration = isVideo ? normalizeMediaLibraryDurationSeconds(item.duration) : 0;
      const creationMs = normalizeTimestampMs(item.creationTime);
      const modificationMs = item.modificationTime
        ? normalizeTimestampMs(item.modificationTime)
        : creationMs;

      return {
        id: item.id,
        uri: '',
        filename: item.filename ?? `MEDIA_${item.id.slice(-6)}`,
        mediaType: isVideo ? 'video' : 'photo',
        subtypes: normalizeSubtypes(item.mediaSubtypes as string[] | undefined),
        width,
        height,
        creationTime: creationMs,
        modificationTime: modificationMs,
        duration,
        fileSize: estimateFallbackFileSize(isVideo ? 'video' : 'photo', width, height, duration),
        fileSizeKnown: false,
        isInCloud: false,
        isFavorite: item.isFavorite ?? false,
      };
    });
  }

  return [];
}

export async function getAssetThumbnailUri(
  backend: MediaBackendMode,
  asset: MediaAsset,
  targetSize = 420
): Promise<string | null> {
  if (backend === 'demo') {
    return asset.thumbnailUri ?? asset.uri;
  }
  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (!native) {
      return null;
    }
    return await native.getThumbnailUriAsync(asset.id, targetSize, targetSize);
  }
  if (backend === 'expo-media-library') {
    // Never call Asset.getUri() on videos for thumbnails — it exports/downloads full .MOV files
    // and <Image> cannot render .MOV files.
    if (asset.mediaType === 'video') {
      return null;
    }
    try {
      const handle = new MediaLibrary.Asset(asset.id);
      return await handle.getUri();
    } catch {
      return null;
    }
  }
  return null;
}

export async function resolveAssetForViewing(
  backend: MediaBackendMode,
  asset: MediaAsset,
  allowNetworkAccess: boolean,
  onSimulatedProgress?: (progress: number) => void
): Promise<ResolvedAssetMedia> {
  if (backend === 'demo') {
    const finalUri =
      asset.mediaType === 'video' ? (asset.videoUri ?? asset.uri) : asset.uri;

    if (asset.isInCloud && asset.simulatedDownloadMs) {
      if (!allowNetworkAccess) {
        throw new Error('ICLOUD_NETWORK_REQUIRED');
      }
      const steps = 10;
      const intervalMs = Math.max(40, Math.round(asset.simulatedDownloadMs / steps));
      for (let i = 1; i <= steps; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
        onSimulatedProgress?.(i / steps);
      }
    }

    return {
      uri: finalUri,
      isInCloud: asset.isInCloud,
      fromCache: false,
    };
  }

  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (!native) {
      throw new Error('Native PhotoKit module unavailable.');
    }
    const maxDim = isPanoramaAsset(asset) ? 4096 : 2048;
    return await native.resolveMediaForViewingAsync(asset.id, allowNetworkAccess, maxDim);
  }

  // Expo Go / expo-media-library SDK 58:
  // On iOS, pass `ph://...` directly to expo-video for regular videos so expo-video's
  // native URL+MediaLibraryAssets loader unlocks the PhotoKit sandbox permission token
  // and handles iCloud downloads automatically. (Asset.getUri()'s file:///var/mobile/Media/DCIM
  // URL loses its sandbox security scope once UriExtractor returns!)
  // For Slo-Mo (AVComposition), Asset.getUri() exports a sandbox-readable .mov in tmp.
  if (
    Platform.OS === 'ios' &&
    asset.mediaType === 'video' &&
    asset.id.startsWith('ph://') &&
    !asset.subtypes.includes('slomo')
  ) {
    return {
      uri: asset.id,
      isInCloud: false,
      fromCache: false,
    };
  }

  const handle = new MediaLibrary.Asset(asset.id);
  const uri = await handle.getUri();
  return {
    uri,
    isInCloud: false,
    fromCache: false,
  };
}

/**
 * Fallback video URI export for iOS Expo Go when `ph://` cannot be played directly by
 * expo-video (e.g., edited, trimmed, or slow-motion AVComposition videos).
 */
export async function resolveVideoPlaybackFallbackUri(
  backend: MediaBackendMode,
  asset: MediaAsset
): Promise<string | null> {
  if (backend !== 'expo-media-library' || asset.mediaType !== 'video') {
    return null;
  }
  try {
    const handle = new MediaLibrary.Asset(asset.id);
    return await handle.getUri();
  } catch {
    return null;
  }
}

export function cancelAssetDownload(backend: MediaBackendMode, assetId: string): void {
  if (backend === 'native-ios') {
    getPhotoCleanerNativeModule()?.cancelAssetDownload(assetId);
  }
}

export async function prefetchUpcomingThumbnails(
  backend: MediaBackendMode,
  assetIds: string[]
): Promise<void> {
  if (backend === 'native-ios' && assetIds.length > 0) {
    try {
      await getPhotoCleanerNativeModule()?.prefetchThumbnailsAsync(assetIds, 480, 480);
    } catch {
      // Non-fatal prefetch error
    }
  }
}

export async function deleteAssetsInBatch(
  backend: MediaBackendMode,
  assetIds: string[]
): Promise<BatchDeleteOutcome> {
  if (assetIds.length === 0) {
    return { deleted: true, deletedCount: 0, cancelled: false };
  }

  if (backend === 'demo') {
    await new Promise((resolve) => setTimeout(resolve, 450));
    return { deleted: true, deletedCount: assetIds.length, cancelled: false };
  }

  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (!native) {
      return {
        deleted: false,
        deletedCount: 0,
        cancelled: false,
        error: 'Native PhotoKit module unavailable.',
      };
    }
    return await native.deleteAssetsBatchAsync(assetIds);
  }

  try {
    const handles = assetIds.map((id) => new MediaLibrary.Asset(id));
    await MediaLibrary.Asset.delete(handles);
    return { deleted: true, deletedCount: assetIds.length, cancelled: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to delete assets.';
    const cancelled = message.toLowerCase().includes('cancel');
    return {
      deleted: false,
      deletedCount: 0,
      cancelled,
      error: message,
    };
  }
}

export async function clearTemporaryMediaCache(backend: MediaBackendMode): Promise<void> {
  if (backend === 'native-ios') {
    try {
      await getPhotoCleanerNativeModule()?.clearTempCacheAsync();
    } catch {
      // Non-fatal
    }
  }
}

export function subscribeToNativeDownloadProgress(
  listener: (assetId: string, progress: number) => void
): () => void {
  const sub = addDownloadProgressListener((event) => {
    listener(event.id, event.progress);
  });
  return () => {
    sub?.remove();
  };
}
