import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { VideoFallbackStage } from './VideoCardPlayer';

export interface SwipeCardDeckRef {
  swipeLeft: () => void;
  swipeRight: () => void;
}

interface SwipeCardDeckProps {
  cards: MediaAsset[];
  reviewedIds: ReadonlySet<string>;
  downloadStates: Record<string, AssetDownloadState>;
  thumbnailUris: Record<string, string>;
  autoPlayVideos: boolean;
  videosMutedByDefault: boolean;
  onSwipeLeft: (asset: MediaAsset) => void;
  onSwipeRight: (asset: MediaAsset) => void;
  onRetryDownload: (asset: MediaAsset) => void;
  onOpenPanorama: (asset: MediaAsset) => void;
  onRequestFallbackVideoUri?: (
    asset: MediaAsset,
    stage: VideoFallbackStage
  ) => Promise<string | null>;
  onImageLoadError?: (asset: MediaAsset) => void;
}

interface DeckCardHandle {
  swipe: (direction: 'left' | 'right') => void;
}

interface DeckCardItemProps {
  asset: MediaAsset;
  /** 0 = active interactive front card, 1 = peeking behind card, 2 = pre-decoded deep card */
  stackIndex: 0 | 1 | 2;
  cardTravelX: number;
  swipeThreshold: number;
  topDragProgress: SharedValue<number>;
  isPreviouslyReviewed: boolean;
  thumbnailUri?: string;
  downloadState?: AssetDownloadState;
  autoPlayVideos: boolean;
  videosMutedByDefault: boolean;
  onCommitSwipe: (asset: MediaAsset, direction: 'left' | 'right') => void;
  onRetryDownload: (asset: MediaAsset) => void;
  onOpenPanorama: (asset: MediaAsset) => void;
  onRequestFallbackVideoUri?: (
    asset: MediaAsset,
    stage: VideoFallbackStage
  ) => Promise<string | null>;
  onImageLoadError?: (asset: MediaAsset) => void;
}

const SWIPE_VELOCITY_THRESHOLD = 650;

/**
 * Individual card in the deck keyed strictly by `asset.id`.
 * Because each card keeps its own `translateX`/`translateY` and is NEVER unmounted when
 * promoted from `stackIndex === 1` to `stackIndex === 0`, promoting the next card has
 * zero black flash, zero image remount, and zero card-after-next glitch.
 */
const DeckCardItem = forwardRef<DeckCardHandle, DeckCardItemProps>(function DeckCardItem(
  {
    asset,
    stackIndex,
    cardTravelX,
    swipeThreshold,
    topDragProgress,
    isPreviouslyReviewed,
    thumbnailUri,
    downloadState,
    autoPlayVideos,
    videosMutedByDefault,
    onCommitSwipe,
    onRetryDownload,
    onOpenPanorama,
    onRequestFallbackVideoUri,
    onImageLoadError,
  },
  ref
) {
  const isTop = stackIndex === 0;
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const isAnimatingOut = useRef(false);

  // Reset card translation defensively if a card is returned to the top via Undo
  useLayoutEffect(() => {
    translateX.set(0);
    translateY.set(0);
    isAnimatingOut.current = false;
  }, [stackIndex, translateX, translateY]);

  const finishSwipeOnJS = useCallback(
    (direction: 'left' | 'right') => {
      isAnimatingOut.current = false;
      onCommitSwipe(asset, direction);
    },
    [asset, onCommitSwipe]
  );

  const triggerProgrammaticSwipe = useCallback(
    (direction: 'left' | 'right') => {
      if (!isTop || isAnimatingOut.current) {
        return;
      }
      isAnimatingOut.current = true;
      const targetX = direction === 'right' ? cardTravelX : -cardTravelX;
      topDragProgress.set(withTiming(1, { duration: 200 }));
      translateX.set(
        withTiming(targetX, { duration: 210 }, (finished) => {
          if (finished) {
            scheduleOnRN(finishSwipeOnJS, direction);
          }
        })
      );
    },
    [isTop, cardTravelX, topDragProgress, translateX, finishSwipeOnJS]
  );

  useImperativeHandle(
    ref,
    () => ({
      swipe: triggerProgrammaticSwipe,
    }),
    [triggerProgrammaticSwipe]
  );

  const panGesture = Gesture.Pan()
    .enabled(isTop)
    .activeOffsetX([-12, 12])
    .onUpdate((event) => {
      translateX.value = event.translationX;
      translateY.value = event.translationY * 0.32;
      topDragProgress.value = Math.min(1, Math.abs(event.translationX) / 160);
    })
    .onEnd((event) => {
      const shouldSwipeRight =
        event.translationX > swipeThreshold ||
        event.velocityX > SWIPE_VELOCITY_THRESHOLD;
      const shouldSwipeLeft =
        event.translationX < -swipeThreshold ||
        event.velocityX < -SWIPE_VELOCITY_THRESHOLD;

      if (shouldSwipeRight) {
        topDragProgress.value = withTiming(1, { duration: 190 });
        translateX.value = withTiming(cardTravelX, { duration: 200 }, (finished) => {
          if (finished) {
            scheduleOnRN(finishSwipeOnJS, 'right');
          }
        });
      } else if (shouldSwipeLeft) {
        topDragProgress.value = withTiming(1, { duration: 190 });
        translateX.value = withTiming(-cardTravelX, { duration: 200 }, (finished) => {
          if (finished) {
            scheduleOnRN(finishSwipeOnJS, 'left');
          }
        });
      } else {
        topDragProgress.value = withSpring(0, { damping: 18, stiffness: 240 });
        translateX.value = withSpring(0, { damping: 18, stiffness: 240 });
        translateY.value = withSpring(0, { damping: 18, stiffness: 240 });
      }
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
          { translateY: translateY.value },
          { rotate: `${rotateDeg}deg` },
          { scale: 1 },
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
      [24, swipeThreshold * 0.95],
      [0, 1],
      Extrapolation.CLAMP
    );
    const scale = interpolate(
      translateX.value,
      [24, swipeThreshold],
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
      [-swipeThreshold * 0.95, -24],
      [1, 0],
      Extrapolation.CLAMP
    );
    const scale = interpolate(
      translateX.value,
      [-swipeThreshold, -24],
      [1.04, 0.85],
      Extrapolation.CLAMP
    );
    return { opacity, transform: [{ rotate: '14deg' }, { scale }] };
  }, [stackIndex, swipeThreshold]);

  const keepTintStyle = useAnimatedStyle(() => ({
    opacity:
      stackIndex === 0
        ? interpolate(translateX.value, [15, swipeThreshold * 1.1], [0, 0.28], Extrapolation.CLAMP)
        : 0,
  }), [stackIndex, swipeThreshold]);

  const trashTintStyle = useAnimatedStyle(() => ({
    opacity:
      stackIndex === 0
        ? interpolate(
            translateX.value,
            [-swipeThreshold * 1.1, -15],
            [0.32, 0],
            Extrapolation.CLAMP
          )
        : 0,
  }), [stackIndex, swipeThreshold]);

  const handleRetry = useCallback(() => onRetryDownload(asset), [onRetryDownload, asset]);
  const handlePano = useCallback(() => onOpenPanorama(asset), [onOpenPanorama, asset]);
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
          thumbnailUri={thumbnailUri}
          downloadState={downloadState}
          autoPlayVideos={autoPlayVideos}
          videosMutedByDefault={videosMutedByDefault}
          isPreviouslyReviewed={isPreviouslyReviewed}
          onRetryDownload={handleRetry}
          onOpenPanorama={handlePano}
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
      reviewedIds,
      downloadStates,
      thumbnailUris,
      autoPlayVideos,
      videosMutedByDefault,
      onSwipeLeft,
      onSwipeRight,
      onRetryDownload,
      onOpenPanorama,
      onRequestFallbackVideoUri,
      onImageLoadError,
    },
    ref
  ) {
    const { width: windowWidth } = useWindowDimensions();
    const cardTravelX = Math.max(windowWidth, 420) * 1.25;
    const swipeThreshold = Math.min(125, windowWidth * 0.28);

    const topDragProgress = useSharedValue(0);
    const topCardRef = useRef<DeckCardHandle>(null);

    const topCard = cards[0];

    // Synchronously reset `topDragProgress` BEFORE paint whenever the top card changes,
    // so the newly promoted card stays pinned at scale 1 and the next behind card sits at 0.94.
    useLayoutEffect(() => {
      topDragProgress.set(0);
    }, [topCard?.id, topDragProgress]);

    useImperativeHandle(
      ref,
      () => ({
        swipeLeft: () => topCardRef.current?.swipe('left'),
        swipeRight: () => topCardRef.current?.swipe('right'),
      }),
      []
    );

    const handleCommitSwipe = useCallback(
      (asset: MediaAsset, direction: 'left' | 'right') => {
        if (direction === 'left') {
          onSwipeLeft(asset);
        } else {
          onSwipeRight(asset);
        }
      },
      [onSwipeLeft, onSwipeRight]
    );

    if (!topCard) {
      return null;
    }

    // Render top 3 cards bottom-to-top, all stably keyed by `asset.id`
    const visibleSlice = cards.slice(0, 3);
    const renderOrder = visibleSlice
      .map((item, idx) => ({ item, stackIndex: idx as 0 | 1 | 2 }))
      .reverse();

    return (
      <View style={styles.deckContainer}>
        {renderOrder.map(({ item, stackIndex }) => (
          <DeckCardItem
            key={item.id}
            ref={stackIndex === 0 ? topCardRef : undefined}
            asset={item}
            stackIndex={stackIndex}
            cardTravelX={cardTravelX}
            swipeThreshold={swipeThreshold}
            topDragProgress={topDragProgress}
            isPreviouslyReviewed={reviewedIds.has(item.id)}
            thumbnailUri={thumbnailUris[item.id]}
            downloadState={downloadStates[item.id]}
            autoPlayVideos={autoPlayVideos}
            videosMutedByDefault={videosMutedByDefault}
            onCommitSwipe={handleCommitSwipe}
            onRetryDownload={onRetryDownload}
            onOpenPanorama={onOpenPanorama}
            onRequestFallbackVideoUri={onRequestFallbackVideoUri}
            onImageLoadError={onImageLoadError}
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
