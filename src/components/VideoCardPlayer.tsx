import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SharedValue } from 'react-native-reanimated';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { VideoPlayer, VideoPlayerStatus } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme/colors';
import {
  isNativeVideoPoolingSupported,
  videoPreloadPool,
} from '../services/videoPreloadPool';
import { VideoScrubberBar } from './VideoScrubberBar';

export type VideoFallbackStage = 'export' | 'cacheCopy';

export interface VideoPlaybackSnapshot {
  currentTime: number;
  muted: boolean;
}

export interface VideoResumeState {
  assetId: string;
  time: number;
  muted: boolean;
  nonce: number;
}

interface VideoCardPlayerProps {
  assetId: string;
  uri: string;
  posterUri?: string;
  isLocal?: boolean;
  isActive: boolean;
  isFullscreenOpen?: boolean;
  autoPlay: boolean;
  defaultMuted: boolean;
  fallbackDuration: number;
  gestureLock?: SharedValue<boolean>;
  resumeState?: VideoResumeState | null;
  onMuteChange?: (muted: boolean) => void;
  onOpenFullscreen?: (snapshot: VideoPlaybackSnapshot) => void;
  onRequestFallbackUri?: (stage: VideoFallbackStage) => Promise<string | null>;
}

interface VideoCardPlayerViewProps extends VideoCardPlayerProps {
  player: VideoPlayer;
  isPooled: boolean;
  isPreloadedReady: boolean;
  inFlightPreloadPromise: Promise<boolean> | null;
  initialLoadedUri: string;
  initialStatus: VideoPlayerStatus;
}

function VideoCardPlayerView({
  assetId,
  uri,
  posterUri,
  isLocal = true,
  player,
  isPooled,
  isPreloadedReady,
  inFlightPreloadPromise,
  initialLoadedUri,
  initialStatus,
  isActive,
  isFullscreenOpen = false,
  autoPlay,
  defaultMuted,
  fallbackDuration,
  gestureLock,
  resumeState,
  onMuteChange,
  onOpenFullscreen,
  onRequestFallbackUri,
}: VideoCardPlayerViewProps) {
  const defaultLoadingLabel = isLocal ? 'Loading video…' : 'Downloading from iCloud…';
  const initiallyReady = isPreloadedReady || initialStatus === 'readyToPlay';

  const [localMuted, setLocalMuted] = useState(defaultMuted);
  const muted = onMuteChange ? defaultMuted : localMuted;
  const [currentSec, setCurrentSec] = useState(0);
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);
  const [sourceReady, setSourceReady] = useState(initiallyReady);
  const [loadingStageLabel, setLoadingStageLabel] = useState<string | null>(() =>
    initiallyReady ? null : defaultLoadingLabel
  );
  const [failedMessage, setFailedMessage] = useState<string | null>(null);

  const effectivelyActive = isActive && !isFullscreenOpen;

  const activeUriRef = useRef(isPreloadedReady || inFlightPreloadPromise ? initialLoadedUri : uri);
  const consumedPreloadRef = useRef(false);
  const fallbackStepRef = useRef<0 | 1 | 2>(0);
  const isAdvancingStageRef = useRef(false);
  const userPausedRef = useRef(false);
  const wasPlayingBeforeScrubRef = useRef(false);
  const isActiveRef = useRef(effectivelyActive);
  const autoPlayRef = useRef(autoPlay);
  const currentSecRef = useRef(0);
  const mutedRef = useRef(defaultMuted);
  const appliedResumeNonceRef = useRef<number>(0);

  useEffect(() => {
    isActiveRef.current = effectivelyActive;
    autoPlayRef.current = autoPlay;
  }, [effectivelyActive, autoPlay]);

  useEffect(() => {
    currentSecRef.current = currentSec;
  }, [currentSec]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });

  const { status, error: statusError } = useEvent(player, 'statusChange', {
    status: initialStatus,
    error: undefined,
  });

  const startPlaybackIfAllowed = useCallback(() => {
    try {
      Reflect.set(player, 'loop', true);
      Reflect.set(player, 'muted', mutedRef.current);
      Reflect.set(player, 'timeUpdateEventInterval', isActiveRef.current ? 0.2 : 0);
    } catch {
      // Non-fatal
    }
    if (isActiveRef.current && autoPlayRef.current && !userPausedRef.current) {
      try {
        player.play();
      } catch {
        // Non-fatal
      }
    }
  }, [player]);

  const loadIntoPlayer = useCallback(
    async (targetUri: string, label: string): Promise<boolean> => {
      activeUriRef.current = targetUri;
      setSourceReady(false);
      setLoadingStageLabel(label);
      setFailedMessage(null);
      if (isPooled) {
        videoPreloadPool.notifyDisplayLoad(assetId, player, targetUri, 'loading');
      }
      try {
        await player.replaceAsync({ uri: targetUri });
        const isDirectFile =
          targetUri.startsWith('ph://') || targetUri.startsWith('file://');
        if (isDirectFile || player.status === 'readyToPlay') {
          setSourceReady(true);
          setLoadingStageLabel(null);
          if (isPooled) {
            videoPreloadPool.notifyDisplayLoad(assetId, player, targetUri, 'ready');
          }
        }
        startPlaybackIfAllowed();
        return true;
      } catch {
        if (isPooled) {
          videoPreloadPool.notifyDisplayLoad(assetId, player, targetUri, 'error');
        }
        return false;
      }
    },
    [assetId, isPooled, player, startPlaybackIfAllowed]
  );

  const advanceFallbackStage = useCallback(
    async (reason?: string) => {
      if (isAdvancingStageRef.current) {
        return;
      }
      isAdvancingStageRef.current = true;

      try {
        while (fallbackStepRef.current < 2 && onRequestFallbackUri) {
          const nextStage: VideoFallbackStage =
            fallbackStepRef.current === 0 ? 'export' : 'cacheCopy';
          fallbackStepRef.current = (fallbackStepRef.current + 1) as 1 | 2;

          setLoadingStageLabel(
            nextStage === 'export' ? 'Preparing video…' : 'Caching video for playback…'
          );

          const fallbackUri = await onRequestFallbackUri(nextStage);
          if (fallbackUri && fallbackUri !== activeUriRef.current) {
            const loaded = await loadIntoPlayer(
              fallbackUri,
              nextStage === 'export' ? 'Opening video…' : 'Opening cached video…'
            );
            if (loaded) {
              return;
            }
          }
        }

        setLoadingStageLabel(null);
        setFailedMessage(
          reason || 'Unable to play video — check iCloud connection or tap Retry'
        );
      } finally {
        isAdvancingStageRef.current = false;
      }
    },
    [onRequestFallbackUri, loadIntoPlayer]
  );

  // Initial load:
  // 1) Preloaded ready in pool -> call `player.play()` IMMEDIATELY (do NOT wait on
  //    `status === 'readyToPlay'`, because paused AVPlayers in expo-video stay `'loading'`
  //    until `play()` kicks `timeControlStatus`!).
  // 2) Preload already in-flight -> await the SAME promise instead of restarting, then `play()`.
  // 3) Cold load -> call `loadIntoPlayer` immediately.
  useEffect(() => {
    let cancelled = false;
    fallbackStepRef.current = 0;
    userPausedRef.current = false;

    if (!consumedPreloadRef.current && initialLoadedUri === uri) {
      if (isPreloadedReady) {
        consumedPreloadRef.current = true;
        activeUriRef.current = uri;
        const timer = setTimeout(() => {
          setSourceReady(true);
          setLoadingStageLabel(null);
          setFailedMessage(null);
        }, 0);
        startPlaybackIfAllowed();
        return () => clearTimeout(timer);
      }

      if (inFlightPreloadPromise) {
        consumedPreloadRef.current = true;
        activeUriRef.current = uri;
        void inFlightPreloadPromise.then((ok) => {
          if (cancelled) return;
          if (ok) {
            setSourceReady(true);
            setLoadingStageLabel(null);
            setFailedMessage(null);
            startPlaybackIfAllowed();
          } else {
            void advanceFallbackStage('Could not open primary video source');
          }
        });
        return () => {
          cancelled = true;
        };
      }
    }

    consumedPreloadRef.current = true;

    const start = async () => {
      const ok = await loadIntoPlayer(uri, defaultLoadingLabel);
      if (!ok && !cancelled) {
        await advanceFallbackStage('Could not open primary video source');
      }
    };

    void start();
    return () => {
      cancelled = true;
    };
  }, [
    uri,
    defaultLoadingLabel,
    isPreloadedReady,
    inFlightPreloadPromise,
    initialLoadedUri,
    startPlaybackIfAllowed,
    loadIntoPlayer,
    advanceFallbackStage,
  ]);

  // Listen to `sourceLoad` (fires on iOS as soon as AVPlayerItem is ready, even while paused)
  useEffect(() => {
    const sub = player.addListener('sourceLoad', () => {
      if (player.status === 'error') {
        return;
      }
      setSourceReady(true);
      setLoadingStageLabel(null);
      setFailedMessage(null);
      if (isPooled) {
        videoPreloadPool.notifyDisplayLoad(assetId, player, activeUriRef.current, 'ready');
      }
      if (isActiveRef.current && autoPlayRef.current && !userPausedRef.current && !player.playing) {
        startPlaybackIfAllowed();
      }
    });
    return () => {
      sub.remove();
    };
  }, [assetId, isPooled, player, startPlaybackIfAllowed]);

  // React to player status transitions
  useEffect(() => {
    if (status === 'readyToPlay') {
      if (isPooled) {
        videoPreloadPool.notifyDisplayLoad(assetId, player, activeUriRef.current, 'ready');
      }
      const timer = setTimeout(() => {
        setSourceReady(true);
        setLoadingStageLabel(null);
        setFailedMessage(null);
      }, 0);
      if (effectivelyActive && autoPlay && !userPausedRef.current && !player.playing) {
        player.play();
      }
      return () => clearTimeout(timer);
    }

    if (status === 'error') {
      if (isPooled) {
        videoPreloadPool.notifyDisplayLoad(assetId, player, activeUriRef.current, 'error');
      }
      const timer = setTimeout(() => {
        setSourceReady(false);
        void advanceFallbackStage(statusError?.message);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [
    assetId,
    isPooled,
    status,
    statusError,
    effectivelyActive,
    autoPlay,
    player,
    advanceFallbackStage,
  ]);

  // Pause immediately & silence timer events when inactive OR while fullscreen viewer is open
  useEffect(() => {
    try {
      Reflect.set(player, 'timeUpdateEventInterval', effectivelyActive ? 0.2 : 0);
    } catch {
      // Non-fatal
    }
    if (!effectivelyActive) {
      player.pause();
    } else if (
      autoPlay &&
      !userPausedRef.current &&
      (sourceReady || status === 'readyToPlay' || player.status === 'readyToPlay')
    ) {
      player.play();
    }
  }, [effectivelyActive, autoPlay, sourceReady, status, player]);

  // Keep native AVPlayer mute state synced with session mute preference
  useEffect(() => {
    try {
      Reflect.set(player, 'muted', muted);
    } catch {
      // Non-fatal
    }
  }, [player, muted]);

  // Sync playback position & mute state when returning from VideoFullscreenViewer
  useEffect(() => {
    if (
      !resumeState ||
      resumeState.assetId !== assetId ||
      resumeState.nonce === appliedResumeNonceRef.current
    ) {
      return;
    }
    appliedResumeNonceRef.current = resumeState.nonce;
    const timer = setTimeout(() => {
      if (!onMuteChange) {
        setLocalMuted(resumeState.muted);
      }
      setCurrentSec(resumeState.time);
      try {
        Reflect.set(player, 'muted', resumeState.muted);
        Reflect.set(player, 'currentTime', resumeState.time);
      } catch {
        // Non-fatal
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [resumeState, assetId, player, onMuteChange]);

  useEffect(() => {
    const sub = player.addListener('timeUpdate', (payload) => {
      setCurrentSec(payload.currentTime);
    });
    return () => {
      sub.remove();
    };
  }, [player]);

  const totalDuration = player.duration > 0 ? player.duration : fallbackDuration;

  const handleFirstFrameRender = useCallback(() => {
    setFirstFrameRendered(true);
  }, []);

  const isLoading =
    !isPlaying &&
    !sourceReady &&
    (Boolean(loadingStageLabel) || status === 'loading');

  const togglePlay = useCallback(() => {
    if (isLoading) {
      return;
    }
    if (player.playing) {
      userPausedRef.current = true;
      player.pause();
    } else {
      userPausedRef.current = false;
      player.play();
    }
  }, [isLoading, player]);

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    if (onMuteChange) {
      onMuteChange(nextMuted);
    } else {
      setLocalMuted(nextMuted);
    }
    Reflect.set(player, 'muted', nextMuted);
  }, [player, onMuteChange]);

  const handleFullscreen = useCallback(() => {
    try {
      player.pause();
    } catch {
      // Non-fatal
    }
    onOpenFullscreen?.({
      currentTime: currentSecRef.current,
      muted: mutedRef.current,
    });
  }, [player, onOpenFullscreen]);

  const handleSeekStart = useCallback(() => {
    wasPlayingBeforeScrubRef.current = player.playing;
    if (player.playing) {
      player.pause();
    }
    try {
      Reflect.set(player, 'scrubbingModeOptions', { scrubbingModeEnabled: true });
      Reflect.set(player, 'seekTolerance', { toleranceBefore: 0.2, toleranceAfter: 0.2 });
    } catch {
      // Unsupported on Web
    }
  }, [player]);

  const handleSeekChange = useCallback(
    (seconds: number) => {
      const clamped =
        totalDuration > 0 ? Math.max(0, Math.min(totalDuration, seconds)) : Math.max(0, seconds);
      setCurrentSec(clamped);
      try {
        Reflect.set(player, 'currentTime', clamped);
      } catch {
        // Non-fatal
      }
    },
    [player, totalDuration]
  );

  const handleSeekEnd = useCallback(
    (seconds: number) => {
      const clamped =
        totalDuration > 0 ? Math.max(0, Math.min(totalDuration, seconds)) : Math.max(0, seconds);
      try {
        Reflect.set(player, 'scrubbingModeOptions', { scrubbingModeEnabled: false });
        Reflect.set(player, 'seekTolerance', { toleranceBefore: 0, toleranceAfter: 0 });
        Reflect.set(player, 'currentTime', clamped);
      } catch {
        // Non-fatal
      }
      if (wasPlayingBeforeScrubRef.current && isActiveRef.current && !userPausedRef.current) {
        player.play();
      }
    },
    [player, totalDuration]
  );

  const handleSkipBy = useCallback(
    (delta: number) => {
      const next =
        totalDuration > 0
          ? Math.max(0, Math.min(totalDuration, currentSecRef.current + delta))
          : Math.max(0, currentSecRef.current + delta);
      setCurrentSec(next);
      try {
        Reflect.set(player, 'currentTime', next);
      } catch {
        // Non-fatal
      }
    },
    [player, totalDuration]
  );

  const handleRetry = useCallback(() => {
    fallbackStepRef.current = 0;
    userPausedRef.current = false;
    void loadIntoPlayer(uri, 'Retrying video…').then((ok) => {
      if (!ok) {
        void advanceFallbackStage('Retry failed');
      }
    });
  }, [uri, loadIntoPlayer, advanceFallbackStage]);

  const showPosterBehind =
    Boolean(posterUri) && !firstFrameRendered && !(isPlaying && currentSec > 0.05);
  const isPhPoster = Boolean(posterUri && posterUri.startsWith('ph://'));

  // Tell the preload pool while the active video is loading so background iCloud downloads
  // yield 100% of Wi-Fi & PhotoKit priority to the video the user is actually viewing.
  useEffect(() => {
    if (!isPooled) {
      return;
    }
    const busy = effectivelyActive && isLoading;
    videoPreloadPool.setActiveVideoBusy(assetId, busy);
    return () => {
      videoPreloadPool.setActiveVideoBusy(assetId, false);
    };
  }, [assetId, isPooled, effectivelyActive, isLoading]);

  return (
    <View style={styles.container}>
      {/* Keep crisp cached poster behind transparent VideoView until first video frame paints (0ms black flash) */}
      {showPosterBehind && posterUri ? (
        <Image
          source={{ uri: posterUri }}
          recyclingKey={assetId}
          cachePolicy={isPhPoster ? 'memory' : 'memory-disk'}
          allowDownscaling={!isPhPoster}
          contentFit="contain"
          transition={0}
          style={styles.posterImage}
        />
      ) : null}

      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsVideoFrameAnalysis={false}
        onFirstFrameRender={handleFirstFrameRender}
        playsInline
      />

      {/* Tap surface for play/pause without obstructing edge swipes */}
      <Pressable
        style={styles.tapOverlay}
        onPress={togglePlay}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? 'Pause video' : 'Play video'}
      >
        {isLoading ? (
          <View style={styles.loadingPill}>
            <ActivityIndicator size="small" color={COLORS.white} />
            <Text style={styles.loadingText}>
              {!isLocal && (!loadingStageLabel || loadingStageLabel === 'Loading video…')
                ? 'Downloading from iCloud…'
                : (loadingStageLabel ?? defaultLoadingLabel)}
            </Text>
          </View>
        ) : failedMessage ? null : !isPlaying ? (
          <View style={styles.centerPlayCircle}>
            <Ionicons name="play" size={32} color={COLORS.white} style={styles.playIconShift} />
          </View>
        ) : null}
      </Pressable>

      {/* Error recovery banner */}
      {failedMessage && !isLoading && (
        <View style={styles.errorBanner}>
          <Ionicons name="warning-outline" size={16} color={COLORS.undo} />
          <Text style={styles.errorText} numberOfLines={3}>
            {failedMessage}
          </Text>
          <Pressable style={styles.retryBtn} onPress={handleRetry}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      )}

      {/* Top-right controls: Mute + Safe In-Tree Fullscreen Viewer */}
      <View style={styles.topRightControls}>
        <Pressable
          style={styles.controlCircle}
          onPress={toggleMute}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={muted ? 'Unmute video' : 'Mute video'}
        >
          <Ionicons
            name={muted ? 'volume-mute' : 'volume-high'}
            size={18}
            color={COLORS.white}
          />
        </Pressable>

        {onOpenFullscreen && (
          <Pressable
            style={styles.controlCircle}
            onPress={handleFullscreen}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Open fullscreen video player"
          >
            <Ionicons name="expand-outline" size={17} color={COLORS.white} />
          </Pressable>
        )}
      </View>

      {/* Interactive Scrubbing Timeline & Quick Skip Controls */}
      <View style={styles.scrubberContainer}>
        <VideoScrubberBar
          currentTime={currentSec}
          duration={totalDuration}
          isPlaying={isPlaying}
          disabled={isLoading || Boolean(failedMessage)}
          compact
          gestureLock={gestureLock}
          onSeekStart={handleSeekStart}
          onSeekChange={handleSeekChange}
          onSeekEnd={handleSeekEnd}
          onTogglePlay={togglePlay}
          onSkipBy={handleSkipBy}
        />
      </View>
    </View>
  );
}

function NativePooledVideoPlayer(props: VideoCardPlayerProps) {
  const { assetId, uri, isLocal = true } = props;
  const [session] = useState(() => videoPreloadPool.acquireForDisplay(assetId, uri, isLocal));

  useEffect(() => {
    videoPreloadPool.claim(assetId, session.player);
    return () => {
      videoPreloadPool.releaseClaim(assetId, session.player);
    };
  }, [assetId, session.player]);

  return (
    <VideoCardPlayerView
      {...props}
      player={session.player}
      isPooled
      isPreloadedReady={session.isPreloadedReady}
      inFlightPreloadPromise={session.inFlightPromise}
      initialLoadedUri={session.loadedUri}
      initialStatus={session.initialStatus}
    />
  );
}

function WebStandaloneVideoPlayer(props: VideoCardPlayerProps) {
  const { defaultMuted } = props;
  const player = useVideoPlayer(null, (instance) => {
    instance.loop = true;
    instance.muted = defaultMuted;
    instance.timeUpdateEventInterval = 0.2;
  });

  return (
    <VideoCardPlayerView
      {...props}
      player={player}
      isPooled={false}
      isPreloadedReady={false}
      inFlightPreloadPromise={null}
      initialLoadedUri=""
      initialStatus={player.status}
    />
  );
}

export function VideoCardPlayer(props: VideoCardPlayerProps) {
  if (isNativeVideoPoolingSupported()) {
    return <NativePooledVideoPlayer {...props} />;
  }
  return <WebStandaloneVideoPlayer {...props} />;
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: COLORS.black,
  },
  posterImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  video: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  tapOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(9, 12, 18, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  loadingText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  centerPlayCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(9, 12, 18, 0.68)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playIconShift: {
    marginLeft: 3,
  },
  errorBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: '42%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(9, 12, 18, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    zIndex: 12,
  },
  errorText: {
    flex: 1,
    color: '#FEF3C7',
    fontSize: 12,
    lineHeight: 16,
  },
  retryBtn: {
    backgroundColor: COLORS.undo,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  retryBtnText: {
    color: COLORS.black,
    fontSize: 12,
    fontWeight: '800',
  },
  topRightControls: {
    position: 'absolute',
    top: 14,
    right: 14,
    flexDirection: 'row',
    gap: 8,
    zIndex: 20,
  },
  controlCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(9, 12, 18, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrubberContainer: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 78,
    zIndex: 20,
  },
});
