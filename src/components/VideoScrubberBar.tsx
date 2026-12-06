import React, { useCallback, useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme/colors';
import { formatDuration } from '../utils/format';

interface VideoScrubberBarProps {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  disabled?: boolean;
  compact?: boolean;
  /** Optional UI-thread lock shared with DeckCardItem so scrubbing never drags the card */
  gestureLock?: SharedValue<boolean>;
  onSeekStart?: () => void;
  onSeekChange: (seconds: number) => void;
  onSeekEnd?: (seconds: number) => void;
  onTogglePlay?: () => void;
  onSkipBy?: (deltaSeconds: number) => void;
}

const SCRUB_MIN_FRACTION_STEP = 0.015;

export function VideoScrubberBar({
  currentTime,
  duration,
  isPlaying,
  disabled = false,
  compact = false,
  gestureLock,
  onSeekStart,
  onSeekChange,
  onSeekEnd,
  onTogglePlay,
  onSkipBy,
}: VideoScrubberBarProps) {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const clampedTime =
    safeDuration > 0 ? Math.max(0, Math.min(safeDuration, currentTime)) : Math.max(0, currentTime);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(clampedTime);

  const trackWidthSV = useSharedValue(0);
  const isDraggingSV = useSharedValue(false);
  const dragFractionSV = useSharedValue(0);
  const progressFractionSV = useSharedValue(safeDuration > 0 ? clampedTime / safeDuration : 0);
  const lastSeekFracSV = useSharedValue(-1);

  useEffect(() => {
    const fraction = safeDuration > 0 ? Math.max(0, Math.min(1, clampedTime / safeDuration)) : 0;
    progressFractionSV.set(fraction);
  }, [clampedTime, safeDuration, progressFractionSV]);

  // Release any parent gesture lock if this scrubber unmounts mid-drag
  useEffect(() => {
    return () => {
      if (gestureLock) {
        gestureLock.set(false);
      }
    };
  }, [gestureLock]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      if (width > 0) {
        trackWidthSV.set(width);
      }
    },
    [trackWidthSV]
  );

  const handleScrubStartRN = useCallback(
    (target: number) => {
      setIsScrubbing(true);
      setScrubTime(target);
      onSeekStart?.();
      onSeekChange(target);
    },
    [onSeekStart, onSeekChange]
  );

  const handleScrubMoveRN = useCallback(
    (target: number, emitSeek: boolean) => {
      setScrubTime(target);
      if (emitSeek) {
        onSeekChange(target);
      }
    },
    [onSeekChange]
  );

  const handleScrubEndRN = useCallback(
    (target: number) => {
      setIsScrubbing(false);
      setScrubTime(target);
      onSeekChange(target);
      onSeekEnd?.(target);
      // Unlock parent card swipe AFTER the synchronous touch-up event finishes
      // propagating to DeckCardItem's panGesture.onEnd so scrubbing NEVER triggers a swipe!
      if (gestureLock) {
        gestureLock.set(false);
      }
    },
    [onSeekChange, onSeekEnd, gestureLock]
  );

  const scrubGesture = Gesture.Pan()
    .enabled(!disabled && safeDuration > 0)
    .minDistance(0)
    .shouldCancelWhenOutside(false)
    .onBegin((event) => {
      if (gestureLock) {
        gestureLock.set(true);
      }
      isDraggingSV.set(true);
      const width = trackWidthSV.value;
      const frac = width > 0 ? Math.max(0, Math.min(1, event.x / width)) : 0;
      dragFractionSV.set(frac);
      lastSeekFracSV.set(frac);
      scheduleOnRN(handleScrubStartRN, frac * safeDuration);
    })
    .onUpdate((event) => {
      const width = trackWidthSV.value;
      const frac = width > 0 ? Math.max(0, Math.min(1, event.x / width)) : 0;
      dragFractionSV.set(frac);
      const emitSeek = Math.abs(frac - lastSeekFracSV.value) >= SCRUB_MIN_FRACTION_STEP;
      if (emitSeek) {
        lastSeekFracSV.set(frac);
      }
      scheduleOnRN(handleScrubMoveRN, frac * safeDuration, emitSeek);
    })
    .onFinalize((event) => {
      const width = trackWidthSV.value;
      const frac =
        width > 0
          ? Math.max(0, Math.min(1, event.x / width))
          : dragFractionSV.value;
      dragFractionSV.set(frac);
      progressFractionSV.set(frac);
      isDraggingSV.set(false);
      scheduleOnRN(handleScrubEndRN, frac * safeDuration);
    });

  const fillStyle = useAnimatedStyle(() => {
    const frac = isDraggingSV.value ? dragFractionSV.value : progressFractionSV.value;
    const width = trackWidthSV.value;
    return {
      width: width > 0 ? frac * width : 0,
    };
  });

  const thumbSize = compact ? 14 : 18;

  const thumbStyle = useAnimatedStyle(() => {
    const frac = isDraggingSV.value ? dragFractionSV.value : progressFractionSV.value;
    const width = trackWidthSV.value;
    const scale = isDraggingSV.value ? 1.32 : 1;
    return {
      transform: [
        { translateX: width > 0 ? frac * width - thumbSize / 2 : -thumbSize / 2 },
        { scale },
      ],
    };
  }, [thumbSize]);

  const displayedSec = isScrubbing ? scrubTime : clampedTime;
  const skipDelta = compact ? 5 : 10;

  return (
    <View style={styles.wrapper}>
      {/* Top Row: Play/Pause + Live Time + Optional Quick Skip Chips */}
      <View style={styles.topRow}>
        <Pressable
          style={[styles.timePill, isScrubbing && styles.timePillActive]}
          onPress={onTogglePlay}
          disabled={!onTogglePlay || disabled}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause video' : 'Play video'}
        >
          <Ionicons
            name={isScrubbing ? 'swap-horizontal' : isPlaying ? 'pause' : 'play'}
            size={compact ? 11 : 13}
            color={isScrubbing ? COLORS.cloud : COLORS.white}
          />
          <Text style={[styles.timeText, !compact && styles.timeTextLarge]}>
            {formatDuration(displayedSec)} / {formatDuration(safeDuration)}
          </Text>
        </Pressable>

        {onSkipBy && safeDuration > 0 && (
          <View style={styles.skipRow}>
            <Pressable
              style={styles.skipChip}
              onPress={() => onSkipBy(-skipDelta)}
              disabled={disabled}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Rewind ${skipDelta} seconds`}
            >
              <Ionicons name="play-back" size={10} color={COLORS.textPrimary} />
              <Text style={styles.skipChipText}>{skipDelta}s</Text>
            </Pressable>

            <Pressable
              style={styles.skipChip}
              onPress={() => onSkipBy(skipDelta)}
              disabled={disabled}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Forward ${skipDelta} seconds`}
            >
              <Text style={styles.skipChipText}>{skipDelta}s</Text>
              <Ionicons name="play-forward" size={10} color={COLORS.textPrimary} />
            </Pressable>
          </View>
        )}
      </View>

      {/* Interactive Scrubbing Track — claims horizontal drags before parent card swipe */}
      <GestureDetector gesture={scrubGesture}>
        <View
          style={[styles.touchArea, !compact && styles.touchAreaLarge]}
          onLayout={handleLayout}
          accessibilityRole="adjustable"
          accessibilityLabel="Video timeline scrubber"
        >
          <View style={[styles.trackBg, isScrubbing && styles.trackBgActive]}>
            <Animated.View style={[styles.trackFill, fillStyle]} />
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                width: thumbSize,
                height: thumbSize,
                borderRadius: thumbSize / 2,
              },
              isScrubbing && styles.thumbActive,
              thumbStyle,
            ]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(9, 12, 18, 0.76)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  timePillActive: {
    backgroundColor: 'rgba(14, 116, 144, 0.85)',
    borderColor: 'rgba(56, 189, 248, 0.6)',
  },
  timeText: {
    color: COLORS.textPrimary,
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  timeTextLarge: {
    fontSize: 13,
  },
  skipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  skipChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(9, 12, 18, 0.76)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  skipChipText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  touchArea: {
    height: 34,
    justifyContent: 'center',
    position: 'relative',
  },
  touchAreaLarge: {
    height: 42,
  },
  trackBg: {
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    overflow: 'hidden',
  },
  trackBgActive: {
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
  },
  trackFill: {
    height: '100%',
    backgroundColor: COLORS.white,
    borderRadius: 3,
  },
  thumb: {
    position: 'absolute',
    left: 0,
    backgroundColor: COLORS.white,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.55,
    shadowRadius: 4,
    elevation: 4,
  },
  thumbActive: {
    backgroundColor: '#E0F2FE',
    borderWidth: 2,
    borderColor: COLORS.cloud,
  },
});
