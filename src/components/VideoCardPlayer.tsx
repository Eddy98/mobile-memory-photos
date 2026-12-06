import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
}

export function VideoCardPlayer({
  uri,
  isActive,
  autoPlay,
  defaultMuted,
  fallbackDuration,
}: VideoCardPlayerProps) {
  const [muted, setMuted] = useState(defaultMuted);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);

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

  useEffect(() => {
    if (isActive) {
      if (autoPlay) {
        player.play();
      }
    } else {
      player.pause();
    }
  }, [isActive, autoPlay, player]);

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
    if (player.playing) {
      player.pause();
    } else {
      player.play();
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    Reflect.set(player, 'muted', nextMuted);
  };

  const totalDuration = player.duration > 0 ? player.duration : fallbackDuration;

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
        {!isPlaying && (
          <View style={styles.centerPlayCircle}>
            <Ionicons name="play" size={32} color={COLORS.white} style={styles.playIconShift} />
          </View>
        )}
      </Pressable>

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
