import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
import { matchesMediaFilter, sortAndFilterAssets } from '../utils/sorting';
import { createDemoAssets } from '../services/demoAssets';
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
  indexingProgress: { loaded: number; total: number };
  allAssets: MediaAsset[];
  deck: MediaAsset[];
  pendingDeletes: MediaAsset[];
  pendingFreedBytes: number;
  lifetimeFreedBytes: number;
  lifetimeDeletedCount: number;
  reviewedIds: ReadonlySet<string>;
  history: SwipeHistoryEntry[];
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
  const [indexingProgress, setIndexingProgress] = useState({ loaded: 0, total: 0 });

  const [allAssets, setAllAssets] = useState<MediaAsset[]>([]);
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(() => new Set());
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [sessionShownIds, setSessionShownIds] = useState<Set<string>>(() => new Set());
  const [history, setHistory] = useState<SwipeHistoryEntry[]>([]);
  const [lifetimeFreedBytes, setLifetimeFreedBytes] = useState(0);
  const [lifetimeDeletedCount, setLifetimeDeletedCount] = useState(0);
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now() & 0x7fffffff);

  const [downloadStates, setDownloadStates] = useState<Record<string, AssetDownloadState>>({});
  const [thumbnailUris, setThumbnailUris] = useState<Record<string, string>>({});
  const [lastDeletionSummary, setLastDeletionSummary] =
    useState<SessionDeletionSummary | null>(null);

  const isHydratedRef = useRef(false);
  const inflightThumbnailsRef = useRef<Set<string>>(new Set());
  const inflightMediaRef = useRef<Set<string>>(new Set());
  const downloadStatesRef = useRef<Record<string, AssetDownloadState>>({});
  const thumbnailUrisRef = useRef<Record<string, string>>({});

  useEffect(() => {
    downloadStatesRef.current = downloadStates;
  }, [downloadStates]);

  useEffect(() => {
    thumbnailUrisRef.current = thumbnailUris;
  }, [thumbnailUris]);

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

      setReviewedIds(new Set(persisted.reviewedIds));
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

  // Debounce persistence slightly so rapid swipes never stall the JS thread with JSON serialization
  useEffect(() => {
    if (!isHydratedRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      void savePersistedState({
        reviewedIds: Array.from(reviewedIds),
        pendingDeleteIds,
        lifetimeFreedBytes,
        lifetimeDeletedCount,
        preferences,
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [reviewedIds, pendingDeleteIds, lifetimeFreedBytes, lifetimeDeletedCount, preferences]);

  const pendingDeleteSet = useMemo(() => new Set(pendingDeleteIds), [pendingDeleteIds]);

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

  // Pre-sort once whenever library, sort mode, filter, or shuffle seed changes (NOT on every swipe!)
  const sortedBaseAssets = useMemo(
    () =>
      sortAndFilterAssets(
        allAssets,
        preferences.sortMode,
        preferences.mediaFilter,
        shuffleSeed
      ),
    [allAssets, preferences.sortMode, preferences.mediaFilter, shuffleSeed]
  );

  // Fast O(N) filter per swipe — eliminates shuffle re-hashing & re-sorting jank
  const deck = useMemo(
    () =>
      sortedBaseAssets.filter((asset) => {
        if (pendingDeleteSet.has(asset.id)) {
          return false;
        }
        if (sessionShownIds.has(asset.id)) {
          return false;
        }
        if (preferences.sortMode !== 'shuffle' && reviewedIds.has(asset.id)) {
          return false;
        }
        return true;
      }),
    [sortedBaseAssets, pendingDeleteSet, sessionShownIds, preferences.sortMode, reviewedIds]
  );

  const ensureThumbnailLoaded = useCallback(
    async (asset: MediaAsset) => {
      if (thumbnailUrisRef.current[asset.id] || inflightThumbnailsRef.current.has(asset.id)) {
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
      const existing = downloadStatesRef.current[asset.id];
      if (
        !forceNetwork &&
        (existing?.status === 'ready' || inflightMediaRef.current.has(asset.id))
      ) {
        return;
      }

      inflightMediaRef.current.add(asset.id);

      // Immediately make sure thumbnail is available while full-res / iCloud media loads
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
        const allowNetwork = forceNetwork || preferences.downloadICloudOnCellular;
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
    [backend, ensureThumbnailLoaded, preferences.downloadICloudOnCellular]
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
      const existing = downloadStatesRef.current[asset.id]?.resolvedUri;
      if (existing && existing.startsWith('file://')) {
        return existing;
      }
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
      }
      return ok;
    },
    [backend]
  );

  const handleImageLoadError = useCallback(
    (asset: MediaAsset) => {
      // If a direct `ph://` image URI ever fails in expo-image on an exotic asset,
      // transparently resolve its local file URI via Asset.getUri() and update state.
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

  // Automatically load the front 3 cards & aggressively prefetch the next 10 thumbnails into memory
  useEffect(() => {
    if (deck.length === 0) {
      return;
    }
    let cancelled = false;
    const front = deck[0];
    const preloadWindow = deck.slice(1, 3);
    const upcomingThumbWindow = deck.slice(1, 11);

    const timer = setTimeout(() => {
      if (cancelled) return;
      void ensureAssetLoaded(front);

      // Pre-resolve the next 2 photos so they are already `ready` before the user swipes
      for (const item of preloadWindow) {
        if (item.mediaType === 'photo') {
          void ensureAssetLoaded(item);
        } else {
          void ensureThumbnailLoaded(item);
        }
      }

      const prefetchUris: string[] = [];
      for (const item of upcomingThumbWindow) {
        void ensureThumbnailLoaded(item);
        const existingThumb = thumbnailUrisRef.current[item.id];
        if (existingThumb) {
          prefetchUris.push(existingThumb);
        } else if (backend === 'expo-media-library' && item.id.startsWith('ph://')) {
          prefetchUris.push(item.id);
        } else if (item.thumbnailUri || item.uri) {
          prefetchUris.push(item.thumbnailUri || item.uri);
        }
      }

      prefetchImagesIntoMemory(prefetchUris);

      if (backend === 'native-ios') {
        void prefetchUpcomingThumbnails(
          backend,
          upcomingThumbWindow.map((item) => item.id)
        );
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [deck, backend, ensureAssetLoaded, ensureThumbnailLoaded]);

  const requestPermission = useCallback(async () => {
    const status = await requestLibraryPermission(backend);
    setPermissionStatus(status);
    if (status === 'granted' || status === 'limited') {
      await loadAssetsForBackend(backend);
    }
  }, [backend, loadAssetsForBackend]);

  const openLimitedPicker = useCallback(async () => {
    await openLimitedAccessPicker(backend);
    // Reload after the user picks additional photos
    setTimeout(() => {
      void loadAssetsForBackend(backend);
    }, 800);
  }, [backend, loadAssetsForBackend]);

  const enterDemoMode = useCallback(() => {
    setBackend('demo');
    setPermissionStatus('granted');
    setHistory([]);
    setSessionShownIds(new Set());
    setDownloadStates({});
    void loadAssetsForBackend('demo');
  }, [loadAssetsForBackend]);

  const exitDemoMode = useCallback(async () => {
    const realBackend = detectBestBackend();
    setBackend(realBackend);
    setHistory([]);
    setSessionShownIds(new Set());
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
      cancelAssetDownload(backend, asset.id);
      const wasPreviouslyReviewed = reviewedIds.has(asset.id);

      setHistory((prev) => [
        ...prev,
        {
          asset,
          decision: 'keep',
          timestamp: Date.now(),
          wasPreviouslyReviewed,
        },
      ]);

      setReviewedIds((prev) => {
        if (prev.has(asset.id)) return prev;
        const next = new Set(prev);
        next.add(asset.id);
        return next;
      });

      setSessionShownIds((prev) => {
        const next = new Set(prev);
        next.add(asset.id);
        return next;
      });
    },
    [backend, reviewedIds]
  );

  const swipeLeft = useCallback(
    (asset: MediaAsset) => {
      cancelAssetDownload(backend, asset.id);
      const wasPreviouslyReviewed = reviewedIds.has(asset.id);

      setHistory((prev) => [
        ...prev,
        {
          asset,
          decision: 'delete',
          timestamp: Date.now(),
          wasPreviouslyReviewed,
        },
      ]);

      setPendingDeleteIds((prev) => (prev.includes(asset.id) ? prev : [...prev, asset.id]));

      setSessionShownIds((prev) => {
        const next = new Set(prev);
        next.add(asset.id);
        return next;
      });
    },
    [backend, reviewedIds]
  );

  const undoLastSwipe = useCallback((): SwipeHistoryEntry | null => {
    if (history.length === 0) {
      return null;
    }

    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));

    setSessionShownIds((prev) => {
      const next = new Set(prev);
      next.delete(last.asset.id);
      return next;
    });

    if (last.decision === 'delete') {
      setPendingDeleteIds((prev) => prev.filter((id) => id !== last.asset.id));
    } else if (!last.wasPreviouslyReviewed) {
      setReviewedIds((prev) => {
        const next = new Set(prev);
        next.delete(last.asset.id);
        return next;
      });
    }

    if (!matchesMediaFilter(last.asset, preferences.mediaFilter)) {
      setPreferences((prev) => ({ ...prev, mediaFilter: 'all' }));
    }

    return last;
  }, [history, preferences.mediaFilter]);

  const restoreFromTrash = useCallback((assetId: string) => {
    setPendingDeleteIds((prev) => prev.filter((id) => id !== assetId));
    setSessionShownIds((prev) => {
      const next = new Set(prev);
      next.delete(assetId);
      return next;
    });
    setHistory((prev) => prev.filter((entry) => entry.asset.id !== assetId));
  }, []);

  const clearTrashBin = useCallback(() => {
    const idsToRestore = new Set(pendingDeleteIds);
    setPendingDeleteIds([]);
    setSessionShownIds((prev) => {
      const next = new Set(prev);
      for (const id of idsToRestore) {
        next.delete(id);
      }
      return next;
    });
    setHistory((prev) => prev.filter((entry) => !idsToRestore.has(entry.asset.id)));
  }, [pendingDeleteIds]);

  const confirmBatchDelete = useCallback(async (): Promise<BatchDeleteOutcome> => {
    if (pendingDeletes.length === 0) {
      return { deleted: true, deletedCount: 0, cancelled: false };
    }

    const ids = pendingDeletes.map((item) => item.id);
    const bytesToFree = pendingDeletes.reduce((acc, item) => acc + item.fileSize, 0);

    const outcome = await deleteAssetsInBatch(backend, ids);
    if (outcome.deleted) {
      const deletedSet = new Set(ids);
      setAllAssets((prev) => prev.filter((item) => !deletedSet.has(item.id)));
      setPendingDeleteIds([]);
      setReviewedIds((prev) => {
        const next = new Set(prev);
        for (const id of deletedSet) {
          next.delete(id);
        }
        return next;
      });
      setSessionShownIds((prev) => {
        const next = new Set(prev);
        for (const id of deletedSet) {
          next.delete(id);
        }
        return next;
      });
      setHistory((prev) => prev.filter((entry) => !deletedSet.has(entry.asset.id)));
      setLifetimeFreedBytes((prev) => prev + bytesToFree);
      setLifetimeDeletedCount((prev) => prev + ids.length);
      setLastDeletionSummary({
        deletedCount: ids.length,
        freedBytes: bytesToFree,
        completedAt: Date.now(),
      });
    }
    return outcome;
  }, [backend, pendingDeletes]);

  const setSortMode = useCallback((mode: SortMode) => {
    setPreferences((prev) => ({ ...prev, sortMode: mode }));
    if (mode === 'shuffle') {
      setShuffleSeed((Date.now() ^ Math.floor(Math.random() * 1_000_000)) & 0x7fffffff);
      setSessionShownIds(new Set());
    }
  }, []);

  const setMediaFilter = useCallback((filter: MediaFilter) => {
    setPreferences((prev) => ({ ...prev, mediaFilter: filter }));
  }, []);

  const reshuffleDeck = useCallback(() => {
    setShuffleSeed((Date.now() ^ Math.floor(Math.random() * 1_000_000)) & 0x7fffffff);
    setSessionShownIds(new Set());
  }, []);

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetReviewedHistory = useCallback(() => {
    setReviewedIds(new Set());
    setSessionShownIds(new Set());
    setHistory([]);
  }, []);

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
      indexingProgress,
      allAssets,
      deck,
      pendingDeletes,
      pendingFreedBytes,
      lifetimeFreedBytes,
      lifetimeDeletedCount,
      reviewedIds,
      history,
      canUndo: history.length > 0,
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
      indexingProgress,
      allAssets,
      deck,
      pendingDeletes,
      pendingFreedBytes,
      lifetimeFreedBytes,
      lifetimeDeletedCount,
      reviewedIds,
      history,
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
