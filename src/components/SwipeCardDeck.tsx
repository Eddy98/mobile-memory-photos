import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { AssetDownloadState, MediaAsset } from '../types/media';
import { COLORS, RADIUS } from '../theme/colors';
import { MediaCardContent } from './MediaCardContent';
import {
  VideoFallbackStage,
  VideoPlaybackSnapshot,
  VideoResumeState,
} from './VideoCardPlayer';

export interface SwipeCardDeckRef {
  swipeLeft: () => void;
  swipeRight: () => void;
}

interface SwipeCardDeckProps {
  cards: MediaAsset[];
  isAssetReviewed: (assetId: string) => boolean;
  downloadStates: Record<string, AssetDownloadState>;
  thumbnailUris: Record<string, string>;
  autoPlayVideos: boolean;
  videosMutedByDefault: boolean;
  isVideoFullscreenOpen?: boolean;
  videoResumeState?: VideoResumeState | null;
  onSwipeLeft: (asset: MediaAsset) => void;
  onSwipeRight: (asset: MediaAsset) => void;
  onRetryDownload: (asset: MediaAsset) => void;
  onOpenPanorama: (asset: MediaAsset) => void;
  onVideoMuteChange?: (muted: boolean) => void;
  onOpenFullscreenVideo?: (asset: MediaAsset, snapshot: VideoPlaybackSnapshot) => void;
  onRequestFallbackVideoUri?: (
    asset: MediaAsset,
    stage: VideoFallbackStage
  ) => Promise<string | null>;
  onImageLoadError?: (asset: MediaAsset) => void;
}

interface ExitingCardSnapshot {
  key: string;
  assetId: string;
  direction: 'left' | 'right';
  startX: number;
  startY: number;
  imageUri?: string;
}

interface ExitingCardOverlayProps {
  item: ExitingCardSnapshot;
  cardTravelX: number;
  onAnimationDone: (key: string) => void;
}

/**
 * Feather-light non-interactive fly-out card (`pointerEvents="none"`).
 * Renders ONLY the cached image + KEEP/TRASH stamp (3 lightweight views, zero gradients
 * or icon trees) so committing a swipe costs <0.3ms and the next card is interactive immediately.
 */
const ExitingCardOverlay = React.memo(function ExitingCardOverlay({
  item,
  cardTravelX,
  onAnimationDone,
}: ExitingCardOverlayProps) {
  const translateX = useSharedValue(item.startX);
  const translateY = useSharedValue(item.startY);

  useEffect(() => {
    const targetX = item.direction === 'right' ? cardTravelX : -cardTravelX;
    translateX.set(
      withTiming(targetX, { duration: 165 }, (finished) => {
        if (finished) {
          scheduleOnRN(onAnimationDone, item.key);
        }
      })
    );
  }, [item.direction, item.key, cardTravelX, translateX, onAnimationDone]);

  const cardStyle = useAnimatedStyle(() => {
    const rotateDeg = interpolate(
      translateX.value,
      [-220, 0, 220],
      [-14, 0, 14],
      Extrapolation.CLAMP
    );
    const opacity = interpolate(
      Math.abs(translateX.value),
      [cardTravelX * 0.65, cardTravelX],
      [1, 0.2],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      transform: [
        { translateX: translateX.value },
        { translateY: translateY.value },
        { rotate: `${rotateDeg}deg` },
      ],
    };
  });

  const isKeep = item.direction === 'right';
  const isPhImage = Boolean(item.imageUri && item.imageUri.startsWith('ph://'));

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.cardWrapper, styles.exitingCardLayer, cardStyle]}
    >
      <View style={styles.exitingCardSurface}>
        {item.imageUri ? (
          <Image
            source={{ uri: item.imageUri }}
            cachePolicy={isPhImage ? 'memory' : 'memory-disk'}
            allowDownscaling={!isPhImage}
            contentFit="contain"
            transition={0}
            style={styles.exitingImage}
          />
        ) : null}
      </View>

      <View
        style={[styles.tintOverlay, isKeep ? styles.keepTint : styles.trashTint, { opacity: 0.24 }]}
        pointerEvents="none"
      />
      <View
        style={[
          styles.stampBase,
          isKeep ? styles.keepStamp : styles.trashStamp,
          { transform: [{ rotate: isKeep ? '-14deg' : '14deg' }] },
        ]}
        pointerEvents="none"
      >
        <Text style={[styles.stampText, { color: isKeep ? COLORS.keep : COLORS.trash }]}>
          {isKeep ? 'KEEP' : 'TRASH'}
        </Text>
      </View>
    </Animated.View>
  );
});

interface DeckCardItemProps {
  asset: MediaAsset;
  /** 0 = active interactive front card, 1 = peeking behind card, 2 = pre-decoded deep card */
  stackIndex: 0 | 1 | 2;
  swipeThreshold: number;
  topDragProgress: SharedValue<number>;
  isPreviouslyReviewed: boolean;
  isVideoFullscreenOpen?: boolean;
  videoResumeState?: VideoResumeState | null;
  thumbnailUri?: string;
  downloadState?: AssetDownloadState;
  autoPlayVideos: boolean;
  videosMutedByDefault: boolean;
  onReleaseSwipe: (
    asset: MediaAsset,
    direction: 'left' | 'right',
    releaseX: number,
    releaseY: number
  ) => void;
  onRetryDownload: (asset: MediaAsset) => void;
  onOpenPanorama: (asset: MediaAsset) => void;
  onVideoMuteChange?: (muted: boolean) => void;
  onOpenFullscreenVideo?: (asset: MediaAsset, snapshot: VideoPlaybackSnapshot) => void;
  onRequestFallbackVideoUri?: (
    asset: MediaAsset,
    stage: VideoFallbackStage
  ) => Promise<string | null>;
  onImageLoadError?: (asset: MediaAsset) => void;
}

const SWIPE_VELOCITY_THRESHOLD = 620;

const DeckCardItem = React.memo(function DeckCardItem({
  asset,
  stackIndex,
  swipeThreshold,
  topDragProgress,
  isPreviouslyReviewed,
  isVideoFullscreenOpen = false,
  videoResumeState,
  thumbnailUri,
  downloadState,
  autoPlayVideos,
  videosMutedByDefault,
  onReleaseSwipe,
  onRetryDownload,
  onOpenPanorama,
  onVideoMuteChange,
  onOpenFullscreenVideo,
  onRequestFallbackVideoUri,
  onImageLoadError,
}: DeckCardItemProps) {
  const isTop = stackIndex === 0;
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const promoScale = useSharedValue(stackIndex === 0 ? 1 : 0.94);
  const promoOffsetY = useSharedValue(stackIndex === 0 ? 0 : 14);
  const scrubLocked = useSharedValue(false);
  const gestureBlockedByScrub = useSharedValue(false);

  // Smoothly settle scale/offset when promoted from stackIndex 1 -> 0 while staying 100% interactive
  useLayoutEffect(() => {
    translateX.set(0);
    translateY.set(0);
    scrubLocked.set(false);
    gestureBlockedByScrub.set(false);
    if (stackIndex === 0) {
      promoScale.set(withSpring(1, { damping: 22, stiffness: 340 }));
      promoOffsetY.set(withSpring(0, { damping: 22, stiffness: 340 }));
    } else {
      promoScale.set(0.94);
      promoOffsetY.set(14);
    }
  }, [stackIndex, translateX, translateY, scrubLocked, gestureBlockedByScrub, promoScale, promoOffsetY]);

  const emitImmediateSwipe = useCallback(
    (direction: 'left' | 'right', releaseX: number, releaseY: number) => {
      onReleaseSwipe(asset, direction, releaseX, releaseY);
    },
    [asset, onReleaseSwipe]
  );

  const panGesture = Gesture.Pan()
    .enabled(isTop)
    .activeOffsetX([-8, 8])
    .onBegin(() => {
      gestureBlockedByScrub.set(scrubLocked.value);
    })
    .onUpdate((event) => {
      if (scrubLocked.value || gestureBlockedByScrub.value) {
        gestureBlockedByScrub.set(true);
        return;
      }
      translateX.set(event.translationX);
      translateY.set(event.translationY * 0.32);
      topDragProgress.set(Math.min(1, Math.abs(event.translationX) / 150));
    })
    .onEnd((event) => {
      if (scrubLocked.value || gestureBlockedByScrub.value) {
        gestureBlockedByScrub.set(false);
        topDragProgress.set(0);
        translateX.set(0);
        translateY.set(0);
        return;
      }
      const shouldSwipeRight =
        event.translationX > swipeThreshold ||
        event.velocityX > SWIPE_VELOCITY_THRESHOLD;
      const shouldSwipeLeft =
        event.translationX < -swipeThreshold ||
        event.velocityX < -SWIPE_VELOCITY_THRESHOLD;

      if (shouldSwipeRight) {
        scheduleOnRN(
          emitImmediateSwipe,
          'right',
          event.translationX,
          event.translationY * 0.32
        );
      } else if (shouldSwipeLeft) {
        scheduleOnRN(
          emitImmediateSwipe,
          'left',
          event.translationX,
          event.translationY * 0.32
        );
      } else {
        topDragProgress.set(withSpring(0, { damping: 18, stiffness: 260 }));
        translateX.set(withSpring(0, { damping: 18, stiffness: 260 }));
        translateY.set(withSpring(0, { damping: 18, stiffness: 260 }));
      }
    })
    .onFinalize(() => {
      gestureBlockedByScrub.set(false);
    });

  const animatedCardStyle = useAnimatedStyle(() => {
    if (stackIndex === 0) {
      const rotateDeg = interpolate(
        translateX.value,
        [-220, 0, 220],
        [-12, 0, 12],
        Extrapolation.CLAMP
      );
      return {
        opacity: 1,
        transform: [
          { translateX: translateX.value },
          { translateY: translateY.value + promoOffsetY.value },
          { rotate: `${rotateDeg}deg` },
          { scale: promoScale.value },
        ],
      };
    }

    if (stackIndex === 1) {
      const p = topDragProgress.value;
      const scale = interpolate(p, [0, 1], [0.94, 1], Extrapolation.CLAMP);
      const offsetY = interpolate(p, [0, 1], [14, 0], Extrapolation.CLAMP);
      const opacity = interpolate(p, [0, 1], [0.76, 1], Extrapolation.CLAMP);
      return {
        opacity,
        transform: [{ translateX: 0 }, { translateY: offsetY }, { rotate: '0deg' }, { scale }],
      };
    }

    // stackIndex === 2: pre-mounted & pre-decoded in memory, hidden behind card 1
    return {
      opacity: 0,
      transform: [{ translateX: 0 }, { translateY: 22 }, { rotate: '0deg' }, { scale: 0.9 }],
    };
  }, [stackIndex]);

  const keepStampStyle = useAnimatedStyle(() => {
    if (stackIndex !== 0) {
      return { opacity: 0 };
    }
    const opacity = interpolate(
      translateX.value,
      [20, swipeThreshold * 0.9],
      [0, 1],
      Extrapolation.CLAMP
    );
    const scale = interpolate(
      translateX.value,
      [20, swipeThreshold],
      [0.85, 1.04],
      Extrapolation.CLAMP
    );
    return { opacity, transform: [{ rotate: '-14deg' }, { scale }] };
  }, [stackIndex, swipeThreshold]);

  const trashStampStyle = useAnimatedStyle(() => {
    if (stackIndex !== 0) {
      return { opacity: 0 };
    }
    const opacity = interpolate(
      translateX.value,
      [-swipeThreshold * 0.9, -20],
      [1, 0],
      Extrapolation.CLAMP
    );
    const scale = interpolate(
      translateX.value,
      [-swipeThreshold, -20],
      [1.04, 0.85],
      Extrapolation.CLAMP
    );
    return { opacity, transform: [{ rotate: '14deg' }, { scale }] };
  }, [stackIndex, swipeThreshold]);

  const keepTintStyle = useAnimatedStyle(
    () => ({
      opacity:
        stackIndex === 0
          ? interpolate(translateX.value, [15, swipeThreshold * 1.1], [0, 0.28], Extrapolation.CLAMP)
          : 0,
    }),
    [stackIndex, swipeThreshold]
  );

  const trashTintStyle = useAnimatedStyle(
    () => ({
      opacity:
        stackIndex === 0
          ? interpolate(
              translateX.value,
              [-swipeThreshold * 1.1, -15],
              [0.32, 0],
              Extrapolation.CLAMP
            )
          : 0,
    }),
    [stackIndex, swipeThreshold]
  );

  const handleRetry = useCallback(() => onRetryDownload(asset), [onRetryDownload, asset]);
  const handlePano = useCallback(() => onOpenPanorama(asset), [onOpenPanorama, asset]);
  const handleOpenFullscreen = useCallback(
    (snapshot: VideoPlaybackSnapshot) => onOpenFullscreenVideo?.(asset, snapshot),
    [onOpenFullscreenVideo, asset]
  );
  const handleImageError = useCallback(
    () => onImageLoadError?.(asset),
    [onImageLoadError, asset]
  );
  const handleFallbackVideo = useCallback(
    (stage: VideoFallbackStage) =>
      onRequestFallbackVideoUri
        ? onRequestFallbackVideoUri(asset, stage)
        : Promise.resolve(null),
    [onRequestFallbackVideoUri, asset]
  );

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        pointerEvents={isTop ? 'auto' : 'none'}
        style={[
          styles.cardWrapper,
          isTop && styles.frontCardShadow,
          { zIndex: 10 - stackIndex },
          animatedCardStyle,
        ]}
      >
        <MediaCardContent
          asset={asset}
          isActive={isTop}
          isVideoFullscreenOpen={isVideoFullscreenOpen}
          videoResumeState={videoResumeState}
          gestureLock={scrubLocked}
          thumbnailUri={thumbnailUri}
          downloadState={downloadState}
          autoPlayVideos={autoPlayVideos}
          videosMutedByDefault={videosMutedByDefault}
          isPreviouslyReviewed={isPreviouslyReviewed}
          onRetryDownload={handleRetry}
          onOpenPanorama={handlePano}
          onVideoMuteChange={onVideoMuteChange}
          onOpenFullscreenVideo={onOpenFullscreenVideo ? handleOpenFullscreen : undefined}
          onRequestFallbackVideoUri={onRequestFallbackVideoUri ? handleFallbackVideo : undefined}
          onImageLoadError={onImageLoadError ? handleImageError : undefined}
        />

        {isTop && (
          <>
            <Animated.View
              style={[styles.tintOverlay, styles.keepTint, keepTintStyle]}
              pointerEvents="none"
            />
            <Animated.View
              style={[styles.tintOverlay, styles.trashTint, trashTintStyle]}
              pointerEvents="none"
            />
            <Animated.View
              style={[styles.stampBase, styles.keepStamp, keepStampStyle]}
              pointerEvents="none"
            >
              <Text style={[styles.stampText, { color: COLORS.keep }]}>KEEP</Text>
            </Animated.View>
            <Animated.View
              style={[styles.stampBase, styles.trashStamp, trashStampStyle]}
              pointerEvents="none"
            >
              <Text style={[styles.stampText, { color: COLORS.trash }]}>TRASH</Text>
            </Animated.View>
          </>
        )}
      </Animated.View>
    </GestureDetector>
  );
});

export const SwipeCardDeck = forwardRef<SwipeCardDeckRef, SwipeCardDeckProps>(
  function SwipeCardDeck(
    {
      cards,
      isAssetReviewed,
      downloadStates,
      thumbnailUris,
      autoPlayVideos,
      videosMutedByDefault,
      isVideoFullscreenOpen = false,
      videoResumeState,
      onSwipeLeft,
      onSwipeRight,
      onRetryDownload,
      onOpenPanorama,
      onVideoMuteChange,
      onOpenFullscreenVideo,
      onRequestFallbackVideoUri,
      onImageLoadError,
    },
    ref
  ) {
    const { width: windowWidth } = useWindowDimensions();
    const cardTravelX = Math.max(windowWidth, 420) * 1.25;
    const swipeThreshold = Math.min(115, windowWidth * 0.25);

    const topDragProgress = useSharedValue(0);
    const [exitingCards, setExitingCards] = useState<ExitingCardSnapshot[]>([]);
    const thumbnailUrisRef = useRef(thumbnailUris);
    const downloadStatesRef = useRef(downloadStates);

    useEffect(() => {
      thumbnailUrisRef.current = thumbnailUris;
    }, [thumbnailUris]);

    useEffect(() => {
      downloadStatesRef.current = downloadStates;
    }, [downloadStates]);

    const topCard = cards[0];

    // Synchronously reset drag progress before paint whenever the top card advances.
    useLayoutEffect(() => {
      topDragProgress.set(0);
    }, [topCard?.id, topDragProgress]);

    const handleExitingDone = useCallback((key: string) => {
      setExitingCards((prev) => prev.filter((entry) => entry.key !== key));
    }, []);

    // Immediately launch a feather-light non-interactive fly-out snapshot AND commit the swipe so
    // the next card is interactive on the very next frame (0ms dead window!).
    const launchImmediateSwipe = useCallback(
      (
        asset: MediaAsset,
        direction: 'left' | 'right',
        releaseX: number,
        releaseY: number
      ) => {
        const previewUri =
          asset.mediaType === 'video'
            ? thumbnailUrisRef.current[asset.id] || asset.thumbnailUri || asset.uri
            : downloadStatesRef.current[asset.id]?.resolvedUri ||
              asset.uri ||
              thumbnailUrisRef.current[asset.id] ||
              asset.thumbnailUri;

        const snapshot: ExitingCardSnapshot = {
          key: `${asset.id}-${Date.now()}`,
          assetId: asset.id,
          direction,
          startX: releaseX,
          startY: releaseY,
          imageUri: previewUri,
        };

        setExitingCards((prev) => [...prev.slice(-2), snapshot]);
        topDragProgress.set(0);

        if (direction === 'left') {
          onSwipeLeft(asset);
        } else {
          onSwipeRight(asset);
        }
      },
      [topDragProgress, onSwipeLeft, onSwipeRight]
    );

    useImperativeHandle(
      ref,
      () => ({
        swipeLeft: () => {
          if (topCard) {
            launchImmediateSwipe(topCard, 'left', -24, 0);
          }
        },
        swipeRight: () => {
          if (topCard) {
            launchImmediateSwipe(topCard, 'right', 24, 0);
          }
        },
      }),
      [topCard, launchImmediateSwipe]
    );

    // Filter out any exiting card that was just restored back onto the deck via Undo
    const activeExitingCards = topCard
      ? exitingCards.filter((entry) => entry.assetId !== topCard.id)
      : exitingCards;

    if (!topCard && activeExitingCards.length === 0) {
      return null;
    }

    const visibleSlice = cards.slice(0, 3);
    const renderOrder = visibleSlice
      .map((item, idx) => ({ item, stackIndex: idx as 0 | 1 | 2 }))
      .reverse();

    return (
      <View style={styles.deckContainer}>
        {renderOrder.map(({ item, stackIndex }) => (
          <DeckCardItem
            key={item.id}
            asset={item}
            stackIndex={stackIndex}
            swipeThreshold={swipeThreshold}
            topDragProgress={topDragProgress}
            isPreviouslyReviewed={isAssetReviewed(item.id)}
            isVideoFullscreenOpen={isVideoFullscreenOpen}
            videoResumeState={
              videoResumeState?.assetId === item.id ? videoResumeState : null
            }
            thumbnailUri={thumbnailUris[item.id]}
            downloadState={downloadStates[item.id]}
            autoPlayVideos={autoPlayVideos}
            videosMutedByDefault={videosMutedByDefault}
            onReleaseSwipe={launchImmediateSwipe}
            onRetryDownload={onRetryDownload}
            onOpenPanorama={onOpenPanorama}
            onVideoMuteChange={onVideoMuteChange}
            onOpenFullscreenVideo={onOpenFullscreenVideo}
            onRequestFallbackVideoUri={onRequestFallbackVideoUri}
            onImageLoadError={onImageLoadError}
          />
        ))}

        {/* Detached non-interactive fly-out cards — never block touches on the new top card */}
        {activeExitingCards.map((exiting) => (
          <ExitingCardOverlay
            key={exiting.key}
            item={exiting}
            cardTravelX={cardTravelX}
            onAnimationDone={handleExitingDone}
          />
        ))}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  deckContainer: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    position: 'relative',
  },
  cardWrapper: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADIUS.lg,
  },
  exitingCardLayer: {
    zIndex: 30,
  },
  exitingCardSurface: {
    flex: 1,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: '#0A0D14',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  exitingImage: {
    width: '100%',
    height: '100%',
  },
  frontCardShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 12,
  },
  tintOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADIUS.lg,
  },
  keepTint: {
    backgroundColor: COLORS.keep,
    borderWidth: 3,
    borderColor: COLORS.keep,
  },
  trashTint: {
    backgroundColor: COLORS.trash,
    borderWidth: 3,
    borderColor: COLORS.trash,
  },
  stampBase: {
    position: 'absolute',
    top: 46,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 3.5,
    backgroundColor: 'rgba(9, 12, 18, 0.55)',
  },
  keepStamp: {
    left: 24,
    borderColor: COLORS.keep,
  },
  trashStamp: {
    right: 24,
    borderColor: COLORS.trash,
  },
  stampText: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 2.5,
  },
});
