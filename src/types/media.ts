export type MediaKind = 'photo' | 'video';

export type MediaSubtype =
  | 'screenshot'
  | 'livePhoto'
  | 'hdr'
  | 'panorama'
  | 'slomo'
  | 'timelapse'
  | 'cinematic';

export interface MediaAsset {
  /** iOS PHAsset.localIdentifier (or demo asset ID on web/simulator) */
  id: string;
  /** Primary display URI (full-res image or poster image for videos) */
  uri: string;
  /** Instant local thumbnail URI used immediately while iCloud media downloads */
  thumbnailUri?: string;
  /** Resolved playable local file URI for videos */
  videoUri?: string;
  /** Original filename (e.g. IMG_4821.HEIC or IMG_9012.MOV) */
  filename: string;
  mediaType: MediaKind;
  subtypes: MediaSubtype[];
  width: number;
  height: number;
  /** Unix timestamp in milliseconds */
  creationTime: number;
  /** Unix timestamp in milliseconds */
  modificationTime: number;
  /** Duration in seconds (0 for photos) */
  duration: number;
  /** Total asset size in bytes across its PhotoKit resources */
  fileSize: number;
  /** True when exact byte size was retrieved from PhotoKit / filesystem */
  fileSizeKnown: boolean;
  /** True when the full-resolution asset is stored in iCloud and must be downloaded */
  isInCloud: boolean;
  /** True if marked favorite in Apple Photos */
  isFavorite: boolean;
  /** Optional simulated iCloud download duration in ms (demo mode only) */
  simulatedDownloadMs?: number;
}

export type SortMode = 'newest' | 'oldest' | 'largest' | 'smallest' | 'shuffle';

export type MediaFilter =
  | 'all'
  | 'photos'
  | 'videos'
  | 'panoramas'
  | 'screenshots'
  | 'icloud';

export type SwipeDecision = 'keep' | 'delete';

export interface SwipeHistoryEntry {
  asset: MediaAsset;
  decision: SwipeDecision;
  timestamp: number;
  /** Whether the asset was already in reviewedIds prior to this swipe */
  wasPreviouslyReviewed: boolean;
}

export interface AssetDownloadState {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  /** Normalized progress from 0 to 1 */
  progress: number;
  resolvedUri?: string;
  errorMessage?: string;
}

export type LibraryPermissionStatus = 'undetermined' | 'granted' | 'limited' | 'denied';

export interface AppPreferences {
  sortMode: SortMode;
  mediaFilter: MediaFilter;
  autoPlayVideos: boolean;
  videosMutedByDefault: boolean;
  downloadICloudOnCellular: boolean;
  hapticsEnabled: boolean;
  hasCompletedTutorial: boolean;
}

export type DuplicateGroupKind = 'exact' | 'similar' | 'visual';

export interface DuplicateGroup {
  id: string;
  kind: DuplicateGroupKind;
  reason: string;
  assets: MediaAsset[];
  bestAssetId: string;
  /** Bytes freed if keeping only the recommended best shot */
  reclaimableBytes: number;
  /** Bytes freed if staging the entire set for deletion */
  totalBytes: number;
}

export interface SessionDeletionSummary {
  deletedCount: number;
  freedBytes: number;
  completedAt: number;
}

export interface PersistedCleanerState {
  reviewedIds: string[];
  pendingDeleteIds: string[];
  lifetimeFreedBytes: number;
  lifetimeDeletedCount: number;
  preferences: AppPreferences;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  sortMode: 'newest',
  mediaFilter: 'all',
  autoPlayVideos: true,
  videosMutedByDefault: true,
  downloadICloudOnCellular: true,
  hapticsEnabled: true,
  hasCompletedTutorial: false,
};
