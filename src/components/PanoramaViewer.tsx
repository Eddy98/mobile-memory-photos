import React, { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { MediaAsset } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatAssetDate, formatBytes, formatResolution } from '../utils/format';
import { getAspectRatio, getPanoramaOrientation } from '../utils/mediaHelpers';
import { openInPhotosApp } from '../utils/photosApp';

interface PanoramaViewerProps {
  asset: MediaAsset | null;
  imageUri?: string;
  thumbnailUri?: string;
  onClose: () => void;
  onTrash: (asset: MediaAsset) => void;
  onKeep: (asset: MediaAsset) => void;
}

export function PanoramaViewer({
  asset,
  imageUri,
  thumbnailUri,
  onClose,
  onTrash,
  onKeep,
}: PanoramaViewerProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [viewMode, setViewMode] = useState<'pan' | 'fit'>('pan');
  const [zoomed, setZoomed] = useState(false);
  const [autoPanning, setAutoPanning] = useState(false);
  const [scrollFraction, setScrollFraction] = useState(0);
  const [photosNote, setPhotosNote] = useState<string | null>(null);

  const scrollPosRef = useRef(0);
  const maxScrollRef = useRef(1);
  const directionRef = useRef<1 | -1>(1);

  const orientation = asset ? getPanoramaOrientation(asset) : 'horizontal';
  const isHorizontal = orientation === 'horizontal';
  const aspectRatio = asset ? getAspectRatio(asset) : 3;

  // Calculate crisp stage & full-panorama canvas sizes
  const stageWidth = Math.min(windowWidth, 680);
  const stageHeight = Math.max(260, windowHeight - 280);

  let panWidth = stageWidth;
  let panHeight = stageHeight;
  if (isHorizontal) {
    const scaleFactor = zoomed ? 1.0 : 0.78;
    panHeight = Math.max(220, Math.round(stageHeight * scaleFactor));
    panWidth = Math.max(Math.round(stageWidth * 1.65), Math.round(panHeight * aspectRatio));
    if (zoomed) {
      panWidth = Math.round(panWidth * 1.4);
    }
  } else {
    const scaleFactor = zoomed ? 1.0 : 0.88;
    panWidth = Math.max(220, Math.round(stageWidth * scaleFactor));
    panHeight = Math.max(Math.round(stageHeight * 1.65), Math.round(panWidth / aspectRatio));
    if (zoomed) {
      panHeight = Math.round(panHeight * 1.4);
    }
  }

  const maxScrollDistance = isHorizontal
    ? Math.max(1, panWidth - stageWidth)
    : Math.max(1, panHeight - stageHeight);

  useEffect(() => {
    maxScrollRef.current = maxScrollDistance;
  }, [maxScrollDistance]);

  // Reset state whenever a different panorama is opened
  useEffect(() => {
    if (!asset) return;
    const timer = setTimeout(() => {
      setViewMode('pan');
      setZoomed(false);
      setAutoPanning(false);
      setScrollFraction(0);
      setPhotosNote(null);
      scrollPosRef.current = 0;
      directionRef.current = 1;
      scrollRef.current?.scrollTo({ x: 0, y: 0, animated: false });
    }, 0);
    return () => clearTimeout(timer);
  }, [asset]);

  // Smooth auto-pan sweep across the entire panorama
  useEffect(() => {
    if (!autoPanning || viewMode !== 'pan' || !asset) {
      return;
    }

    const stepPx = Math.max(3, Math.round(maxScrollRef.current / 180));
    const interval = setInterval(() => {
      const maxOffset = maxScrollRef.current;
      let nextPos = scrollPosRef.current + stepPx * directionRef.current;

      if (nextPos >= maxOffset) {
        nextPos = maxOffset;
        directionRef.current = -1;
      } else if (nextPos <= 0) {
        nextPos = 0;
        directionRef.current = 1;
      }

      scrollPosRef.current = nextPos;
      setScrollFraction(maxOffset > 0 ? nextPos / maxOffset : 0);

      if (isHorizontal) {
        scrollRef.current?.scrollTo({ x: nextPos, y: 0, animated: false });
      } else {
        scrollRef.current?.scrollTo({ x: 0, y: nextPos, animated: false });
      }
    }, 24);

    return () => clearInterval(interval);
  }, [autoPanning, viewMode, asset, isHorizontal]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = isHorizontal
        ? event.nativeEvent.contentOffset.x
        : event.nativeEvent.contentOffset.y;
      scrollPosRef.current = Math.max(0, offset);
      const frac = maxScrollRef.current > 0 ? offset / maxScrollRef.current : 0;
      setScrollFraction(Math.max(0, Math.min(1, frac)));
    },
    [isHorizontal]
  );

  const jumpToFraction = useCallback(
    (fraction: number) => {
      setAutoPanning(false);
      const clamped = Math.max(0, Math.min(1, fraction));
      const target = clamped * maxScrollRef.current;
      scrollPosRef.current = target;
      setScrollFraction(clamped);
      if (isHorizontal) {
        scrollRef.current?.scrollTo({ x: target, y: 0, animated: true });
      } else {
        scrollRef.current?.scrollTo({ x: 0, y: target, animated: true });
      }
    },
    [isHorizontal]
  );

  if (!asset) {
    return null;
  }

  const displayUri = imageUri || thumbnailUri || asset.uri;
  const visibleWindowRatio = isHorizontal
    ? Math.max(0.14, Math.min(1, stageWidth / panWidth))
    : Math.max(0.14, Math.min(1, stageHeight / panHeight));
  const indicatorLeftPct = scrollFraction * (1 - visibleWindowRatio) * 100;
  const indicatorWidthPct = visibleWindowRatio * 100;

  return (
    <View style={styles.overlay}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.titleCol}>
          <View style={styles.panoBadgeRow}>
            <View style={styles.panoBadge}>
              <Ionicons name="scan-outline" size={12} color={COLORS.cloud} />
              <Text style={styles.panoBadgeText}>
                {isHorizontal ? 'PANORAMA' : 'VERTICAL PANO'}
              </Text>
            </View>
            <Text style={styles.metaText}>{formatBytes(asset.fileSize)}</Text>
          </View>
          <Text style={styles.subMeta} numberOfLines={1}>
            {formatAssetDate(asset.creationTime)} • {formatResolution(asset.width, asset.height)}
          </Text>
        </View>

        <Pressable
          style={styles.closeBtn}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close panorama viewer"
        >
          <Ionicons name="close" size={20} color={COLORS.textPrimary} />
        </Pressable>
      </View>

      {/* Main Panorama Stage */}
      <View style={[styles.stage, { width: stageWidth, height: stageHeight }]}>
        {viewMode === 'fit' ? (
          <View style={styles.fitContainer}>
            <Image
              source={{ uri: displayUri }}
              placeholder={thumbnailUri ? { uri: thumbnailUri } : undefined}
              contentFit="contain"
              style={styles.fitImage}
            />
            <View style={styles.hintPill}>
              <Ionicons name="eye-outline" size={13} color={COLORS.textSecondary} />
              <Text style={styles.hintPillText}>
                Full panorama overview — switch to Pan Mode to inspect details
              </Text>
            </View>
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            horizontal={isHorizontal}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            decelerationRate="fast"
            scrollEventThrottle={16}
            onScroll={handleScroll}
            onScrollBeginDrag={() => setAutoPanning(false)}
            contentContainerStyle={styles.scrollContentCenter}
            style={styles.scrollView}
          >
            <Image
              source={{ uri: displayUri }}
              placeholder={thumbnailUri ? { uri: thumbnailUri } : undefined}
              contentFit="contain"
              style={{ width: panWidth, height: panHeight }}
            />
          </ScrollView>
        )}
      </View>

      {/* Mini Panorama Overview Scrubber (Pan Mode) */}
      {viewMode === 'pan' && (
        <View style={styles.minimapWrapper}>
          <Pressable
            style={styles.minimapTrack}
            onPress={(e) => {
              const tapX = e.nativeEvent.locationX;
              const trackWidth = Math.min(stageWidth - 40, 360);
              if (trackWidth > 0) {
                jumpToFraction(tapX / trackWidth);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Jump along panorama"
          >
            {displayUri ? (
              <Image
                source={{ uri: thumbnailUri || displayUri }}
                contentFit="cover"
                style={styles.minimapImage}
              />
            ) : null}
            <View style={styles.minimapDim} />
            <View
              style={[
                styles.minimapViewport,
                {
                  left: `${indicatorLeftPct}%`,
                  width: `${indicatorWidthPct}%`,
                },
              ]}
            />
          </Pressable>
          <Text style={styles.minimapHint}>
            {isHorizontal ? 'Swipe left/right to pan' : 'Scroll up/down to pan'} • Tap bar to jump
          </Text>
        </View>
      )}

      {/* Pano Action Toolbar */}
      <View style={styles.actionsToolbar}>
        <Pressable
          style={[styles.toolChip, viewMode === 'fit' && styles.toolChipActive]}
          onPress={() => {
            setAutoPanning(false);
            setViewMode((prev) => (prev === 'pan' ? 'fit' : 'pan'));
          }}
          accessibilityRole="button"
          accessibilityLabel={viewMode === 'pan' ? 'Fit full panorama' : 'Pan panorama'}
        >
          <Ionicons
            name={viewMode === 'pan' ? 'contract-outline' : 'expand-outline'}
            size={15}
            color={viewMode === 'fit' ? COLORS.white : COLORS.textPrimary}
          />
          <Text style={styles.toolChipText}>
            {viewMode === 'pan' ? 'Fit Full' : 'Pan Mode'}
          </Text>
        </Pressable>

        {viewMode === 'pan' && (
          <>
            <Pressable
              style={[styles.toolChip, autoPanning && styles.toolChipActive]}
              onPress={() => setAutoPanning((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={autoPanning ? 'Stop auto-pan' : 'Start auto-pan'}
            >
              <Ionicons
                name={autoPanning ? 'pause' : 'play'}
                size={14}
                color={COLORS.white}
              />
              <Text style={styles.toolChipText}>
                {autoPanning ? 'Stop Pan' : 'Auto-Pan'}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.toolChip, zoomed && styles.toolChipActive]}
              onPress={() => {
                setAutoPanning(false);
                setZoomed((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityLabel={zoomed ? 'Zoom out to 1x' : 'Zoom in to 2x'}
            >
              <Ionicons name="search-outline" size={14} color={COLORS.white} />
              <Text style={styles.toolChipText}>{zoomed ? '2× Zoom' : '1× Zoom'}</Text>
            </Pressable>
          </>
        )}

        <Pressable
          style={styles.toolChip}
          onPress={async () => {
            const res = await openInPhotosApp(asset.filename);
            if (!res.opened && res.message) {
              setPhotosNote(res.message);
            }
          }}
          accessibilityRole="button"
          accessibilityLabel="Copy filename and open Photos app"
        >
          <Ionicons name="open-outline" size={14} color={COLORS.textPrimary} />
          <Text style={styles.toolChipText}>Photos</Text>
        </Pressable>
      </View>

      {photosNote && <Text style={styles.photosNote}>{photosNote}</Text>}

      {/* Direct Decision Dock (Trash or Keep right from the Panorama Viewer) */}
      <View style={styles.decisionBar}>
        <Pressable
          style={[styles.decisionBtn, styles.trashBtn]}
          onPress={() => {
            onTrash(asset);
            onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel="Stage panorama for deletion"
        >
          <Ionicons name="trash-outline" size={18} color="#FCA5A5" />
          <Text style={[styles.decisionText, { color: '#FECACA' }]}>Trash</Text>
        </Pressable>

        <Pressable
          style={[styles.decisionBtn, styles.keepBtn]}
          onPress={() => {
            onKeep(asset);
            onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel="Keep panorama"
        >
          <Ionicons name="checkmark" size={19} color={COLORS.background} />
          <Text style={[styles.decisionText, { color: COLORS.background }]}>Keep</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: COLORS.background,
    zIndex: 120,
    paddingTop: 14,
    paddingBottom: 20,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBar: {
    width: '100%',
    maxWidth: 680,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.sm,
  },
  titleCol: {
    flex: 1,
    gap: 3,
  },
  panoBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  panoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.cloudSoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
  },
  panoBadgeText: {
    color: '#E0F2FE',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  metaText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  subMeta: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stage: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: '#05070B',
  },
  scrollView: {
    flex: 1,
    width: '100%',
  },
  scrollContentCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
  },
  fitContainer: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  fitImage: {
    width: '100%',
    height: '82%',
  },
  hintPill: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hintPillText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  minimapWrapper: {
    width: '100%',
    maxWidth: 360,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  minimapTrack: {
    width: '100%',
    height: 30,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    position: 'relative',
  },
  minimapImage: {
    width: '100%',
    height: '100%',
    opacity: 0.65,
  },
  minimapDim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(9, 12, 18, 0.35)',
  },
  minimapViewport: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderWidth: 2,
    borderColor: COLORS.white,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 4,
  },
  minimapHint: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  actionsToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: SPACING.lg,
    marginTop: 10,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  toolChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  toolChipText: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  photosNote: {
    marginTop: 4,
    color: COLORS.textMuted,
    fontSize: 11.5,
  },
  decisionBar: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: SPACING.lg,
    marginTop: 12,
  },
  decisionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
  },
  trashBtn: {
    backgroundColor: COLORS.trashSoft,
    borderColor: COLORS.trashBorder,
  },
  keepBtn: {
    backgroundColor: COLORS.keep,
    borderColor: COLORS.keep,
  },
  decisionText: {
    fontSize: 15,
    fontWeight: '800',
  },
});
