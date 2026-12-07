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
  DuplicateGroup,
  LibraryPermissionStatus,
  MediaAsset,
  MediaFilter,
  SessionDeletionSummary,
  SortMode,
  SwipeHistoryEntry,
} from '../types/media';
import { buildSwipeDeck, matchesMediaFilter } from '../utils/sorting';
import {
  findDuplicatePhotoGroups,
  selectVisualCandidatePhotoIds,
  VerifiedVisualPair,
} from '../utils/duplicateDetection';
import { createDemoAssets } from '../services/demoAssets';
import {
  BatchDeleteOutcome,
  cancelAssetDownload,
  clearTemporaryMediaCache,
  computeExpoGoThumbhash,
  deleteAssetsInBatch,
  detectBestBackend,
  fetchAllLibraryAssets,
  findNativeVisualDuplicates,
  getAssetThumbnailUri,
  getLibraryPermissionStatus,
  MediaBackendMode,
  openLimitedAccessPicker,
  prefetchImagesIntoMemory,
  prefetchUpcomingThumbnails,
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
  duplicateGroups: DuplicateGroup[];
  duplicateReclaimableBytes: number;
  isScanningVisualDuplicates: boolean;
  visualScanProgress: { scanned: number; total: number } | null;
  hasCompletedVisualScan: boolean;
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
  stageMultipleForDelete: (assets: MediaAsset[]) => void;
  keepAllInDuplicateGroup: (assets: MediaAsset[]) => void;
  runDeepVisualDuplicateScan: () => Promise<number>;
  cancelVisualDuplicateScan: () => void;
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

  const [downloadStates, setDownloadStates] = useState<Record<string, AssetDownloadState>>({});
  const [thumbnailUris, setThumbnailUris] = useState<Record<string, string>>({});
  const [lastDeletionSummary, setLastDeletionSummary] =
    useState<SessionDeletionSummary | null>(null);
  const [dismissedDuplicateIds, setDismissedDuplicateIds] = useState<Set<string>>(() => new Set());
  const [verifiedVisualPairs, setVerifiedVisualPairs] = useState<VerifiedVisualPair[]>([]);
  const [expoGoThumbhashes, setExpoGoThumbhashes] = useState<Record<string, string>>({});
  const [isScanningVisualDuplicates, setIsScanningVisualDuplicates] = useState(false);
  const [visualScanProgress, setVisualScanProgress] = useState<{
    scanned: number;
    total: number;
  } | null>(null);
  const [hasCompletedVisualScan, setHasCompletedVisualScan] = useState(false);
  const cancelVisualScanRef = useRef(false);

  const isHydratedRef = useRef(false);
  const inflightThumbnailsRef = useRef<Set<string>>(new Set());
  const inflightMediaRef = useRef<Set<string>>(new Set());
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

  const duplicateGroups = useMemo(() => {
    return findDuplicatePhotoGroups({
      allAssets,
      pendingDeleteIds: new Set(pendingDeleteIds),
      dismissedAssetIds: dismissedDuplicateIds,
      verifiedVisualPairs: verifiedVisualPairs.length > 0 ? verifiedVisualPairs : undefined,
      thumbhashes: Object.keys(expoGoThumbhashes).length > 0 ? expoGoThumbhashes : undefined,
    });
  }, [allAssets, pendingDeleteIds, dismissedDuplicateIds, verifiedVisualPairs, expoGoThumbhashes]);

  const duplicateReclaimableBytes = useMemo(
    () => duplicateGroups.reduce((acc, group) => acc + group.reclaimableBytes, 0),
    [duplicateGroups]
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
    setBackend('demo');
    setPermissionStatus('granted');
    historyRef.current = [];
    sessionShownIdsRef.current = new Set();
    setDismissedDuplicateIds(new Set());
    setVerifiedVisualPairs([]);
    setExpoGoThumbhashes({});
    setHasCompletedVisualScan(false);
    setUndoCount(0);
    setDownloadStates({});
    void loadAssetsForBackend('demo');
  }, [loadAssetsForBackend]);

  const exitDemoMode = useCallback(async () => {
    const realBackend = detectBestBackend();
    setBackend(realBackend);
    historyRef.current = [];
    sessionShownIdsRef.current = new Set();
    setDismissedDuplicateIds(new Set());
    setVerifiedVisualPairs([]);
    setExpoGoThumbhashes({});
    setHasCompletedVisualScan(false);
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

  const stageMultipleForDelete = useCallback(
    (assets: MediaAsset[]) => {
      if (assets.length === 0) return;

      const existingSet = new Set(pendingDeleteIdsRef.current);
      const newlyStaged: MediaAsset[] = [];

      for (const asset of assets) {
        if (!existingSet.has(asset.id)) {
          existingSet.add(asset.id);
          newlyStaged.push(asset);
          sessionShownIdsRef.current.add(asset.id);
          cancelAssetDownload(backend, asset.id);
        }
      }

      if (newlyStaged.length === 0) return;

      const nextPending = [
        ...pendingDeleteIdsRef.current,
        ...newlyStaged.map((item) => item.id),
      ];
      pendingDeleteIdsRef.current = nextPending;
      setPendingDeleteIds(nextPending);

      const stagedIds = new Set(newlyStaged.map((item) => item.id));
      setSessionQueue((prev) => prev.filter((item) => !stagedIds.has(item.id)));
      setQueueEpoch((e) => e + 1);
      schedulePersist(true);
    },
    [backend, schedulePersist]
  );

  const keepAllInDuplicateGroup = useCallback(
    (assets: MediaAsset[]) => {
      if (assets.length === 0) return;
      setDismissedDuplicateIds((prev) => {
        const next = new Set(prev);
        for (const asset of assets) {
          next.add(asset.id);
        }
        return next;
      });
    },
    []
  );

  const cancelVisualDuplicateScan = useCallback(() => {
    cancelVisualScanRef.current = true;
  }, []);

  const runDeepVisualDuplicateScan = useCallback(async (): Promise<number> => {
    if (isScanningVisualDuplicates) {
      return duplicateGroups.length;
    }

    cancelVisualScanRef.current = false;
    setIsScanningVisualDuplicates(true);

    try {
      // 1. Demo Mode: simulate visual verification of our demo coffee burst shots
      if (backend === 'demo') {
        setVisualScanProgress({ scanned: 0, total: 12 });
        await new Promise((r) => setTimeout(r, 320));
        setVisualScanProgress({ scanned: 12, total: 12 });
        const demoPairs: VerifiedVisualPair[] = [
          {
            a: 'demo-photo-coffee',
            b: 'demo-photo-coffee-burst-2',
            kind: 'visual',
            distance: 0.05,
          },
          {
            a: 'demo-photo-coffee',
            b: 'demo-photo-coffee-burst-3',
            kind: 'visual',
            distance: 0.06,
          },
        ];
        setVerifiedVisualPairs(demoPairs);
        setHasCompletedVisualScan(true);
        return findDuplicatePhotoGroups({
          allAssets,
          pendingDeleteIds: new Set(pendingDeleteIdsRef.current),
          dismissedAssetIds: dismissedDuplicateIds,
          verifiedVisualPairs: demoPairs,
        }).length;
      }

      // 2. Native iOS App Store Build: Apple Vision AI FeaturePrint + 64x64 Color/Luma pre-filter
      if (backend === 'native-ios') {
        const localPhotos = allAssets.filter((a) => a.mediaType === 'photo' && !a.isInCloud);
        if (localPhotos.length < 2) {
          setHasCompletedVisualScan(true);
          return duplicateGroups.length;
        }
        setVisualScanProgress({ scanned: 0, total: localPhotos.length });
        const pairs = await findNativeVisualDuplicates(
          backend,
          localPhotos.map((item) => item.id)
        );
        if (cancelVisualScanRef.current) {
          return duplicateGroups.length;
        }
        setVisualScanProgress({ scanned: localPhotos.length, total: localPhotos.length });
        setVerifiedVisualPairs(pairs);
        setHasCompletedVisualScan(true);
        return findDuplicatePhotoGroups({
          allAssets,
          pendingDeleteIds: new Set(pendingDeleteIdsRef.current),
          dismissedAssetIds: dismissedDuplicateIds,
          verifiedVisualPairs: pairs,
        }).length;
      }

      // 3. Expo Go (`expo-media-library`): Real pixel verification via expo-image ThumbHash
      //    LPQ-DCT perceptual vectors (processes smart burst/recent candidates 2 at a time
      //    and immediately releases each native ImageRef).
      const candidateIds = selectVisualCandidatePhotoIds(allAssets, 120);
      const assetMap = new Map(allAssets.map((a) => [a.id, a]));
      const toScan = candidateIds.filter((id) => !expoGoThumbhashes[id]);

      if (toScan.length === 0) {
        setHasCompletedVisualScan(true);
        return duplicateGroups.length;
      }

      const accumulated: Record<string, string> = { ...expoGoThumbhashes };
      setVisualScanProgress({ scanned: 0, total: toScan.length });

      const concurrency = 2;
      for (let i = 0; i < toScan.length; i += concurrency) {
        if (cancelVisualScanRef.current) {
          break;
        }
        const slice = toScan.slice(i, i + concurrency);
        const results = await Promise.all(
          slice.map(async (id) => {
            const asset = assetMap.get(id);
            if (!asset) return { id, hash: null as string | null };
            const hash = await computeExpoGoThumbhash(asset);
            return { id, hash };
          })
        );
        for (const entry of results) {
          if (entry.hash) {
            accumulated[entry.id] = entry.hash;
          }
        }
        setVisualScanProgress({
          scanned: Math.min(toScan.length, i + slice.length),
          total: toScan.length,
        });
      }

      setExpoGoThumbhashes(accumulated);
      if (!cancelVisualScanRef.current) {
        setHasCompletedVisualScan(true);
      }

      return findDuplicatePhotoGroups({
        allAssets,
        pendingDeleteIds: new Set(pendingDeleteIdsRef.current),
        dismissedAssetIds: dismissedDuplicateIds,
        verifiedVisualPairs,
        thumbhashes: accumulated,
      }).length;
    } finally {
      setIsScanningVisualDuplicates(false);
      setVisualScanProgress(null);
    }
  }, [
    backend,
    isScanningVisualDuplicates,
    allAssets,
    expoGoThumbhashes,
    verifiedVisualPairs,
    dismissedDuplicateIds,
    duplicateGroups.length,
  ]);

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
      duplicateGroups,
      duplicateReclaimableBytes,
      isScanningVisualDuplicates,
      visualScanProgress,
      hasCompletedVisualScan,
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
      stageMultipleForDelete,
      keepAllInDuplicateGroup,
      runDeepVisualDuplicateScan,
      cancelVisualDuplicateScan,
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
      duplicateGroups,
      duplicateReclaimableBytes,
      isScanningVisualDuplicates,
      visualScanProgress,
      hasCompletedVisualScan,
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
      stageMultipleForDelete,
      keepAllInDuplicateGroup,
      runDeepVisualDuplicateScan,
      cancelVisualDuplicateScan,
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
