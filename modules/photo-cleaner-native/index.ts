import { EventSubscription, requireOptionalNativeModule } from 'expo';

export interface NativeMediaAssetRecord {
  id: string;
  filename: string;
  mediaType: 'photo' | 'video';
  subtypes: string[];
  width: number;
  height: number;
  creationTime: number;
  modificationTime: number;
  duration: number;
  fileSize: number;
  fileSizeKnown: boolean;
  isInCloud: boolean;
  isFavorite: boolean;
}

export interface NativeFetchMetadataResponse {
  assets: NativeMediaAssetRecord[];
  totalCount: number;
}

export interface NativeResolvedMedia {
  uri: string;
  isInCloud: boolean;
  fromCache: boolean;
}

export interface NativeBatchDeleteResult {
  deleted: boolean;
  deletedCount: number;
  cancelled: boolean;
  error?: string;
}

export interface AssetDownloadProgressEvent {
  id: string;
  progress: number;
}

export interface NativeVisualDuplicatePair {
  a: string;
  b: string;
  kind: 'exact' | 'visual';
  distance: number;
}

interface PhotoCleanerNativeInterface {
  getAuthorizationStatusAsync(): Promise<'granted' | 'limited' | 'denied' | 'undetermined'>;
  requestAuthorizationAsync(): Promise<'granted' | 'limited' | 'denied' | 'undetermined'>;
  presentLimitedLibraryPickerAsync(): Promise<void>;
  fetchLibraryMetadataAsync(offset: number, limit: number): Promise<NativeFetchMetadataResponse>;
  getThumbnailUriAsync(
    assetId: string,
    targetWidth: number,
    targetHeight: number
  ): Promise<string | null>;
  resolveMediaForViewingAsync(
    assetId: string,
    allowNetworkAccess: boolean,
    maxImageDimension: number
  ): Promise<NativeResolvedMedia>;
  cancelAssetDownload(assetId: string): void;
  prefetchThumbnailsAsync(
    assetIds: string[],
    targetWidth: number,
    targetHeight: number
  ): Promise<void>;
  deleteAssetsBatchAsync(assetIds: string[]): Promise<NativeBatchDeleteResult>;
  setFavoriteAsync(assetId: string, isFavorite: boolean): Promise<boolean>;
  resolveShareFileUriAsync(assetId: string): Promise<string | null>;
  findVisualDuplicatesAsync(assetIds: string[]): Promise<NativeVisualDuplicatePair[]>;
  clearTempCacheAsync(): Promise<boolean>;
  addListener?(
    eventName: 'onAssetDownloadProgress',
    listener: (event: AssetDownloadProgressEvent) => void
  ): EventSubscription;
}

const nativeModule =
  requireOptionalNativeModule<PhotoCleanerNativeInterface>('PhotoCleanerNative');

export function isNativePhotoCleanerAvailable(): boolean {
  return nativeModule !== null;
}

export function getPhotoCleanerNativeModule(): PhotoCleanerNativeInterface | null {
  return nativeModule;
}

export function addDownloadProgressListener(
  listener: (event: AssetDownloadProgressEvent) => void
): EventSubscription | null {
  if (!nativeModule || typeof nativeModule.addListener !== 'function') {
    return null;
  }
  return nativeModule.addListener('onAssetDownloadProgress', listener);
}
