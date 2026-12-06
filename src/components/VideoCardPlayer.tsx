import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme/colors';
import { formatDuration } from '../utils/format';

export type VideoFallbackStage = 'export' | 'cacheCopy';

interface VideoCardPlayerProps {
  uri: string;
  isActive: boolean;
  autoPlay: boolean;
  defaultMuted: boolean;
  fallbackDuration: number;
  onRequestFallbackUri?: (stage: VideoFallbackStage) => Promise<string | null>;
}

export function VideoCardPlayer({
  uri,
  isActive,
  autoPlay,
  defaultMuted,
  fallbackDuration,
  onRequestFallbackUri,
}: VideoCardPlayerProps) {
  const videoViewRef = useRef<VideoView>(null);

  const [muted, setMuted] = useState(defaultMuted);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [loadingStageLabel, setLoadingStageLabel] = useState<string | null>('Loading video…');
  const [failedMessage, setFailedMessage] = useState<string | null>(null);

  const activeUriRef = useRef(uri);
  const fallbackStepRef = useRef<0 | 1 | 2>(0);
  const isAdvancingStageRef = useRef(false);
  const userPausedRef = useRef(false);
  const isActiveRef = useRef(isActive);
  const autoPlayRef = useRef(autoPlay);

  useEffect(() => {
    isActiveRef.current = isActive;
    autoPlayRef.current = autoPlay;
  }, [isActive, autoPlay]);

  // Initialize with `null` so we explicitly await `replaceAsync` (the official expo-video
  // pattern for async `ph://` PhotoKit URLs — avoids unobserved Swift init Task drops).
  const player = useVideoPlayer(null, (instance) => {
    instance.loop = true;
    instance.muted = defaultMuted;
    instance.timeUpdateEventInterval = 0.25;
  });

  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });

  const { status, error: statusError } = useEvent(player, 'statusChange', {
    status: player.status,
    error: undefined,
  });

  const loadIntoPlayer = useCallback(
    async (targetUri: string, label: string): Promise<boolean> => {
      activeUriRef.current = targetUri;
      setLoadingStageLabel(label);
      setFailedMessage(null);
      try {
        await player.replaceAsync({ uri: targetUri });
        if (isActiveRef.current && autoPlayRef.current && !userPausedRef.current) {
          player.play();
        }
        return true;
      } catch {
        return false;
      }
    },
    [player]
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
          reason || 'Unable to play video — check iCloud connection or tap Fullscreen/Retry'
        );
      } finally {
        isAdvancingStageRef.current = false;
      }
    },
    [onRequestFallbackUri, loadIntoPlayer]
  );

  // Initial explicit async load when the card mounts with its primary URI
  useEffect(() => {
    let cancelled = false;
    fallbackStepRef.current = 0;
    userPausedRef.current = false;

    const start = async () => {
      const ok = await loadIntoPlayer(uri, 'Loading video…');
      if (!ok && !cancelled) {
        await advanceFallbackStage('Could not open primary video source');
      }
    };

    void start();
    return () => {
      cancelled = true;
    };
  }, [uri, loadIntoPlayer, advanceFallbackStage]);

  // React to player status transitions
  useEffect(() => {
    if (status === 'readyToPlay') {
      const timer = setTimeout(() => {
        setLoadingStageLabel(null);
        setFailedMessage(null);
      }, 0);
      if (isActive && autoPlay && !userPausedRef.current && !player.playing) {
        player.play();
      }
      return () => clearTimeout(timer);
    }

    if (status === 'error') {
      const timer = setTimeout(() => {
        void advanceFallbackStage(statusError?.message);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [status, statusError, isActive, autoPlay, player, advanceFallbackStage]);

  // Pause immediately when card is no longer active
  useEffect(() => {
    if (!isActive) {
      player.pause();
    } else if (autoPlay && !userPausedRef.current && status === 'readyToPlay') {
      player.play();
    }
  }, [isActive, autoPlay, status, player]);

  useEffect(() => {
    const sub = player.addListener('timeUpdate', (payload) => {
      const total = player.duration > 0 ? player.duration : fallbackDuration;
      setCurrentSec(payload.currentTime);
      if (total > 0) {
        setProgress(Math.max(0, Math.min(1, payload.currentTime / total)));
      }
    });
    return () => {
      sub.remove();
    };
  }, [player, fallbackDuration]);

  const togglePlay = () => {
    if (loadingStageLabel) {
      return;
    }
    if (player.playing) {
      userPausedRef.current = true;
      player.pause();
    } else {
      userPausedRef.current = false;
      player.play();
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    Reflect.set(player, 'muted', nextMuted);
  };

  const handleFullscreen = () => {
    void videoViewRef.current?.enterFullscreen();
  };

  const handleRetry = () => {
    fallbackStepRef.current = 0;
    userPausedRef.current = false;
    void loadIntoPlayer(uri, 'Retrying video…').then((ok) => {
      if (!ok) {
        void advanceFallbackStage('Retry failed');
      }
    });
  };

  const totalDuration = player.duration > 0 ? player.duration : fallbackDuration;
  const isLoading = Boolean(loadingStageLabel) || status === 'loading';

  return (
    <View style={styles.container}>
      <VideoView
        ref={videoViewRef}
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls={false}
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
            <Text style={styles.loadingText}>{loadingStageLabel ?? 'Loading video…'}</Text>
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

      {/* Top-right controls: Mute + Native Fullscreen */}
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

        <Pressable
          style={styles.controlCircle}
          onPress={handleFullscreen}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Open fullscreen video player"
        >
          <Ionicons name="expand-outline" size={17} color={COLORS.white} />
        </Pressable>
      </View>

      {/* Subtle playback progress bar & timer */}
      <View style={styles.progressContainer} pointerEvents="none">
        <View style={styles.timePill}>
          <Ionicons name={isPlaying ? 'pause' : 'play'} size={10} color={COLORS.white} />
          <Text style={styles.timeText}>
            {formatDuration(currentSec)} / {formatDuration(totalDuration)}
          </Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      </View>
    </View>
  );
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
    zIndex: 10,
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
  progressContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 92,
    gap: 6,
  },
  timePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(9, 12, 18, 0.68)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  timeText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.white,
    borderRadius: 2,
  },
});
