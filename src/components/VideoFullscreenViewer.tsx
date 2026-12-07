import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { MediaAsset } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatAssetDate, formatBytes, formatResolution } from '../utils/format';
import { VideoFallbackStage } from './VideoCardPlayer';
import { VideoScrubberBar } from './VideoScrubberBar';

interface VideoFullscreenViewerProps {
  asset: MediaAsset | null;
  videoUri?: string;
  initialTime?: number;
  initialMuted?: boolean;
  onMuteChange?: (muted: boolean) => void;
  onClose: (resumeTime: number, muted: boolean) => void;
  onTrash: (asset: MediaAsset) => void;
  onKeep: (asset: MediaAsset) => void;
  onRequestFallbackUri?: (
    asset: MediaAsset,
    stage: VideoFallbackStage
  ) => Promise<string | null>;
}

const SPEED_OPTIONS = [1, 1.5, 2, 0.5] as const;

interface VideoFullscreenSessionProps {
  asset: MediaAsset;
  videoUri: string;
  initialTime: number;
  initialMuted: boolean;
  onMuteChange?: (muted: boolean) => void;
  onClose: (resumeTime: number, muted: boolean) => void;
  onTrash: (asset: MediaAsset) => void;
  onKeep: (asset: MediaAsset) => void;
  onRequestFallbackUri?: (
    asset: MediaAsset,
    stage: VideoFallbackStage
  ) => Promise<string | null>;
}

/**
 * Full-screen in-tree video player overlay (never uses AVPlayerViewController's native
 * fullscreen transition or RN <Modal>, so exit is ALWAYS instant and reliable on iOS).
 */
function VideoFullscreenSession({
  asset,
  videoUri,
  initialTime,
  initialMuted,
  onMuteChange,
  onClose,
  onTrash,
  onKeep,
  onRequestFallbackUri,
}: VideoFullscreenSessionProps) {
  const [muted, setMuted] = useState(initialMuted);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [currentSec, setCurrentSec] = useState(initialTime);
  const [loadingLabel, setLoadingLabel] = useState<string | null>('Loading video…');
  const [failedMessage, setFailedMessage] = useState<string | null>(null);

  const activeUriRef = useRef(videoUri);
  const fallbackStepRef = useRef<0 | 1 | 2>(0);
  const isAdvancingStageRef = useRef(false);
  const userPausedRef = useRef(false);
  const wasPlayingBeforeScrubRef = useRef(false);
  const appliedInitialSeekRef = useRef(false);
  const currentSecRef = useRef(initialTime);
  const mutedRef = useRef(initialMuted);

  useEffect(() => {
    currentSecRef.current = currentSec;
  }, [currentSec]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const player = useVideoPlayer(null, (instance) => {
    instance.loop = true;
    instance.muted = initialMuted;
    instance.timeUpdateEventInterval = 0.15;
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
      setLoadingLabel(label);
      setFailedMessage(null);
      try {
        await player.replaceAsync({ uri: targetUri });
        if (!appliedInitialSeekRef.current && initialTime > 0.2) {
          appliedInitialSeekRef.current = true;
          try {
            Reflect.set(player, 'currentTime', initialTime);
          } catch {
            // Non-fatal
          }
        }
        if (!userPausedRef.current) {
          player.play();
        }
        return true;
      } catch {
        return false;
      }
    },
    [player, initialTime]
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

          setLoadingLabel(
            nextStage === 'export' ? 'Preparing video…' : 'Caching video for playback…'
          );

          const fallbackUri = await onRequestFallbackUri(asset, nextStage);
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

        setLoadingLabel(null);
        setFailedMessage(reason || 'Unable to play video.');
      } finally {
        isAdvancingStageRef.current = false;
      }
    },
    [asset, onRequestFallbackUri, loadIntoPlayer]
  );

  useEffect(() => {
    let cancelled = false;
    fallbackStepRef.current = 0;
    userPausedRef.current = false;
    appliedInitialSeekRef.current = false;

    const start = async () => {
      const ok = await loadIntoPlayer(videoUri, 'Loading video…');
      if (!ok && !cancelled) {
        await advanceFallbackStage('Could not open video source');
      }
    };

    void start();
    return () => {
      cancelled = true;
    };
  }, [videoUri, loadIntoPlayer, advanceFallbackStage]);

  useEffect(() => {
    if (status === 'readyToPlay') {
      const timer = setTimeout(() => {
        setLoadingLabel(null);
        setFailedMessage(null);
      }, 0);
      if (!appliedInitialSeekRef.current && initialTime > 0.2) {
        appliedInitialSeekRef.current = true;
        try {
          Reflect.set(player, 'currentTime', initialTime);
        } catch {
          // Non-fatal
        }
      }
      if (!userPausedRef.current && !player.playing) {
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
  }, [status, statusError, initialTime, player, advanceFallbackStage]);

  useEffect(() => {
    const sub = player.addListener('timeUpdate', (payload) => {
      setCurrentSec(payload.currentTime);
    });
    return () => {
      sub.remove();
    };
  }, [player]);

  const handleClose = useCallback(() => {
    try {
      player.pause();
    } catch {
      // Non-fatal
    }
    onClose(currentSecRef.current, mutedRef.current);
  }, [player, onClose]);

  // Allow Escape key to exit fullscreen on Web
  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const totalDuration = player.duration > 0 ? player.duration : asset.duration;
  const isLoading = Boolean(loadingLabel) || status === 'loading';
  const playbackRate = SPEED_OPTIONS[speedIndex];

  const togglePlay = useCallback(() => {
    if (loadingLabel) {
      return;
    }
    if (player.playing) {
      userPausedRef.current = true;
      player.pause();
    } else {
      userPausedRef.current = false;
      player.play();
    }
  }, [loadingLabel, player]);

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    setMuted(nextMuted);
    onMuteChange?.(nextMuted);
    Reflect.set(player, 'muted', nextMuted);
  }, [player, onMuteChange]);

  const cycleSpeed = useCallback(() => {
    const nextIdx = (speedIndex + 1) % SPEED_OPTIONS.length;
    setSpeedIndex(nextIdx);
    try {
      Reflect.set(player, 'playbackRate', SPEED_OPTIONS[nextIdx]);
    } catch {
      // Non-fatal on unsupported platforms
    }
  }, [speedIndex, player]);

  const handleSeekStart = useCallback(() => {
    wasPlayingBeforeScrubRef.current = player.playing;
    if (player.playing) {
      player.pause();
    }
    try {
      Reflect.set(player, 'scrubbingModeOptions', { scrubbingModeEnabled: true });
      Reflect.set(player, 'seekTolerance', { toleranceBefore: 0.2, toleranceAfter: 0.2 });
    } catch {
      // Web / unsupported option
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
      if (wasPlayingBeforeScrubRef.current && !userPausedRef.current) {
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

  const is4K = asset.width >= 3840 || asset.height >= 3840;

  return (
    <View style={styles.overlay}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {/* Top Bar — always visible with guaranteed Done / Close button */}
        <View style={styles.topBar}>
          <Pressable
            style={styles.doneBtn}
            onPress={handleClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen video"
          >
            <Ionicons name="close" size={19} color={COLORS.white} />
            <Text style={styles.doneBtnText}>Done</Text>
          </Pressable>

          <View style={styles.titleCol}>
            <View style={styles.metaBadgeRow}>
              <View style={styles.videoBadge}>
                <Ionicons name="videocam" size={11} color={COLORS.white} />
                <Text style={styles.videoBadgeText}>{is4K ? '4K VIDEO' : 'VIDEO'}</Text>
              </View>
              <Text style={styles.sizeText}>
                {asset.fileSizeKnown ? '' : '~'}
                {formatBytes(asset.fileSize)}
              </Text>
            </View>
            <Text style={styles.subMeta} numberOfLines={1}>
              {formatAssetDate(asset.creationTime)} • {formatResolution(asset.width, asset.height)}
            </Text>
          </View>
        </View>

        {/* Full-Height Video Stage */}
        <View style={styles.videoStage}>
          <VideoView
            player={player}
            style={styles.video}
            contentFit="contain"
            nativeControls={false}
            fullscreenOptions={{ enable: false }}
            allowsVideoFrameAnalysis={false}
            playsInline
          />

          <Pressable
            style={styles.tapSurface}
            onPress={togglePlay}
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? 'Pause video' : 'Play video'}
          >
            {isLoading ? (
              <View style={styles.loadingPill}>
                <ActivityIndicator size="small" color={COLORS.white} />
                <Text style={styles.loadingText}>{loadingLabel ?? 'Loading video…'}</Text>
              </View>
            ) : failedMessage ? (
              <View style={styles.errorPill}>
                <Ionicons name="warning-outline" size={16} color={COLORS.undo} />
                <Text style={styles.errorText}>{failedMessage}</Text>
              </View>
            ) : !isPlaying ? (
              <View style={styles.centerPlayCircle}>
                <Ionicons name="play" size={34} color={COLORS.white} style={styles.playShift} />
              </View>
            ) : null}
          </Pressable>
        </View>

        {/* Dedicated Scrubbing & Playback Controls Deck */}
        <View style={styles.controlsDeck}>
          <VideoScrubberBar
            currentTime={currentSec}
            duration={totalDuration}
            isPlaying={isPlaying}
            disabled={isLoading || Boolean(failedMessage)}
            onSeekStart={handleSeekStart}
            onSeekChange={handleSeekChange}
            onSeekEnd={handleSeekEnd}
            onTogglePlay={togglePlay}
          />

          <View style={styles.transportRow}>
            <Pressable
              style={styles.transportBtn}
              onPress={toggleMute}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Unmute video' : 'Mute video'}
            >
              <Ionicons
                name={muted ? 'volume-mute' : 'volume-high'}
                size={20}
                color={COLORS.white}
              />
            </Pressable>

            <Pressable
              style={styles.transportBtn}
              onPress={() => handleSkipBy(-10)}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel="Rewind 10 seconds"
            >
              <Ionicons name="play-back" size={18} color={COLORS.white} />
              <Text style={styles.transportSubText}>10</Text>
            </Pressable>

            <Pressable
              style={styles.playMainBtn}
              onPress={togglePlay}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? 'Pause video' : 'Play video'}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={26}
                color={COLORS.background}
                style={!isPlaying ? styles.playShiftSmall : undefined}
              />
            </Pressable>

            <Pressable
              style={styles.transportBtn}
              onPress={() => handleSkipBy(10)}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel="Forward 10 seconds"
            >
              <Ionicons name="play-forward" size={18} color={COLORS.white} />
              <Text style={styles.transportSubText}>10</Text>
            </Pressable>

            <Pressable
              style={styles.speedBtn}
              onPress={cycleSpeed}
              accessibilityRole="button"
              accessibilityLabel={`Playback speed ${playbackRate}x`}
            >
              <Text style={styles.speedText}>{playbackRate}×</Text>
            </Pressable>
          </View>
        </View>

        {/* Bottom Quick Decision Bar (matches PanoramaViewer) */}
        <View style={styles.decisionBar}>
          <Pressable
            style={[styles.decisionBtn, styles.trashBtn]}
            onPress={() => {
              player.pause();
              onClose(currentSecRef.current, mutedRef.current);
              onTrash(asset);
            }}
            accessibilityRole="button"
            accessibilityLabel="Stage video for deletion"
          >
            <Ionicons name="trash-outline" size={18} color={COLORS.trash} />
            <Text style={[styles.decisionText, { color: '#FECACA' }]}>Stage Trash</Text>
          </Pressable>

          <Pressable
            style={[styles.decisionBtn, styles.keepBtn]}
            onPress={() => {
              player.pause();
              onClose(currentSecRef.current, mutedRef.current);
              onKeep(asset);
            }}
            accessibilityRole="button"
            accessibilityLabel="Keep video"
          >
            <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.keep} />
            <Text style={[styles.decisionText, { color: '#A7F3D0' }]}>Keep Video</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

export function VideoFullscreenViewer({
  asset,
  videoUri,
  initialTime = 0,
  initialMuted = true,
  onMuteChange,
  onClose,
  onTrash,
  onKeep,
  onRequestFallbackUri,
}: VideoFullscreenViewerProps) {
  if (!asset || !videoUri) {
    return null;
  }

  return (
    <VideoFullscreenSession
      key={asset.id}
      asset={asset}
      videoUri={videoUri}
      initialTime={initialTime}
      initialMuted={initialMuted}
      onMuteChange={onMuteChange}
      onClose={onClose}
      onTrash={onTrash}
      onKeep={onKeep}
      onRequestFallbackUri={onRequestFallbackUri}
    />
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#04060A',
    zIndex: 130,
  },
  safeArea: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  doneBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
  titleCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  metaBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  videoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(126, 34, 206, 0.85)',
  },
  videoBadgeText: {
    color: COLORS.white,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  sizeText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  subMeta: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  videoStage: {
    flex: 1,
    backgroundColor: COLORS.black,
    position: 'relative',
  },
  video: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  tapSurface: {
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
    backgroundColor: 'rgba(9, 12, 18, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  loadingText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  errorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(9, 12, 18, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    maxWidth: '86%',
  },
  errorText: {
    color: '#FEF3C7',
    fontSize: 12.5,
  },
  centerPlayCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: 'rgba(9, 12, 18, 0.72)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.32)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playShift: {
    marginLeft: 4,
  },
  playShiftSmall: {
    marginLeft: 2,
  },
  controlsDeck: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    backgroundColor: 'rgba(9, 12, 18, 0.95)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    gap: 10,
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingVertical: 2,
  },
  transportBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  transportSubText: {
    color: COLORS.textSecondary,
    fontSize: 9.5,
    fontWeight: '800',
    marginTop: -2,
    fontVariant: ['tabular-nums'],
  },
  playMainBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  speedBtn: {
    minWidth: 44,
    height: 44,
    paddingHorizontal: 10,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  speedText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  decisionBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.md,
    backgroundColor: 'rgba(9, 12, 18, 0.95)',
  },
  decisionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  trashBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderColor: COLORS.trashBorder,
  },
  keepBtn: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: COLORS.keepBorder,
  },
  decisionText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
