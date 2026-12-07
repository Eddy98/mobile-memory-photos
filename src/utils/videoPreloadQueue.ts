import { AssetDownloadState, MediaAsset } from '../types/media';

/** Number of upcoming videos (ahead of the current card) to keep preloaded & ready. */
export const DEFAULT_VIDEO_PRELOAD_AHEAD = 3;

/** How many cards ahead in the deck to scan when searching for upcoming videos. */
export const DEFAULT_VIDEO_LOOKAHEAD_CARDS = 12;

/** Maximum number of uncached iCloud videos to pre-download ahead (protects bandwidth). */
export const DEFAULT_MAX_ICLOUD_VIDEOS_AHEAD = 1;

export interface VideoPreloadTarget {
  asset: MediaAsset;
  /** Playable URI if already known (direct `ph://` or resolved `file://` / `https://`) */
  playableUri: string | null;
  /** True when the asset needs async URI resolution (e.g. iCloud download or Slo-Mo export) */
  needsAssetResolution: boolean;
  /** True for the currently active card at `cursorIndex` */
  isActive: boolean;
  /** 0 for active card, 1..N for upcoming videos in priority order */
  priority: number;
  /** True when the source is local on device (fast disk read, no network stalling) */
  isLocal: boolean;
}

export interface SelectVideosToPreloadOptions {
  sessionQueue: MediaAsset[];
  cursorIndex: number;
  downloadStates: Record<string, AssetDownloadState>;
  /** Respects user's Settings toggle for auto-downloading iCloud media */
  allowICloudAutoDownload: boolean;
  /** Number of upcoming videos to keep warm ahead of the current card (default 3) */
  maxUpcomingVideos?: number;
  /** Max cards ahead to scan for upcoming videos (default 12) */
  lookaheadCards?: number;
  /** Max upcoming iCloud videos allowed to auto-download in background (default 1) */
  maxICloudVideosAhead?: number;
}

/**
 * Selects the ordered set of videos that should be kept preloaded for instant playback
 * right after swiping:
 * - Priority 0: active card at `cursorIndex` (if it's a video)
 * - Priority 1..N: the next `maxUpcomingVideos` videos within `lookaheadCards` ahead
 *
 * Respects iCloud bandwidth limits by capping background iCloud pre-downloads and skipping
 * uncached iCloud videos entirely when `allowICloudAutoDownload` is false.
 */
export function selectVideosToPreload(
  options: SelectVideosToPreloadOptions
): VideoPreloadTarget[] {
  const {
    sessionQueue,
    cursorIndex,
    downloadStates,
    allowICloudAutoDownload,
    maxUpcomingVideos = DEFAULT_VIDEO_PRELOAD_AHEAD,
    lookaheadCards = DEFAULT_VIDEO_LOOKAHEAD_CARDS,
    maxICloudVideosAhead = DEFAULT_MAX_ICLOUD_VIDEOS_AHEAD,
  } = options;

  if (sessionQueue.length === 0 || cursorIndex < 0 || cursorIndex >= sessionQueue.length) {
    return [];
  }

  const targets: VideoPreloadTarget[] = [];
  const seenIds = new Set<string>();

  const buildTarget = (
    asset: MediaAsset,
    isActive: boolean,
    priority: number
  ): VideoPreloadTarget => {
    const dlState = downloadStates[asset.id];
    const resolvedUri = dlState?.status === 'error' ? undefined : dlState?.resolvedUri;
    const playableUri = resolvedUri || asset.videoUri || null;
    const isLocal =
      !asset.isInCloud ||
      Boolean(resolvedUri && (resolvedUri.startsWith('file://') || resolvedUri.startsWith('ph://')));
    const needsAssetResolution =
      !playableUri && dlState?.status !== 'error' && dlState?.status !== 'downloading';

    return {
      asset,
      playableUri,
      needsAssetResolution,
      isActive,
      priority,
      isLocal,
    };
  };

  // Priority 0: Active front card (if video)
  const activeCard = sessionQueue[cursorIndex];
  if (activeCard && activeCard.mediaType === 'video') {
    seenIds.add(activeCard.id);
    targets.push(buildTarget(activeCard, true, 0));
  }

  // Priority 1..N: Upcoming videos within the lookahead window
  let upcomingFound = 0;
  let icloudQueued = 0;
  const maxScanEnd = Math.min(sessionQueue.length, cursorIndex + 1 + lookaheadCards);

  for (let i = cursorIndex + 1; i < maxScanEnd && upcomingFound < maxUpcomingVideos; i += 1) {
    const item = sessionQueue[i];
    if (!item || item.mediaType !== 'video' || seenIds.has(item.id)) {
      continue;
    }

    const dlState = downloadStates[item.id];
    const hasDownloadedLocalFile = Boolean(
      dlState?.resolvedUri && dlState.resolvedUri.startsWith('file://')
    );

    // If this upcoming video is stored in iCloud and not yet downloaded to a local file
    // (including Expo Go `ph://` handles probed as iCloud), honor the user's auto-download
    // preference and cap background iCloud video preloads.
    if (item.isInCloud && !hasDownloadedLocalFile) {
      if (!allowICloudAutoDownload) {
        continue;
      }
      if (icloudQueued >= maxICloudVideosAhead) {
        continue;
      }
      icloudQueued += 1;
    }

    seenIds.add(item.id);
    upcomingFound += 1;
    targets.push(buildTarget(item, false, upcomingFound));
  }

  return targets;
}

export interface PoolDiff {
  /** Pool asset IDs no longer in the active + upcoming window (evict first to free decoders) */
  evictIds: string[];
  /** Asset IDs that should exist in the pool in priority order */
  keepIds: string[];
}

/**
 * Computes which video players should be evicted vs kept when the deck advances.
 */
export function computeVideoPoolDiff(
  currentPoolIds: Iterable<string>,
  desiredIds: string[]
): PoolDiff {
  const desiredSet = new Set(desiredIds);
  const evictIds: string[] = [];

  for (const existingId of currentPoolIds) {
    if (!desiredSet.has(existingId)) {
      evictIds.push(existingId);
    }
  }

  return {
    evictIds,
    keepIds: desiredIds,
  };
}
