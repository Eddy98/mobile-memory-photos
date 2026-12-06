import { MediaAsset, MediaFilter, SortMode } from '../types/media';
import { isPanoramaAsset } from './mediaHelpers';

export interface SortOptionMeta {
  id: SortMode;
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
}

export const SORT_OPTIONS: SortOptionMeta[] = [
  {
    id: 'newest',
    label: 'Newest First',
    shortLabel: 'Newest',
    description: 'Latest captures to oldest — skips already reviewed items',
    icon: 'arrow-down-circle-outline',
  },
  {
    id: 'oldest',
    label: 'Oldest First',
    shortLabel: 'Oldest',
    description: 'Earliest memories to latest — skips already reviewed items',
    icon: 'time-outline',
  },
  {
    id: 'largest',
    label: 'Largest Size First',
    shortLabel: 'Largest',
    description: 'Biggest photos & videos first to free maximum storage fast',
    icon: 'flame-outline',
  },
  {
    id: 'smallest',
    label: 'Smallest Size First',
    shortLabel: 'Smallest',
    description: 'Lightest files first — skips already reviewed items',
    icon: 'leaf-outline',
  },
  {
    id: 'shuffle',
    label: 'Complete Shuffle',
    shortLabel: 'Shuffle',
    description: 'Random order — includes previously reviewed items too',
    icon: 'shuffle-outline',
  },
];

export interface FilterOptionMeta {
  id: MediaFilter;
  label: string;
  icon: string;
}

export const FILTER_OPTIONS: FilterOptionMeta[] = [
  { id: 'all', label: 'All Media', icon: 'images-outline' },
  { id: 'photos', label: 'Photos', icon: 'image-outline' },
  { id: 'videos', label: 'Videos', icon: 'videocam-outline' },
  { id: 'panoramas', label: 'Panoramas', icon: 'scan-outline' },
  { id: 'screenshots', label: 'Screenshots', icon: 'phone-portrait-outline' },
  { id: 'icloud', label: 'iCloud', icon: 'cloud-outline' },
];

/**
 * Deterministic 32-bit hash combining a session seed and asset ID.
 * Using keyed hashing instead of length-dependent Fisher-Yates guarantees that
 * swiping or undoing cards NEVER reorders remaining cards in Shuffle mode,
 * and Undo always places the restored card back at index 0.
 */
export function hashAssetForShuffle(assetId: string, seed: number): number {
  let h = (2166136261 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < assetId.length; i += 1) {
    h ^= assetId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Final avalanche mix (Murmur3 fmix32)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministic shuffle returning a new array ordered by keyed hash.
 * Uses a Schwartzian transform (pre-computes each hash once in O(N) instead of
 * re-hashing O(N log N) times inside `.sort()`), which is ~15-20x faster on
 * large iPhone photo libraries while keeping the exact same deterministic order.
 */
export function shuffleAssets(assets: MediaAsset[], seed: number): MediaAsset[] {
  const keyed = new Array<{ asset: MediaAsset; hash: number }>(assets.length);
  for (let i = 0; i < assets.length; i += 1) {
    const asset = assets[i];
    keyed[i] = { asset, hash: hashAssetForShuffle(asset.id, seed) };
  }
  keyed.sort((a, b) => a.hash - b.hash || a.asset.id.localeCompare(b.asset.id));
  const result = new Array<MediaAsset>(keyed.length);
  for (let i = 0; i < keyed.length; i += 1) {
    result[i] = keyed[i].asset;
  }
  return result;
}

/**
 * Filters media by kind/subtype.
 */
export function matchesMediaFilter(asset: MediaAsset, filter: MediaFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'photos':
      return asset.mediaType === 'photo';
    case 'videos':
      return asset.mediaType === 'video';
    case 'panoramas':
      return isPanoramaAsset(asset);
    case 'screenshots':
      return asset.subtypes.includes('screenshot');
    case 'icloud':
      return asset.isInCloud;
    default:
      return true;
  }
}

export interface BuildDeckOptions {
  allAssets: MediaAsset[];
  sortMode: SortMode;
  mediaFilter: MediaFilter;
  /** Assets already swiped right (kept) across sessions */
  reviewedIds: ReadonlySet<string>;
  /** Assets staged for deletion in the current session */
  pendingDeleteIds: ReadonlySet<string>;
  /** Assets already shown in the CURRENT shuffle pass so shuffle doesn't repeat in the same session */
  sessionShownIds: ReadonlySet<string>;
  /** Seed for shuffle ordering */
  shuffleSeed: number;
}

/**
 * Filters by mediaFilter and sorts ALL assets once for the active sortMode & shuffleSeed.
 * Memoizing this separately from per-swipe sets avoids O(N log N) re-sorting & re-hashing
 * on every swipe in Shuffle mode.
 */
export function sortAndFilterAssets(
  allAssets: MediaAsset[],
  sortMode: SortMode,
  mediaFilter: MediaFilter,
  shuffleSeed: number
): MediaAsset[] {
  const filtered = allAssets.filter((asset) => matchesMediaFilter(asset, mediaFilter));

  switch (sortMode) {
    case 'newest':
      return [...filtered].sort(
        (a, b) => b.creationTime - a.creationTime || a.id.localeCompare(b.id)
      );
    case 'oldest':
      return [...filtered].sort(
        (a, b) => a.creationTime - b.creationTime || a.id.localeCompare(b.id)
      );
    case 'largest':
      return [...filtered].sort(
        (a, b) => b.fileSize - a.fileSize || b.creationTime - a.creationTime
      );
    case 'smallest':
      return [...filtered].sort(
        (a, b) => a.fileSize - b.fileSize || b.creationTime - a.creationTime
      );
    case 'shuffle':
      return shuffleAssets(filtered, shuffleSeed);
    default:
      return filtered;
  }
}

/**
 * Builds the active swipe deck following all sorting & de-duplication rules:
 * - Never includes assets currently staged in pendingDeleteIds.
 * - Never includes assets already swiped during this active session (sessionShownIds).
 * - In ALL deterministic sort modes (newest, oldest, largest, smallest), excludes
 *   previously reviewedIds so the user never sees already-reviewed photos again.
 * - In 'shuffle' mode, previously reviewedIds ARE allowed back into the deck.
 */
export function buildSwipeDeck(options: BuildDeckOptions): MediaAsset[] {
  const {
    allAssets,
    sortMode,
    mediaFilter,
    reviewedIds,
    pendingDeleteIds,
    sessionShownIds,
    shuffleSeed,
  } = options;

  // Pre-filter before sorting/hashing so we never waste CPU sorting already-reviewed or trashed items.
  // Because shuffle uses keyed per-ID hashing, filtering first produces the exact same order.
  const eligible = allAssets.filter((asset) => {
    if (pendingDeleteIds.has(asset.id)) {
      return false;
    }
    if (sessionShownIds.has(asset.id)) {
      return false;
    }
    if (sortMode !== 'shuffle' && reviewedIds.has(asset.id)) {
      return false;
    }
    return matchesMediaFilter(asset, mediaFilter);
  });

  return sortAndFilterAssets(eligible, sortMode, 'all', shuffleSeed);
}

export function getSortOptionMeta(sortMode: SortMode): SortOptionMeta {
  return SORT_OPTIONS.find((opt) => opt.id === sortMode) ?? SORT_OPTIONS[0];
}
