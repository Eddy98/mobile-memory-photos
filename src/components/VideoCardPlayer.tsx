import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme/colors';
import { formatDuration } from '../utils/format';

interface VideoCardPlayerProps {
  uri: string;
  isActive: boolean;
  autoPlay: boolean;
  defaultMuted: boolean;
  fallbackDuration: number;
  onRequestFallbackUri?: () => Promise<string | null>;
}

export function VideoCardPlayer({
  uri,
  isActive,
  autoPlay,
  defaultMuted,
  fallbackDuration,
  onRequestFallbackUri,
}: VideoCardPlayerProps) {
  const [muted, setMuted] = useState(defaultMuted);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [isRecoveringFallback, setIsRecoveringFallback] = useState(false);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);

  const activeUriRef = useRef(uri);
  const triedFallbackRef = useRef(false);
  const userPausedRef = useRef(false);

  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = defaultMuted;
    instance.timeUpdateEventInterval = 0.25;
    if (isActive && autoPlay) {
      instance.play();
    }
  });

  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });

  const { status, error: statusError } = useEvent(player, 'statusChange', {
    status: player.status,
    error: undefined,
  });

  // Start playback reliably once async ph:// or iCloud source transitions to readyToPlay
  useEffect(() => {
    if (status === 'readyToPlay') {
      const clearTimer = setTimeout(() => {
        setFailedMessage(null);
      }, 0);
      if (isActive && autoPlay && !userPausedRef.current && !player.playing) {
        player.play();
      }
      return () => clearTimeout(clearTimer);
    }
  }, [status, isActive, autoPlay, player]);

  // Pause immediately when card is no longer active
  useEffect(() => {
    if (!isActive) {
      player.pause();
    } else if (autoPlay && !userPausedRef.current && status === 'readyToPlay') {
      player.play();
    }
  }, [isActive, autoPlay, status, player]);

  // Automatic fallback for Slo-Mo / trimmed iOS AVComposition videos when ph:// cannot play directly
  useEffect(() => {
    if (status !== 'error') {
      return;
    }

    let cancelled = false;
    const recover = async () => {
      if (onRequestFallbackUri && !triedFallbackRef.current) {
        triedFallbackRef.current = true;
        setIsRecoveringFallback(true);
        setFailedMessage(null);
        try {
          const fallbackUri = await onRequestFallbackUri();
          if (cancelled) return;
          if (fallbackUri && fallbackUri !== activeUriRef.current) {
            activeUriRef.current = fallbackUri;
            await player.replaceAsync(fallbackUri);
            if (!cancelled && isActive && autoPlay && !userPausedRef.current) {
              player.play();
            }
            return;
          }
        } catch {
          // Fall through to error message below
        } finally {
          if (!cancelled) {
            setIsRecoveringFallback(false);
          }
        }
      }

      if (!cancelled) {
        setFailedMessage(
          statusError?.message || 'Unable to load video — may require iCloud connection'
        );
      }
    };

    void recover();
    return () => {
      cancelled = true;
    };
  }, [status, statusError, onRequestFallbackUri, player, isActive, autoPlay]);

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
    if (status === 'loading' || isRecoveringFallback) {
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

  const handleRetry = () => {
    setFailedMessage(null);
    userPausedRef.current = false;
    void player.replaceAsync(activeUriRef.current).then(() => {
      if (isActive && autoPlay) {
        player.play();
      }
    });
  };

  const totalDuration = player.duration > 0 ? player.duration : fallbackDuration;
  const isLoading = status === 'loading' || isRecoveringFallback;

  return (
    <View style={styles.container}>
      <VideoView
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
            <Text style={styles.loadingText}>
              {isRecoveringFallback ? 'Preparing edited video…' : 'Loading video…'}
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
          <Text style={styles.errorText} numberOfLines={2}>
            {failedMessage}
          </Text>
          <Pressable style={styles.retryBtn} onPress={handleRetry}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      )}

      {/* Top-right mute toggle */}
      <Pressable
        style={styles.muteButton}
        onPress={toggleMute}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Unmute video' : 'Mute video'}
      >
        <Ionicons
          name={muted ? 'volume-mute' : 'volume-high'}
          size={18}
          color={COLORS.white}
        />
      </Pressable>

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
    top: '44%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(9, 12, 18, 0.90)',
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
  muteButton: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(9, 12, 18, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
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
