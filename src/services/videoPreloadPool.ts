import { Platform } from 'react-native';
import { createVideoPlayer } from 'expo-video';
import type { BufferOptions, VideoPlayer, VideoPlayerStatus } from 'expo-video';
import { computeVideoPoolDiff } from '../utils/videoPreloadQueue';

export interface PoolPreloadRequest {
  assetId: string;
  uri: string;
  isActive: boolean;
  isLocal: boolean;
}

export interface AcquiredVideoSession {
  player: VideoPlayer;
  /** True when the pool has already started or completed loading this exact URI */
  alreadyLoadingOrReady: boolean;
  /** Current URI already loaded (or loading) inside this player */
  loadedUri: string;
  /** Current player status snapshot at acquisition time */
  initialStatus: VideoPlayerStatus;
}

interface PoolEntry {
  assetId: string;
  uri: string;
  isLocal: boolean;
  player: VideoPlayer;
  loadState: 'idle' | 'loading' | 'ready' | 'error';
  claimed: boolean;
  pendingEviction: boolean;
  released: boolean;
  triedBackgroundFallback: boolean;
  statusSub?: { remove: () => void };
}

/**
 * Hard safety ceiling on simultaneous native AVPlayer / ExoPlayer instances so iOS
 * hardware H.264/HEVC decoder slots and RAM stay well within device limits (active + 3 upcoming).
 */
const MAX_HARD_POOL_ENTRIES = 5;

/**
 * Debounce background preloads briefly so rapid flick-swiping past photos does not thrash
 * native AVPlayer creation/teardown; Priority 0 (active card) never waits on this debounce.
 */
const BACKGROUND_PRELOAD_DEBOUNCE_MS = 120;

/** Brief main-thread breather between sequential background video preloads. */
const SEQUENTIAL_PRELOAD_YIELD_MS = 45;

/** Brief grace delay before calling native SharedObject.release() after pause & unmount. */
const NATIVE_RELEASE_DELAY_MS = 60;

export function isNativeVideoPoolingSupported(): boolean {
  return Platform.OS !== 'web';
}

function configurePlayerForPool(player: VideoPlayer, isLocal: boolean): void {
  try {
    player.loop = true;
    player.muted = true;
    player.timeUpdateEventInterval = 0;
    const bufferOptions: BufferOptions = isLocal
      ? {
          preferredForwardBufferDuration: 2.5,
          waitsToMinimizeStalling: false,
        }
      : {
          preferredForwardBufferDuration: 3.5,
          waitsToMinimizeStalling: true,
        };
    player.bufferOptions = bufferOptions;
  } catch {
    // Non-fatal if a platform doesn't support a specific property
  }
}

function safePauseAndSilence(player: VideoPlayer): void {
  try {
    player.pause();
  } catch {
    // Already released or not ready
  }
  try {
    player.timeUpdateEventInterval = 0;
  } catch {
    // Non-fatal
  }
}

class VideoPreloadPool {
  private entries = new Map<string, PoolEntry>();
  private desiredIds = new Set<string>();
  private desiredQueue: PoolPreloadRequest[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private isPumping = false;
  private resolveFallbackHandler: ((assetId: string) => Promise<string | null>) | null = null;

  /**
   * Acquires an existing warm/in-flight preloaded VideoPlayer for `assetId`, or creates a fresh
   * one immediately (Priority 0) if the user reached this video before preloading ran.
   * Safe to call from a React lazy `useState` initializer (idempotent for the same `assetId`).
   */
  acquireForDisplay(assetId: string, uri: string, isLocal: boolean): AcquiredVideoSession {
    const existing = this.entries.get(assetId);
    if (existing && !existing.released) {
      existing.pendingEviction = false;
      existing.isLocal = isLocal;

      let currentStatus: VideoPlayerStatus = 'idle';
      try {
        currentStatus = existing.player.status;
      } catch {
        currentStatus = 'idle';
      }

      if (currentStatus === 'readyToPlay') {
        existing.loadState = 'ready';
      }

      const uriMatches = Boolean(existing.uri) && existing.uri === uri;
      const alreadyLoadingOrReady =
        uriMatches &&
        (existing.loadState === 'ready' ||
          existing.loadState === 'loading' ||
          currentStatus === 'readyToPlay' ||
          currentStatus === 'loading');

      return {
        player: existing.player,
        alreadyLoadingOrReady,
        loadedUri: existing.uri,
        initialStatus: currentStatus,
      };
    }

    this.enforceHardCap();
    const entry = this.createEntry(assetId, '', isLocal);
    return {
      player: entry.player,
      alreadyLoadingOrReady: false,
      loadedUri: '',
      initialStatus: 'idle',
    };
  }

  /** Marks an acquired player as actively mounted inside a `VideoCardPlayer`. */
  claim(assetId: string, player: VideoPlayer): void {
    const entry = this.entries.get(assetId);
    if (entry && !entry.released && entry.player === player) {
      entry.claimed = true;
      entry.pendingEviction = false;
    }
  }

  /** Keeps pool metadata synced when `VideoCardPlayer` loads a new/fallback URI directly. */
  notifyDisplayLoad(
    assetId: string,
    player: VideoPlayer,
    uri: string,
    loadState: 'loading' | 'ready' | 'error'
  ): void {
    const entry = this.entries.get(assetId);
    if (entry && !entry.released && entry.player === player) {
      entry.uri = uri;
      entry.loadState = loadState;
    }
  }

  /**
   * Releases active display ownership when `VideoCardPlayer` unmounts.
   * Immediately pauses playback & stops timeUpdate timers, and frees the native player
   * if it has already scrolled outside the active/upcoming preload window.
   */
  releaseClaim(assetId: string, player: VideoPlayer): void {
    const entry = this.entries.get(assetId);
    if (!entry || entry.released || entry.player !== player) {
      return;
    }

    entry.claimed = false;
    safePauseAndSilence(entry.player);

    if (entry.pendingEviction || !this.desiredIds.has(assetId)) {
      this.destroyEntry(entry);
    } else {
      try {
        entry.player.muted = true;
        entry.player.currentTime = 0;
      } catch {
        // Non-fatal
      }
    }
  }

  /**
   * Synchronizes the pool against the ordered active + upcoming video targets.
   * Stale unclaimed players are evicted immediately to free decoders; upcoming videos are
   * preloaded sequentially in strict deck priority order after a short rapid-swipe debounce.
   */
  syncTargets(
    targets: PoolPreloadRequest[],
    options?: {
      resolveFallbackUri?: (assetId: string) => Promise<string | null>;
    }
  ): void {
    if (!isNativeVideoPoolingSupported()) {
      return;
    }

    if (options?.resolveFallbackUri) {
      this.resolveFallbackHandler = options.resolveFallbackUri;
    }

    const desiredIdList = targets.map((t) => t.assetId);
    this.desiredIds = new Set(desiredIdList);
    this.desiredQueue = targets;

    // 1. Evict stale entries FIRST so hardware decoders are freed before allocating new ones.
    const { evictIds } = computeVideoPoolDiff(this.entries.keys(), desiredIdList);
    for (const staleId of evictIds) {
      const entry = this.entries.get(staleId);
      if (!entry || entry.released) {
        continue;
      }
      if (entry.claimed) {
        entry.pendingEviction = true;
        safePauseAndSilence(entry.player);
      } else {
        this.destroyEntry(entry);
      }
    }

    // 2. Debounce background preloads so rapid flick-swiping never thrashes AVPlayer creation.
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    const hasUpcomingWork = targets.some((t) => !t.isActive && Boolean(t.uri));
    if (!hasUpcomingWork) {
      return;
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.pumpPreloadQueue();
    }, BACKGROUND_PRELOAD_DEBOUNCE_MS);
  }

  /**
   * Releases all unclaimed background players (e.g. when app enters background, cache clears,
   * or switching between demo mode and real library).
   */
  clearUnclaimed(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.desiredQueue = [];

    for (const entry of Array.from(this.entries.values())) {
      if (entry.claimed) {
        entry.pendingEviction = true;
      } else {
        this.destroyEntry(entry);
      }
    }
  }

  private createEntry(assetId: string, uri: string, isLocal: boolean): PoolEntry {
    const player = createVideoPlayer(null);
    configurePlayerForPool(player, isLocal);

    const entry: PoolEntry = {
      assetId,
      uri,
      isLocal,
      player,
      loadState: 'idle',
      claimed: false,
      pendingEviction: false,
      released: false,
      triedBackgroundFallback: false,
    };

    try {
      entry.statusSub = player.addListener('statusChange', (payload) => {
        if (entry.released) return;
        if (payload.status === 'readyToPlay') {
          entry.loadState = 'ready';
          // Never let an unclaimed background player emit audio or play prematurely
          if (!entry.claimed) {
            safePauseAndSilence(entry.player);
          }
        } else if (payload.status === 'error') {
          entry.loadState = 'error';
          if (!entry.claimed && !entry.triedBackgroundFallback && this.resolveFallbackHandler) {
            void this.tryBackgroundFallback(entry);
          }
        }
      });
    } catch {
      // Non-fatal
    }

    this.entries.set(assetId, entry);
    return entry;
  }

  private async tryBackgroundFallback(entry: PoolEntry): Promise<void> {
    if (
      entry.released ||
      entry.claimed ||
      entry.triedBackgroundFallback ||
      !this.desiredIds.has(entry.assetId) ||
      !this.resolveFallbackHandler
    ) {
      return;
    }

    entry.triedBackgroundFallback = true;
    try {
      const fallbackUri = await this.resolveFallbackHandler(entry.assetId);
      if (
        !fallbackUri ||
        fallbackUri === entry.uri ||
        entry.released ||
        entry.claimed ||
        !this.desiredIds.has(entry.assetId)
      ) {
        return;
      }
      entry.uri = fallbackUri;
      entry.loadState = 'loading';
      await entry.player.replaceAsync({ uri: fallbackUri });
      if (!entry.released && !entry.claimed) {
        safePauseAndSilence(entry.player);
        if (entry.player.status === 'readyToPlay') {
          entry.loadState = 'ready';
        }
      }
    } catch {
      if (!entry.released) {
        entry.loadState = 'error';
      }
    }
  }

  private async pumpPreloadQueue(): Promise<void> {
    if (this.isPumping || !isNativeVideoPoolingSupported()) {
      return;
    }
    this.isPumping = true;

    try {
      while (true) {
        const nextTarget = this.findNextUnpreloadedTarget();
        if (!nextTarget) {
          break;
        }

        this.enforceHardCap();
        let entry = this.entries.get(nextTarget.assetId);
        if (!entry || entry.released) {
          entry = this.createEntry(nextTarget.assetId, nextTarget.uri, nextTarget.isLocal);
        }

        // Skip if claimed while waiting
        if (entry.claimed || !this.desiredIds.has(nextTarget.assetId)) {
          continue;
        }

        entry.uri = nextTarget.uri;
        entry.isLocal = nextTarget.isLocal;
        entry.loadState = 'loading';
        configurePlayerForPool(entry.player, nextTarget.isLocal);

        try {
          await entry.player.replaceAsync({ uri: nextTarget.uri });
          if (entry.released) {
            continue;
          }
          if (!entry.claimed) {
            safePauseAndSilence(entry.player);
          }
          if (entry.player.status === 'readyToPlay') {
            entry.loadState = 'ready';
          }
        } catch {
          if (!entry.released) {
            entry.loadState = 'error';
            if (!entry.claimed && !entry.triedBackgroundFallback && this.resolveFallbackHandler) {
              await this.tryBackgroundFallback(entry);
            }
          }
        }

        // Yield briefly so UI animations and active video stay silky smooth
        await new Promise((resolve) => setTimeout(resolve, SEQUENTIAL_PRELOAD_YIELD_MS));
      }
    } finally {
      this.isPumping = false;
    }
  }

  private findNextUnpreloadedTarget(): PoolPreloadRequest | null {
    for (const target of this.desiredQueue) {
      if (target.isActive || !target.uri || !this.desiredIds.has(target.assetId)) {
        continue;
      }
      const existing = this.entries.get(target.assetId);
      if (!existing || existing.released) {
        return target;
      }
      if (existing.claimed) {
        continue;
      }
      // If URI upgraded (e.g. iCloud/Slo-Mo finished resolving to a local file:// URI)
      if (existing.uri !== target.uri) {
        return target;
      }
      if (existing.loadState === 'idle') {
        return target;
      }
    }
    return null;
  }

  private enforceHardCap(): void {
    if (this.entries.size < MAX_HARD_POOL_ENTRIES) {
      return;
    }
    // Prefer evicting unclaimed entries not in desiredIds first, then lowest-priority unclaimed entries
    for (const entry of Array.from(this.entries.values())) {
      if (this.entries.size < MAX_HARD_POOL_ENTRIES) {
        break;
      }
      if (!entry.claimed && !this.desiredIds.has(entry.assetId)) {
        this.destroyEntry(entry);
      }
    }

    if (this.entries.size >= MAX_HARD_POOL_ENTRIES) {
      const reversedQueue = [...this.desiredQueue].reverse();
      for (const target of reversedQueue) {
        if (this.entries.size < MAX_HARD_POOL_ENTRIES) {
          break;
        }
        const entry = this.entries.get(target.assetId);
        if (entry && !entry.claimed) {
          this.destroyEntry(entry);
        }
      }
    }
  }

  private destroyEntry(entry: PoolEntry): void {
    if (entry.released) {
      return;
    }
    entry.released = true;
    entry.claimed = false;
    entry.pendingEviction = false;
    this.entries.delete(entry.assetId);

    try {
      entry.statusSub?.remove();
    } catch {
      // Non-fatal
    }
    entry.statusSub = undefined;

    safePauseAndSilence(entry.player);

    const playerToRelease = entry.player;
    setTimeout(() => {
      try {
        playerToRelease.release();
      } catch {
        // Already released by native runtime
      }
    }, NATIVE_RELEASE_DELAY_MS);
  }
}

export const videoPreloadPool = new VideoPreloadPool();
