import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import {
  AppPreferences,
  AssetDownloadState,
  DEFAULT_PREFERENCES,
  LibraryPermissionStatus,
  MediaAsset,
  MediaFilter,
  SessionDeletionSummary,
  SortMode,
  SwipeHistoryEntry,
} from '../types/media';
import { buildSwipeDeck, matchesMediaFilter } from '../utils/sorting';
import { selectVideosToPreload } from '../utils/videoPreloadQueue';
import { createDemoAssets } from '../services/demoAssets';
import {
  isNativeVideoPoolingSupported,
  videoPreloadPool,
} from '../services/videoPreloadPool';
import {
  BatchDeleteOutcome,
  cancelAssetDownload,
  clearTemporaryMediaCache,
  deleteAssetsInBatch,
  detectBestBackend,
  fetchAllLibraryAssets,
  getAssetThumbnailUri,
  getLibraryPermissionStatus,
  MediaBackendMode,
  openLimitedAccessPicker,
  prefetchImagesIntoMemory,
  prefetchUpcomingThumbnails,
  probeAssetIsInCloud,
  requestLibraryPermission,
  resolveAssetForViewing,
  resolveLocalFileUri,
  resolveVideoPlaybackFallbackUri,
  setAssetFavoriteStatus,
  subscribeToNativeDownloadProgress,
} from '../services/mediaLibraryService';
import { loadPersistedState, savePersistedState } from '../services/storageService';

export interface CleanerContextValue {
  backend: MediaBackendMode;
  isDemoMode: boolean;
  permissionStatus: LibraryPermissionStatus;
  isHydrating: boolean;
  isIndexingLibrary: boolean;
  isRebuildingDeck: boolean;
  rebuildingLabel: string | null;
  indexingProgress: { loaded: number; total: number };
  allAssets: MediaAsset[];
  /** Active top 3 cards ready to render (O(1) slice — never copies the entire library) */
  visibleCards: MediaAsset[];
  /** Number of remaining cards in the current filtered/sorted queue */
  remainingCount: number;
  pendingDeletes: MediaAsset[];
  pendingFreedBytes: number;
  lifetimeFreedBytes: number;
  lifetimeDeletedCount: number;
  reviewedCount: number;
  isAssetReviewed: (assetId: string) => boolean;
  undoCount: number;
  canUndo: boolean;
  preferences: AppPreferences;
  downloadStates: Record<string, AssetDownloadState>;
  thumbnailUris: Record<string, string>;
  lastDeletionSummary: SessionDeletionSummary | null;
  dismissDeletionSummary: () => void;
  requestPermission: () => Promise<void>;
  openLimitedPicker: () => Promise<void>;
  enterDemoMode: () => void;
  exitDemoMode: () => Promise<void>;
  reloadLibrary: () => Promise<void>;
  swipeRight: (asset: MediaAsset) => void;
  swipeLeft: (asset: MediaAsset) => void;
  undoLastSwipe: () => SwipeHistoryEntry | null;
  restoreFromTrash: (assetId: string) => void;
  clearTrashBin: () => void;
  confirmBatchDelete: () => Promise<BatchDeleteOutcome>;
  ensureAssetLoaded: (asset: MediaAsset, forceNetwork?: boolean) => Promise<void>;
  ensureThumbnailLoaded: (asset: MediaAsset) => Promise<void>;
  requestFallbackVideoUri: (
    asset: MediaAsset,
    stage?: 'export' | 'cacheCopy'
  ) => Promise<string | null>;
  getLocalFileUri: (asset: MediaAsset) => Promise<string | null>;
  toggleAssetFavorite: (asset: MediaAsset) => Promise<boolean>;
  handleImageLoadError: (asset: MediaAsset) => void;
  setSortMode: (mode: SortMode) => void;
  setMediaFilter: (filter: MediaFilter) => void;
  reshuffleDeck: () => void;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  resetReviewedHistory: () => void;
  clearAppCache: () => Promise<void>;
}

const CleanerContext = createContext<CleanerContextValue | null>(null);

export function CleanerProvider({ children }: { children: React.ReactNode }) {
  const initialBackend = useMemo(() => detectBestBackend(), []);
  const [backend, setBackend] = useState<MediaBackendMode>(initialBackend);
  const [permissionStatus, setPermissionStatus] = useState<LibraryPermissionStatus>(
    initialBackend === 'demo' ? 'granted' : 'undetermined'
  );
  const [isHydrating, setIsHydrating] = useState(true);
  const [isIndexingLibrary, setIsIndexingLibrary] = useState(false);
  const [isRebuildingDeck, setIsRebuildingDeck] = useState(false);
  const [rebuildingLabel, setRebuildingLabel] = useState<string | null>(null);
  const [indexingProgress, setIndexingProgress] = useState({ loaded: 0, total: 0 });

  const [allAssets, setAllAssets] = useState<MediaAsset[]>([]);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [lifetimeFreedBytes, setLifetimeFreedBytes] = useState(0);
  const [lifetimeDeletedCount, setLifetimeDeletedCount] = useState(0);
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now() & 0x7fffffff);

  // O(1) swipe performance: keep large ID sets and undo stack in refs so swiping NEVER
  // clones a 5,000-item Set or re-filters a 20,000-item library array!
  const reviewedIdsRef = useRef<Set<string>>(new Set());
  const sessionShownIdsRef = useRef<Set<string>>(new Set());
  const historyRef = useRef<SwipeHistoryEntry[]>([]);
  const pendingDeleteIdsRef = useRef<string[]>([]);

  const [reviewedCount, setReviewedCount] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const [sessionQueue, setSessionQueue] = useState<MediaAsset[]>([]);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [queueEpoch, setQueueEpoch] = useState(0);
  const [videoPoolResumeEpoch, setVideoPoolResumeEpoch] = useState(0);

  const [downloadStates, setDownloadStates] = useState<Record<string, AssetDownloadState>>({});
  const [thumbnailUris, setThumbnailUris] = useState<Record<string, string>>({});
  const [lastDeletionSummary, setLastDeletionSummary] =
    useState<SessionDeletionSummary | null>(null);

  const isHydratedRef = useRef(false);
  const inflightThumbnailsRef = useRef<Set<string>>(new Set());
  const inflightMediaRef = useRef<Set<string>>(new Set());
  const probedCloudIdsRef = useRef<Set<string>>(new Set());
  const knownCloudIdsRef = useRef<Set<string>>(new Set());
  const downloadStatesRef = useRef<Record<string, AssetDownloadState>>({});
  const thumbnailUrisRef = useRef<Record<string, string>>({});
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestLifetimeRef = useRef({ bytes: 0, count: 0 });
  const latestPreferencesRef = useRef<AppPreferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    downloadStatesRef.current = downloadStates;
  }, [downloadStates]);

  useEffect(() => {
    thumbnailUrisRef.current = thumbnailUris;
  }, [thumbnailUris]);

  useEffect(() => {
    pendingDeleteIdsRef.current = pendingDeleteIds;
  }, [pendingDeleteIds]);

  useEffect(() => {
    latestLifetimeRef.current = { bytes: lifetimeFreedBytes, count: lifetimeDeletedCount };
  }, [lifetimeFreedBytes, lifetimeDeletedCount]);

  useEffect(() => {
    latestPreferencesRef.current = preferences;
  }, [preferences]);

  const schedulePersist = useCallback((immediate = false) => {
    if (!isHydratedRef.current) {
      return;
    }
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const flush = () => {
      void savePersistedState({
        reviewedIds: Array.from(reviewedIdsRef.current),
        pendingDeleteIds: pendingDeleteIdsRef.current,
        lifetimeFreedBytes: latestLifetimeRef.current.bytes,
        lifetimeDeletedCount: latestLifetimeRef.current.count,
        preferences: latestPreferencesRef.current,
      });
    };
    if (immediate) {
      flush();
    } else {
      saveTimerRef.current = setTimeout(flush, 900);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  // Subscribe to real-time iOS PhotoKit iCloud download progress events
  useEffect(() => {
    const unsubscribe = subscribeToNativeDownloadProgress((assetId, progress) => {
      setDownloadStates((prev) => {
        const current = prev[assetId];
        if (current?.status === 'ready') {
          return prev;
        }
        return {
          ...prev,
          [assetId]: {
            status: 'downloading',
            progress,
            resolvedUri: current?.resolvedUri,
          },
        };
      });
    });
    return unsubscribe;
  }, []);

  const loadAssetsForBackend = useCallback(async (activeBackend: MediaBackendMode) => {
    setIsIndexingLibrary(true);
    setIndexingProgress({ loaded: 0, total: 0 });
    try {
      if (activeBackend === 'demo') {
        const demo = createDemoAssets();
        setAllAssets(demo);
        const thumbs: Record<string, string> = {};
        for (const item of demo) {
          if (item.thumbnailUri) {
            thumbs[item.id] = item.thumbnailUri;
          }
        }
        setThumbnailUris(thumbs);
        setIndexingProgress({ loaded: demo.length, total: demo.length });
        return;
      }

      const items = await fetchAllLibraryAssets(activeBackend, (loaded, total) => {
        setIndexingProgress({ loaded, total });
      });
      setAllAssets(items);
    } finally {
      setIsIndexingLibrary(false);
    }
  }, []);

  // Hydrate persisted state and check permissions on startup
  useEffect(() => {
    let cancelled = false;
    async function init() {
      const persisted = await loadPersistedState();
      if (cancelled) return;

      reviewedIdsRef.current = new Set(persisted.reviewedIds);
      pendingDeleteIdsRef.current = persisted.pendingDeleteIds;
      latestLifetimeRef.current = {
        bytes: persisted.lifetimeFreedBytes,
        count: persisted.lifetimeDeletedCount,
      };
      latestPreferencesRef.current = persisted.preferences;

      setReviewedCount(reviewedIdsRef.current.size);
      setPendingDeleteIds(persisted.pendingDeleteIds);
      setLifetimeFreedBytes(persisted.lifetimeFreedBytes);
      setLifetimeDeletedCount(persisted.lifetimeDeletedCount);
      setPreferences(persisted.preferences);
      isHydratedRef.current = true;

      const perm = await getLibraryPermissionStatus(initialBackend);
      if (cancelled) return;
      setPermissionStatus(perm);
      setIsHydrating(false);

      if (perm === 'granted' || perm === 'limited') {
        await loadAssetsForBackend(initialBackend);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [initialBackend, loadAssetsForBackend]);

  // Re-check photo permissions whenever the user returns from iOS Settings after enabling access
  useEffect(() => {
    if (backend === 'demo') {
      return;
    }
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        return;
      }
      if (permissionStatus === 'denied' || permissionStatus === 'undetermined') {
        void getLibraryPermissionStatus(backend).then((freshStatus) => {
          if (freshStatus !== permissionStatus) {
            setPermissionStatus(freshStatus);
            if (freshStatus === 'granted' || freshStatus === 'limited') {
              void loadAssetsForBackend(backend);
            }
          }
        });
      }
    });
    return () => {
      sub.remove();
    };
  }, [backend, permissionStatus, loadAssetsForBackend]);

  // Free idle native video decoders when backgrounded; re-warm upcoming videos on resume
  useEffect(() => {
    if (!isNativeVideoPoolingSupported()) {
      return;
    }
    let wasBackgrounded = false;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        wasBackgrounded = true;
        videoPreloadPool.clearUnclaimed();
      } else if (nextState === 'active' && wasBackgrounded) {
        wasBackgrounded = false;
        setVideoPoolResumeEpoch((e) => e + 1);
      }
    });
    return () => {
      sub.remove();
      videoPreloadPool.clearUnclaimed();
    };
  }, []);

  // Rebuild `sessionQueue` ONLY when library, sort mode, filter, shuffle seed, or explicit
  // queueEpoch changes (NEVER on normal swipes or Undo!).
  // Defer computation past the next paint frame so any "Shuffling…" / "Sorting…" spinner
  // actually renders on screen BEFORE heavy sorting runs on huge libraries.
  useEffect(() => {
    let cancelled = false;
    let rafId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const runRebuild = () => {
      if (cancelled) return;
      const nextQueue = buildSwipeDeck({
        allAssets,
        sortMode: preferences.sortMode,
        mediaFilter: preferences.mediaFilter,
        reviewedIds: reviewedIdsRef.current,
        pendingDeleteIds: new Set(pendingDeleteIdsRef.current),
        sessionShownIds: sessionShownIdsRef.current,
        shuffleSeed,
      });
      if (cancelled) return;
      setSessionQueue(nextQueue);
      setCursorIndex(0);
      setIsRebuildingDeck(false);
      setRebuildingLabel(null);
    };

    const scheduleAfterPaint = () => {
      timerId = setTimeout(runRebuild, 0);
    };

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(scheduleAfterPaint);
    } else {
      scheduleAfterPaint();
    }

    return () => {
      cancelled = true;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [allAssets, preferences.sortMode, preferences.mediaFilter, shuffleSeed, queueEpoch]);

  const assetById = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const asset of allAssets) {
      map.set(asset.id, asset);
    }
    return map;
  }, [allAssets]);

  const pendingDeletes = useMemo(() => {
    const list: MediaAsset[] = [];
    for (const id of pendingDeleteIds) {
      const found = assetById.get(id);
      if (found) {
        list.push(found);
      }
    }
    return list;
  }, [pendingDeleteIds, assetById]);

  const pendingFreedBytes = useMemo(
    () => pendingDeletes.reduce((acc, item) => acc + item.fileSize, 0),
    [pendingDeletes]
  );

  // O(1) top-3 visible slice — never iterates the full library on swipe!
  const visibleCards = useMemo(
    () => sessionQueue.slice(cursorIndex, cursorIndex + 3),
    [sessionQueue, cursorIndex]
  );

  const remainingCount = Math.max(0, sessionQueue.length - cursorIndex);

  const isAssetReviewed = useCallback((assetId: string) => {
    return reviewedIdsRef.current.has(assetId);
  }, []);

  const ensureThumbnailLoaded = useCallback(
    async (asset: MediaAsset) => {
      // Fast path: assets that already have a direct thumbnailUri (e.g. iOS `ph://` or demo)
      // need ZERO async bridge call and ZERO setState re-render!
      if (
        asset.thumbnailUri ||
        thumbnailUrisRef.current[asset.id] ||
        inflightThumbnailsRef.current.has(asset.id)
      ) {
        return;
      }
      inflightThumbnailsRef.current.add(asset.id);
      try {
        const uri = await getAssetThumbnailUri(backend, asset, 480);
        if (uri) {
          setThumbnailUris((prev) => (prev[asset.id] ? prev : { ...prev, [asset.id]: uri }));
        }
      } finally {
        inflightThumbnailsRef.current.delete(asset.id);
      }
    },
    [backend]
  );

  const ensureAssetLoaded = useCallback(
    async (asset: MediaAsset, forceNetwork = false) => {
      // Fast path: direct iOS `ph://` photo or video in Expo Go (and local demo photos)
      // already have their display/playback URI directly on `asset` — skip setState storm!
      const hasDirectUri =
        asset.mediaType === 'photo'
          ? Boolean(asset.uri) && !asset.isInCloud
          : Boolean(asset.videoUri) && !asset.isInCloud;

      if (!forceNetwork && hasDirectUri) {
        return;
      }

      const existing = downloadStatesRef.current[asset.id];
      if (
        !forceNetwork &&
        (existing?.status === 'ready' || inflightMediaRef.current.has(asset.id))
      ) {
        return;
      }

      inflightMediaRef.current.add(asset.id);

      void ensureThumbnailLoaded(asset);

      setDownloadStates((prev) => ({
        ...prev,
        [asset.id]: {
          status: 'downloading',
          progress: asset.isInCloud ? 0.05 : 0.5,
          resolvedUri: prev[asset.id]?.resolvedUri,
        },
      }));

      try {
        const allowNetwork = forceNetwork || latestPreferencesRef.current.downloadICloudOnCellular;
        const resolved = await resolveAssetForViewing(
          backend,
          asset,
          allowNetwork,
          (progress) => {
            setDownloadStates((prev) => ({
              ...prev,
              [asset.id]: {
                status: 'downloading',
                progress,
                resolvedUri: prev[asset.id]?.resolvedUri,
              },
            }));
          }
        );

        setDownloadStates((prev) => ({
          ...prev,
          [asset.id]: {
            status: 'ready',
            progress: 1,
            resolvedUri: resolved.uri,
          },
        }));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load media.';
        if (message.includes('CANCELLED')) {
          setDownloadStates((prev) => {
            const next = { ...prev };
            delete next[asset.id];
            return next;
          });
          return;
        }
        setDownloadStates((prev) => ({
          ...prev,
          [asset.id]: {
            status: 'error',
            progress: 0,
            errorMessage:
              message === 'ICLOUD_NETWORK_REQUIRED'
                ? 'Stored in iCloud — tap Download to fetch'
                : 'Could not download from iCloud — check connection',
          },
        }));
      } finally {
        inflightMediaRef.current.delete(asset.id);
      }
    },
    [backend, ensureThumbnailLoaded]
  );

  const requestFallbackVideoUri = useCallback(
    async (
      asset: MediaAsset,
      stage: 'export' | 'cacheCopy' = 'export'
    ): Promise<string | null> => {
      const uri = await resolveVideoPlaybackFallbackUri(backend, asset, stage);
      if (uri) {
        setDownloadStates((prev) => ({
          ...prev,
          [asset.id]: {
            status: 'ready',
            progress: 1,
            resolvedUri: uri,
          },
        }));
      }
      return uri;
    },
    [backend]
  );

  const getLocalFileUri = useCallback(
    async (asset: MediaAsset): Promise<string | null> => {
      return await resolveLocalFileUri(backend, asset);
    },
    [backend]
  );

  const toggleAssetFavorite = useCallback(
    async (asset: MediaAsset): Promise<boolean> => {
      const nextFav = !asset.isFavorite;
      const ok = await setAssetFavoriteStatus(backend, asset, nextFav);
      if (ok) {
        setAllAssets((prev) =>
          prev.map((item) =>
            item.id === asset.id ? { ...item, isFavorite: nextFav } : item
          )
        );
        setSessionQueue((prev) =>
          prev.map((item) =>
            item.id === asset.id ? { ...item, isFavorite: nextFav } : item
          )
        );
      }
      return ok;
    },
    [backend]
  );

  const handleImageLoadError = useCallback(
    (asset: MediaAsset) => {
      const currentUri = downloadStatesRef.current[asset.id]?.resolvedUri;
      if (currentUri && currentUri.startsWith('file://')) {
        return;
      }
      void resolveLocalFileUri(backend, asset).then((fileUri) => {
        if (!fileUri) return;
        setThumbnailUris((prev) => ({ ...prev, [asset.id]: fileUri }));
        setDownloadStates((prev) => ({
          ...prev,
          [asset.id]: {
            status: 'ready',
            progress: 1,
            resolvedUri: fileUri,
          },
        }));
      });
    },
    [backend]
  );

  // Only trigger async loading for assets that actually need it (native-ios, iCloud, Slo-Mo, web)
  useEffect(() => {
    if (visibleCards.length === 0) {
      return;
    }
    let cancelled = false;
    const front = visibleCards[0];
    const nextPhoto = visibleCards[1];

    const timer = setTimeout(() => {
      if (cancelled) return;
      void ensureAssetLoaded(front);
      if (nextPhoto && nextPhoto.mediaType === 'photo') {
        void ensureAssetLoaded(nextPhoto);
      }

      // Prefetch only non-ph:// web/cached thumbnails (never `ph://`, which triggers 48MP decode!)
      const upcoming = sessionQueue.slice(cursorIndex + 1, cursorIndex + 7);
      const nonPhUris: string[] = [];
      for (const item of upcoming) {
        void ensureThumbnailLoaded(item);
        const candidate = thumbnailUrisRef.current[item.id] || item.thumbnailUri || item.uri;
        if (candidate && !candidate.startsWith('ph://')) {
          nonPhUris.push(candidate);
        }
      }
      if (nonPhUris.length > 0) {
        prefetchImagesIntoMemory(nonPhUris);
      }

      if (backend === 'native-ios') {
        void prefetchUpcomingThumbnails(
          backend,
          upcoming.map((item) => item.id)
        );
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visibleCards, sessionQueue, cursorIndex, backend, ensureAssetLoaded, ensureThumbnailLoaded]);

  // Compact signature that changes ONLY when a video in the active + 12-card lookahead window
  // gains a resolved URI, changes iCloud status, or enters an error state (ignores progress ticks).
  const upcomingVideoUriSignature = useMemo(() => {
    const end = Math.min(sessionQueue.length, cursorIndex + 13);
    const parts: string[] = [];
    for (let i = cursorIndex; i < end; i += 1) {
      const item = sessionQueue[i];
      if (item?.mediaType === 'video') {
        const dl = downloadStates[item.id];
        const resolved = dl?.resolvedUri ?? '';
        const errFlag = dl?.status === 'error' ? 'e' : '';
        const cloudFlag = item.isInCloud ? 'c' : 'l';
        parts.push(`${item.id}:${resolved}:${errFlag}:${cloudFlag}`);
      }
    }
    return parts.join('|');
  }, [sessionQueue, cursorIndex, downloadStates]);

  // Smart dual-lane lookahead video preloading:
  // - In Expo Go, first runs a ~2ms zero-network `getIsInCloud()` probe on upcoming videos so
  //   iCloud videos NEVER flood Wi-Fi or block local SSD videos.
  // - Keeps up to 3 upcoming local videos pre-buffered in parallel + at most 1 polite iCloud video.
  useEffect(() => {
    if (
      sessionQueue.length === 0 ||
      cursorIndex >= sessionQueue.length ||
      upcomingVideoUriSignature.length === 0
    ) {
      videoPreloadPool.syncTargets([]);
      return;
    }

    let cancelled = false;
    let resolveTimer: ReturnType<typeof setTimeout> | null = null;

    const runSync = async () => {
      // On Expo Go (`expo-media-library`), check zero-network `getIsInCloud()` for unprobed
      // videos in the lookahead window (~2ms each) before deciding local vs iCloud preload lanes.
      if (backend === 'expo-media-library') {
        const windowEnd = Math.min(sessionQueue.length, cursorIndex + 13);
        const unprobed: MediaAsset[] = [];
        for (let i = cursorIndex; i < windowEnd && unprobed.length < 4; i += 1) {
          const item = sessionQueue[i];
          if (item?.mediaType === 'video' && !probedCloudIdsRef.current.has(item.id)) {
            unprobed.push(item);
          }
        }

        if (unprobed.length > 0) {
          const results = await Promise.all(
            unprobed.map(async (video) => ({
              id: video.id,
              inCloud: await probeAssetIsInCloud(backend, video),
            }))
          );
          if (cancelled) return;

          const newlyDiscoveredCloud = new Set<string>();
          for (const res of results) {
            probedCloudIdsRef.current.add(res.id);
            if (res.inCloud) {
              knownCloudIdsRef.current.add(res.id);
              newlyDiscoveredCloud.add(res.id);
            }
          }

          if (newlyDiscoveredCloud.size > 0) {
            setSessionQueue((prev) =>
              prev.map((item) =>
                newlyDiscoveredCloud.has(item.id) && !item.isInCloud
                  ? { ...item, isInCloud: true }
                  : item
              )
            );
          }
        }
      }

      if (cancelled) return;

      // Apply any known probed iCloud flags immediately for this pass
      const windowEnd = Math.min(sessionQueue.length, cursorIndex + 13);
      const effectiveQueueSlice = sessionQueue.slice(cursorIndex, windowEnd).map((item) =>
        item.mediaType === 'video' && !item.isInCloud && knownCloudIdsRef.current.has(item.id)
          ? { ...item, isInCloud: true }
          : item
      );

      const targets = selectVideosToPreload({
        sessionQueue: effectiveQueueSlice,
        cursorIndex: 0,
        downloadStates: downloadStatesRef.current,
        allowICloudAutoDownload: preferences.downloadICloudOnCellular,
      });

      const poolRequests = targets
        .filter((t) => Boolean(t.playableUri))
        .map((t) => ({
          assetId: t.asset.id,
          uri: t.playableUri!,
          isActive: t.isActive,
          isLocal: t.isLocal,
        }));

      if (videoPoolResumeEpoch >= 0) {
        videoPreloadPool.syncTargets(poolRequests, {
          resolveFallbackUri: async (assetId: string) => {
            const asset = assetById.get(assetId);
            if (!asset) {
              return null;
            }
            return await requestFallbackVideoUri(asset, 'export');
          },
        });
      }

      // Pre-resolve upcoming videos that need async URI export/download (e.g. Slo-Mo or up to
      // 1 upcoming iCloud video on native-ios when auto-download is enabled), after a brief
      // grace delay so the currently visible card always gets priority.
      const upcomingNeedingResolve = targets.filter((t) => !t.isActive && t.needsAssetResolution);
      if (upcomingNeedingResolve.length === 0) {
        return;
      }

      resolveTimer = setTimeout(() => {
        if (cancelled) return;
        void (async () => {
          for (const target of upcomingNeedingResolve) {
            if (cancelled) return;
            await ensureAssetLoaded(target.asset);
          }
        })();
      }, 220);
    };

    void runSync();

    return () => {
      cancelled = true;
      if (resolveTimer !== null) {
        clearTimeout(resolveTimer);
      }
    };
  }, [
    backend,
    sessionQueue,
    cursorIndex,
    upcomingVideoUriSignature,
    preferences.downloadICloudOnCellular,
    videoPoolResumeEpoch,
    assetById,
    ensureAssetLoaded,
    requestFallbackVideoUri,
  ]);

  const requestPermission = useCallback(async () => {
    const status = await requestLibraryPermission(backend);
    setPermissionStatus(status);
    if (status === 'granted' || status === 'limited') {
      await loadAssetsForBackend(backend);
    }
  }, [backend, loadAssetsForBackend]);

  const openLimitedPicker = useCallback(async () => {
    await openLimitedAccessPicker(backend);
    setTimeout(() => {
      void loadAssetsForBackend(backend);
    }, 800);
  }, [backend, loadAssetsForBackend]);

  const enterDemoMode = useCallback(() => {
    videoPreloadPool.clearUnclaimed();
    setBackend('demo');
    setPermissionStatus('granted');
    historyRef.current = [];
    sessionShownIdsRef.current = new Set();
    setUndoCount(0);
    setDownloadStates({});
    void loadAssetsForBackend('demo');
  }, [loadAssetsForBackend]);

  const exitDemoMode = useCallback(async () => {
    videoPreloadPool.clearUnclaimed();
    const realBackend = detectBestBackend();
    setBackend(realBackend);
    historyRef.current = [];
    sessionShownIdsRef.current = new Set();
    setUndoCount(0);
    setDownloadStates({});
    const status = await getLibraryPermissionStatus(realBackend);
    setPermissionStatus(status);
    if (status === 'granted' || status === 'limited') {
      await loadAssetsForBackend(realBackend);
    } else {
      setAllAssets([]);
    }
  }, [loadAssetsForBackend]);

  const reloadLibrary = useCallback(async () => {
    await loadAssetsForBackend(backend);
  }, [backend, loadAssetsForBackend]);

  const swipeRight = useCallback(
    (asset: MediaAsset) => {
      if (sessionShownIdsRef.current.has(asset.id)) {
        return;
      }
      cancelAssetDownload(backend, asset.id);
      const wasPreviouslyReviewed = reviewedIdsRef.current.has(asset.id);

      historyRef.current.push({
        asset,
        decision: 'keep',
        timestamp: Date.now(),
        wasPreviouslyReviewed,
      });

      sessionShownIdsRef.current.add(asset.id);
      if (!wasPreviouslyReviewed) {
        reviewedIdsRef.current.add(asset.id);
        setReviewedCount(reviewedIdsRef.current.size);
      }

      setUndoCount(historyRef.current.length);
      setCursorIndex((prev) => prev + 1);
      schedulePersist(false);
    },
    [backend, schedulePersist]
  );

  const swipeLeft = useCallback(
    (asset: MediaAsset) => {
      if (sessionShownIdsRef.current.has(asset.id)) {
        return;
      }
      cancelAssetDownload(backend, asset.id);
      const wasPreviouslyReviewed = reviewedIdsRef.current.has(asset.id);

      historyRef.current.push({
        asset,
        decision: 'delete',
        timestamp: Date.now(),
        wasPreviouslyReviewed,
      });

      sessionShownIdsRef.current.add(asset.id);
      setPendingDeleteIds((prev) => {
        if (prev.includes(asset.id)) return prev;
        const next = [...prev, asset.id];
        pendingDeleteIdsRef.current = next;
        return next;
      });

      setUndoCount(historyRef.current.length);
      setCursorIndex((prev) => prev + 1);
      schedulePersist(false);
    },
    [backend, schedulePersist]
  );

  const undoLastSwipe = useCallback((): SwipeHistoryEntry | null => {
    if (historyRef.current.length === 0) {
      return null;
    }

    const last = historyRef.current.pop()!;
    sessionShownIdsRef.current.delete(last.asset.id);

    if (last.decision === 'delete') {
      setPendingDeleteIds((prev) => {
        const next = prev.filter((id) => id !== last.asset.id);
        pendingDeleteIdsRef.current = next;
        return next;
      });
    } else if (!last.wasPreviouslyReviewed) {
      reviewedIdsRef.current.delete(last.asset.id);
      setReviewedCount(reviewedIdsRef.current.size);
    }

    setUndoCount(historyRef.current.length);

    if (!matchesMediaFilter(last.asset, latestPreferencesRef.current.mediaFilter)) {
      setPreferences((prev) => ({ ...prev, mediaFilter: 'all' }));
      setQueueEpoch((e) => e + 1);
    } else if (
      cursorIndex > 0 &&
      sessionQueue[cursorIndex - 1]?.id === last.asset.id
    ) {
      // Fast O(1) cursor step-back!
      setCursorIndex((prev) => Math.max(0, prev - 1));
    } else {
      // Restoring an item from before a filter/sort change — place it directly on top
      const existingIdx = sessionQueue.findIndex((item) => item.id === last.asset.id);
      const insertAt =
        existingIdx !== -1 && existingIdx < cursorIndex ? cursorIndex - 1 : cursorIndex;
      setSessionQueue((prev) => {
        const filtered = prev.filter((item) => item.id !== last.asset.id);
        return [
          ...filtered.slice(0, insertAt),
          last.asset,
          ...filtered.slice(insertAt),
        ];
      });
      if (insertAt !== cursorIndex) {
        setCursorIndex(insertAt);
      }
    }

    schedulePersist(false);
    return last;
  }, [cursorIndex, sessionQueue, schedulePersist]);

  const restoreFromTrash = useCallback(
    (assetId: string) => {
      setPendingDeleteIds((prev) => {
        const next = prev.filter((id) => id !== assetId);
        pendingDeleteIdsRef.current = next;
        return next;
      });
      sessionShownIdsRef.current.delete(assetId);
      historyRef.current = historyRef.current.filter((entry) => entry.asset.id !== assetId);
      setUndoCount(historyRef.current.length);
      setQueueEpoch((e) => e + 1);
      schedulePersist(true);
    },
    [schedulePersist]
  );

  const clearTrashBin = useCallback(() => {
    const idsToRestore = new Set(pendingDeleteIdsRef.current);
    pendingDeleteIdsRef.current = [];
    setPendingDeleteIds([]);
    for (const id of idsToRestore) {
      sessionShownIdsRef.current.delete(id);
    }
    historyRef.current = historyRef.current.filter((entry) => !idsToRestore.has(entry.asset.id));
    setUndoCount(historyRef.current.length);
    setQueueEpoch((e) => e + 1);
    schedulePersist(true);
  }, [schedulePersist]);

  const confirmBatchDelete = useCallback(async (): Promise<BatchDeleteOutcome> => {
    if (pendingDeletes.length === 0) {
      return { deleted: true, deletedCount: 0, cancelled: false };
    }

    const ids = pendingDeletes.map((item) => item.id);
    const bytesToFree = pendingDeletes.reduce((acc, item) => acc + item.fileSize, 0);

    const outcome = await deleteAssetsInBatch(backend, ids);
    if (outcome.deleted) {
      const deletedSet = new Set(ids);
      pendingDeleteIdsRef.current = [];
      setPendingDeleteIds([]);

      for (const id of deletedSet) {
        reviewedIdsRef.current.delete(id);
        sessionShownIdsRef.current.delete(id);
      }
      historyRef.current = historyRef.current.filter(
        (entry) => !deletedSet.has(entry.asset.id)
      );

      latestLifetimeRef.current = {
        bytes: latestLifetimeRef.current.bytes + bytesToFree,
        count: latestLifetimeRef.current.count + ids.length,
      };

      setReviewedCount(reviewedIdsRef.current.size);
      setUndoCount(historyRef.current.length);
      setAllAssets((prev) => prev.filter((item) => !deletedSet.has(item.id)));
      setLifetimeFreedBytes(latestLifetimeRef.current.bytes);
      setLifetimeDeletedCount(latestLifetimeRef.current.count);
      setLastDeletionSummary({
        deletedCount: ids.length,
        freedBytes: bytesToFree,
        completedAt: Date.now(),
      });
      schedulePersist(true);
    }
    return outcome;
  }, [backend, pendingDeletes, schedulePersist]);

  const setSortMode = useCallback(
    (mode: SortMode) => {
      if (mode === latestPreferencesRef.current.sortMode && mode !== 'shuffle') {
        return;
      }
      if (allAssets.length > 0) {
        setIsRebuildingDeck(true);
        setRebuildingLabel(
          mode === 'shuffle'
            ? `Shuffling ${allAssets.length.toLocaleString()} items…`
            : 'Sorting your library…'
        );
      }
      setPreferences((prev) => {
        const next = { ...prev, sortMode: mode };
        latestPreferencesRef.current = next;
        return next;
      });
      if (mode === 'shuffle') {
        sessionShownIdsRef.current = new Set();
        setShuffleSeed(
          (prev) => ((prev ^ Date.now() ^ Math.floor(Math.random() * 1_000_000)) + 1) & 0x7fffffff
        );
      }
      schedulePersist(true);
    },
    [allAssets.length, schedulePersist]
  );

  const setMediaFilter = useCallback(
    (filter: MediaFilter) => {
      if (filter === latestPreferencesRef.current.mediaFilter) {
        return;
      }
      if (allAssets.length > 0) {
        setIsRebuildingDeck(true);
        setRebuildingLabel('Applying filter…');
      }
      setPreferences((prev) => {
        const next = { ...prev, mediaFilter: filter };
        latestPreferencesRef.current = next;
        return next;
      });
      schedulePersist(true);
    },
    [allAssets.length, schedulePersist]
  );

  const reshuffleDeck = useCallback(() => {
    if (allAssets.length > 0) {
      setIsRebuildingDeck(true);
      setRebuildingLabel(`Shuffling ${allAssets.length.toLocaleString()} items…`);
    }
    sessionShownIdsRef.current = new Set();
    setShuffleSeed(
      (prev) => ((prev ^ Date.now() ^ Math.floor(Math.random() * 1_000_000)) + 1) & 0x7fffffff
    );
  }, [allAssets.length]);

  const updatePreferences = useCallback(
    (patch: Partial<AppPreferences>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        latestPreferencesRef.current = next;
        return next;
      });
      schedulePersist(true);
    },
    [schedulePersist]
  );

  const resetReviewedHistory = useCallback(() => {
    reviewedIdsRef.current = new Set();
    sessionShownIdsRef.current = new Set();
    historyRef.current = [];
    setReviewedCount(0);
    setUndoCount(0);
    setQueueEpoch((e) => e + 1);
    schedulePersist(true);
  }, [schedulePersist]);

  const clearAppCache = useCallback(async () => {
    videoPreloadPool.clearUnclaimed();
    await clearTemporaryMediaCache(backend);
    setDownloadStates({});
    if (backend !== 'demo') {
      setThumbnailUris({});
    }
  }, [backend]);

  const dismissDeletionSummary = useCallback(() => {
    setLastDeletionSummary(null);
  }, []);

  const value = useMemo<CleanerContextValue>(
    () => ({
      backend,
      isDemoMode: backend === 'demo',
      permissionStatus,
      isHydrating,
      isIndexingLibrary,
      isRebuildingDeck,
      rebuildingLabel,
      indexingProgress,
      allAssets,
      visibleCards,
      remainingCount,
      pendingDeletes,
      pendingFreedBytes,
      lifetimeFreedBytes,
      lifetimeDeletedCount,
      reviewedCount,
      isAssetReviewed,
      undoCount,
      canUndo: undoCount > 0,
      preferences,
      downloadStates,
      thumbnailUris,
      lastDeletionSummary,
      dismissDeletionSummary,
      requestPermission,
      openLimitedPicker,
      enterDemoMode,
      exitDemoMode,
      reloadLibrary,
      swipeRight,
      swipeLeft,
      undoLastSwipe,
      restoreFromTrash,
      clearTrashBin,
      confirmBatchDelete,
      ensureAssetLoaded,
      ensureThumbnailLoaded,
      requestFallbackVideoUri,
      getLocalFileUri,
      toggleAssetFavorite,
      handleImageLoadError,
      setSortMode,
      setMediaFilter,
      reshuffleDeck,
      updatePreferences,
      resetReviewedHistory,
      clearAppCache,
    }),
    [
      backend,
      permissionStatus,
      isHydrating,
      isIndexingLibrary,
      isRebuildingDeck,
      rebuildingLabel,
      indexingProgress,
      allAssets,
      visibleCards,
      remainingCount,
      pendingDeletes,
      pendingFreedBytes,
      lifetimeFreedBytes,
      lifetimeDeletedCount,
      reviewedCount,
      isAssetReviewed,
      undoCount,
      preferences,
      downloadStates,
      thumbnailUris,
      lastDeletionSummary,
      dismissDeletionSummary,
      requestPermission,
      openLimitedPicker,
      enterDemoMode,
      exitDemoMode,
      reloadLibrary,
      swipeRight,
      swipeLeft,
      undoLastSwipe,
      restoreFromTrash,
      clearTrashBin,
      confirmBatchDelete,
      ensureAssetLoaded,
      ensureThumbnailLoaded,
      requestFallbackVideoUri,
      getLocalFileUri,
      toggleAssetFavorite,
      handleImageLoadError,
      setSortMode,
      setMediaFilter,
      reshuffleDeck,
      updatePreferences,
      resetReviewedHistory,
      clearAppCache,
    ]
  );

  return <CleanerContext.Provider value={value}>{children}</CleanerContext.Provider>;
}

export function useCleaner(): CleanerContextValue {
  const ctx = useContext(CleanerContext);
  if (!ctx) {
    throw new Error('useCleaner must be used inside a CleanerProvider');
  }
  return ctx;
}
