import { Platform } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import { Image } from 'expo-image';
import { Directory, File, Paths } from 'expo-file-system';
import {
  addDownloadProgressListener,
  getPhotoCleanerNativeModule,
  isNativePhotoCleanerAvailable,
  NativeMediaAssetRecord,
  NativeVisualDuplicatePair,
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

function toPhUri(assetId: string): string {
  return assetId.startsWith('ph://') ? assetId : `ph://${assetId}`;
}

function mapNativeRecordToAsset(record: NativeMediaAssetRecord): MediaAsset {
  const subtypes = normalizeSubtypes(record.subtypes);
  const phUri = toPhUri(record.id);
  const isLocalPhoto = record.mediaType === 'photo' && !record.isInCloud;
  const isLocalDirectVideo =
    record.mediaType === 'video' && !record.isInCloud && !subtypes.includes('slomo');

  return {
    id: record.id,
    // Local photos & regular videos render directly via `ph://` hardware downsampling
    // (10ms, zero JPEG disk thrashing), while iCloud/Slo-Mo assets resolve via native
    // PhotoCleanerNativeModule with live download progress bars!
    uri: isLocalPhoto ? phUri : '',
    thumbnailUri: phUri,
    videoUri: isLocalDirectVideo ? phUri : undefined,
    filename: record.filename,
    mediaType: record.mediaType,
    subtypes,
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
    // Query photos and videos explicitly in separate sorted queries with NO 2,000-item cap
    // so large iPhone photo libraries never crowd out videos!
    const newestFirst: MediaLibrary.SortDescriptor = {
      key: MediaLibrary.AssetField.CREATION_TIME,
      ascending: false,
    };

    const [photoResult, videoResult] = await Promise.allSettled([
      new MediaLibrary.Query()
        .eq(MediaLibrary.AssetField.MEDIA_TYPE, MediaLibrary.MediaType.IMAGE)
        .orderBy(newestFirst)
        .exeForMetadata(),
      new MediaLibrary.Query()
        .eq(MediaLibrary.AssetField.MEDIA_TYPE, MediaLibrary.MediaType.VIDEO)
        .orderBy(newestFirst)
        .exeForMetadata(),
    ]);

    const photoList = photoResult.status === 'fulfilled' ? photoResult.value : [];
    let videoList = videoResult.status === 'fulfilled' ? videoResult.value : [];

    // Failsafe: if the MEDIA_TYPE == VIDEO query returned empty, also try duration > 0
    if (videoList.length === 0) {
      try {
        videoList = await new MediaLibrary.Query()
          .gt(MediaLibrary.AssetField.DURATION, 0)
          .orderBy(newestFirst)
          .exeForMetadata();
      } catch {
        // Non-fatal fallback
      }
    }

    // Final failsafe if both typed queries returned empty: unfiltered metadata query
    let combinedEntries: { item: MediaLibrary.AssetMetadata; forcedKind?: 'photo' | 'video' }[] =
      [];

    if (photoList.length > 0 || videoList.length > 0) {
      const seenIds = new Set<string>();
      for (const item of videoList) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          combinedEntries.push({ item, forcedKind: 'video' });
        }
      }
      for (const item of photoList) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          combinedEntries.push({ item, forcedKind: 'photo' });
        }
      }
    } else {
      const fallbackAll = await new MediaLibrary.Query()
        .orderBy(newestFirst)
        .exeForMetadata();
      combinedEntries = fallbackAll.map((item) => ({ item }));
    }

    onProgress?.(combinedEntries.length, combinedEntries.length);

    const mapped: MediaAsset[] = combinedEntries.map(({ item, forcedKind }) => {
      const rawType = String(item.mediaType ?? '').toLowerCase();
      const isVideo =
        forcedKind === 'video' ||
        rawType === 'video' ||
        (forcedKind !== 'photo' && (item.duration ?? 0) > 0);
      const width = item.width ?? 0;
      const height = item.height ?? 0;
      const duration = isVideo ? normalizeMediaLibraryDurationSeconds(item.duration) : 0;
      const creationMs = normalizeTimestampMs(item.creationTime);
      const modificationMs = item.modificationTime
        ? normalizeTimestampMs(item.modificationTime)
        : creationMs;

      const isIosPhAsset = Platform.OS === 'ios' && item.id.startsWith('ph://');
      const subtypes = normalizeSubtypes(item.mediaSubtypes as string[] | undefined);
      const canUseDirectPhVideo =
        isIosPhAsset && isVideo && !subtypes.includes('slomo');

      return {
        id: item.id,
        // Pre-populate direct `ph://` URIs on iOS so expo-image / expo-video render immediately
        // on frame 0 without triggering per-swipe setState cascades or slow Asset.getUri() calls.
        uri: isIosPhAsset && !isVideo ? item.id : '',
        thumbnailUri: isIosPhAsset ? item.id : undefined,
        videoUri: canUseDirectPhVideo ? item.id : undefined,
        filename: item.filename ?? `MEDIA_${item.id.slice(-6)}`,
        mediaType: isVideo ? 'video' : 'photo',
        subtypes,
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

    return mapped.sort((a, b) => b.creationTime - a.creationTime);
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
    // On iOS, expo-image natively resolves `ph://` URIs directly via PHImageManager
    // downsampled to display size (~10ms) for both photos AND video poster thumbnails —
    // avoiding slow requestContentEditingInput / full .MOV downloads!
    if (Platform.OS === 'ios' && asset.id.startsWith('ph://')) {
      return asset.id;
    }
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

  // Expo Go / expo-media-library SDK 58 on iOS:
  // Pass `ph://...` directly for BOTH photos (handled natively & downsampled by expo-image's
  // PhotoLibraryAssetLoader in ~10ms instead of 1-5s Asset.getUri() full-size renders!)
  // AND regular videos (unlocked natively by expo-video's URL+MediaLibraryAssets).
  // Only Slo-Mo (AVComposition) videos need Asset.getUri() upfront.
  if (
    Platform.OS === 'ios' &&
    asset.id.startsWith('ph://') &&
    !(asset.mediaType === 'video' && asset.subtypes.includes('slomo'))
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
 * Pre-warms expo-image's memory & disk cache for upcoming cards.
 * IMPORTANT: Never pass `ph://` URIs into `Image.prefetch` — without a view `containerSize`,
 * expo-image's `PhotoLibraryAssetLoader` falls back to `PHImageManagerMaximumSize` (48MP!)
 * which causes massive RAM/CPU spikes. Pre-mounted deck cards decode screen-sized `ph://`
 * images automatically via `idealSize`.
 */
export function prefetchImagesIntoMemory(uris: string[]): void {
  const valid = uris.filter((uri) => Boolean(uri) && !uri.startsWith('ph://'));
  if (valid.length === 0) {
    return;
  }
  try {
    void Image.prefetch(valid, 'memory-disk');
  } catch {
    // Non-fatal prefetch error
  }
}

const VIDEO_CACHE_SUBDIR = 'swipeclean-video-cache';

function safeCacheFilename(assetId: string, originalFilename: string): string {
  const hash = Array.from(assetId).reduce(
    (acc, ch) => ((acc * 31) ^ ch.charCodeAt(0)) >>> 0,
    2166136261
  );
  const extMatch = originalFilename.match(/\.[a-zA-Z0-9]+$/);
  const ext = extMatch ? extMatch[0].toLowerCase() : '.mov';
  return `vid_${hash.toString(16)}${ext}`;
}

/**
 * Resolves a local `file://` URI for an asset (used for native Quick Look / Share
 * and Stage 2 video fallback).
 */
export async function resolveLocalFileUri(
  backend: MediaBackendMode,
  asset: MediaAsset
): Promise<string | null> {
  if (backend === 'demo') {
    return null;
  }
  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (!native) return null;
    try {
      const shareUri = await native.resolveShareFileUriAsync(asset.id);
      if (shareUri) {
        return shareUri;
      }
      const res = await native.resolveMediaForViewingAsync(asset.id, true, 4096);
      return res.uri;
    } catch {
      return null;
    }
  }
  if (backend === 'expo-media-library') {
    try {
      const handle = new MediaLibrary.Asset(asset.id);
      return await handle.getUri();
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Fallback video URI resolvers for iOS Expo Go:
 * - stage 'export': calls `MediaLibrary.Asset.getUri()` (exports AVComposition Slo-Mo/edited
 *   videos and resolves direct file URLs).
 * - stage 'cacheCopy': copies the resolved file into Expo Go's own writable `Paths.cache`
 *   sandbox directory so AVPlayer always has guaranteed read permission.
 */
export async function resolveVideoPlaybackFallbackUri(
  backend: MediaBackendMode,
  asset: MediaAsset,
  stage: 'export' | 'cacheCopy' = 'export'
): Promise<string | null> {
  if (backend !== 'expo-media-library' || asset.mediaType !== 'video') {
    return null;
  }

  try {
    const handle = new MediaLibrary.Asset(asset.id);
    const fileUri = await handle.getUri();
    if (!fileUri) {
      return null;
    }

    if (stage === 'export') {
      return fileUri;
    }

    // Stage 'cacheCopy': copy into app's own sandbox cache directory
    if (Platform.OS === 'web' || !fileUri.startsWith('file://')) {
      return fileUri;
    }

    const cacheDir = new Directory(Paths.cache, VIDEO_CACHE_SUBDIR);
    if (!cacheDir.exists) {
      cacheDir.create({ intermediates: true, idempotent: true });
    }

    const destFile = new File(cacheDir, safeCacheFilename(asset.id, asset.filename));
    if (destFile.exists) {
      return destFile.uri;
    }

    const sourceFile = new File(fileUri);
    await sourceFile.copy(destFile);
    return destFile.uri;
  } catch {
    return null;
  }
}

/**
 * Toggles Apple Photos favorite status for an asset (works in Expo Go SDK 58 & native iOS).
 */
export async function setAssetFavoriteStatus(
  backend: MediaBackendMode,
  asset: MediaAsset,
  isFavorite: boolean
): Promise<boolean> {
  if (backend === 'demo') {
    return true;
  }
  if (backend === 'native-ios') {
    const native = getPhotoCleanerNativeModule();
    if (native) {
      try {
        return await native.setFavoriteAsync(asset.id, isFavorite);
      } catch {
        return false;
      }
    }
  }
  try {
    const handle = new MediaLibrary.Asset(toPhUri(asset.id));
    await handle.setFavorite(isFavorite);
    return true;
  } catch {
    return false;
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

/**
 * Runs native Swift 2-stage visual duplicate detection (64x64 Color+Luminance dHash +
 * Apple Vision AI FeaturePrint verification) on the App Store build.
 */
export async function findNativeVisualDuplicates(
  backend: MediaBackendMode,
  assetIds: string[]
): Promise<NativeVisualDuplicatePair[]> {
  if (backend !== 'native-ios' || assetIds.length < 2) {
    return [];
  }
  const native = getPhotoCleanerNativeModule();
  if (!native) {
    return [];
  }
  try {
    return await native.findVisualDuplicatesAsync(assetIds);
  } catch {
    return [];
  }
}

/**
 * Generates an expo-image ThumbHash perceptual fingerprint for a single iOS `ph://` photo
 * in Expo Go (loads the image ref, extracts its 25-byte LPQ-DCT ThumbHash, and immediately
 * releases the native ImageRef so RAM stays flat).
 */
export async function computeExpoGoThumbhash(asset: MediaAsset): Promise<string | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  const sourceUri = asset.uri || asset.thumbnailUri || toPhUri(asset.id);
  if (!sourceUri) {
    return null;
  }
  let imageRef: Awaited<ReturnType<typeof Image.loadAsync>> | null = null;
  try {
    imageRef = await Image.loadAsync({ uri: sourceUri }, { maxWidth: 64, maxHeight: 64 });
    if (!imageRef) {
      return null;
    }
    const thumbhash = await Image.generateThumbhashAsync(imageRef);
    return typeof thumbhash === 'string' && thumbhash.length >= 8 ? thumbhash : null;
  } catch {
    return null;
  } finally {
    if (imageRef && typeof imageRef.release === 'function') {
      try {
        imageRef.release();
      } catch {
        // Non-fatal
      }
    }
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
  if (Platform.OS !== 'web') {
    try {
      const cacheDir = new Directory(Paths.cache, VIDEO_CACHE_SUBDIR);
      if (cacheDir.exists) {
        cacheDir.delete();
      }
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
