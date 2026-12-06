import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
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
}

const SWIPE_VELOCITY_THRESHOLD = 650;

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
    },
    ref
  ) {
    const { width: windowWidth } = useWindowDimensions();
    const cardTravelX = Math.max(windowWidth, 420) * 1.25;
    const swipeThreshold = Math.min(125, windowWidth * 0.28);

    const translateX = useSharedValue(0);
    const translateY = useSharedValue(0);
    const isAnimatingOut = useRef(false);

    const topCard = cards[0];
    const nextCard = cards[1];

    // Reset shared card coordinates cleanly whenever the top card changes
    useEffect(() => {
      translateX.value = 0;
      translateY.value = 0;
      isAnimatingOut.current = false;
    }, [topCard?.id, translateX, translateY]);

    const completeSwipe = useCallback(
      (direction: 'left' | 'right') => {
        isAnimatingOut.current = false;
        if (!topCard) {
          return;
        }
        if (direction === 'left') {
          onSwipeLeft(topCard);
        } else {
          onSwipeRight(topCard);
        }
      },
      [topCard, onSwipeLeft, onSwipeRight]
    );

    const triggerProgrammaticSwipe = useCallback(
      (direction: 'left' | 'right') => {
        if (!topCard || isAnimatingOut.current) {
          return;
        }
        isAnimatingOut.current = true;
        const targetX = direction === 'right' ? cardTravelX : -cardTravelX;
        translateX.value = withTiming(targetX, { duration: 240 }, (finished) => {
          if (finished) {
            scheduleOnRN(completeSwipe, direction);
          }
        });
      },
      [topCard, cardTravelX, translateX, completeSwipe]
    );

    useImperativeHandle(
      ref,
      () => ({
        swipeLeft: () => triggerProgrammaticSwipe('left'),
        swipeRight: () => triggerProgrammaticSwipe('right'),
      }),
      [triggerProgrammaticSwipe]
    );

    const panGesture = Gesture.Pan()
      .activeOffsetX([-12, 12])
      .onUpdate((event) => {
        translateX.value = event.translationX;
        translateY.value = event.translationY * 0.35;
      })
      .onEnd((event) => {
        const shouldSwipeRight =
          event.translationX > swipeThreshold ||
          event.velocityX > SWIPE_VELOCITY_THRESHOLD;
        const shouldSwipeLeft =
          event.translationX < -swipeThreshold ||
          event.velocityX < -SWIPE_VELOCITY_THRESHOLD;

        if (shouldSwipeRight) {
          translateX.value = withTiming(cardTravelX, { duration: 220 }, (finished) => {
            if (finished) {
              scheduleOnRN(completeSwipe, 'right');
            }
          });
        } else if (shouldSwipeLeft) {
          translateX.value = withTiming(-cardTravelX, { duration: 220 }, (finished) => {
            if (finished) {
              scheduleOnRN(completeSwipe, 'left');
            }
          });
        } else {
          translateX.value = withSpring(0, { damping: 18, stiffness: 220 });
          translateY.value = withSpring(0, { damping: 18, stiffness: 220 });
        }
      });

    const frontCardStyle = useAnimatedStyle(() => {
      const rotateDeg = interpolate(
        translateX.value,
        [-220, 0, 220],
        [-12, 0, 12],
        Extrapolation.CLAMP
      );
      return {
        transform: [
          { translateX: translateX.value },
          { translateY: translateY.value },
          { rotate: `${rotateDeg}deg` },
        ],
      };
    });

    const behindCardStyle = useAnimatedStyle(() => {
      const absX = Math.abs(translateX.value);
      const scale = interpolate(absX, [0, 160], [0.94, 1], Extrapolation.CLAMP);
      const offsetY = interpolate(absX, [0, 160], [14, 0], Extrapolation.CLAMP);
      const opacity = interpolate(absX, [0, 160], [0.72, 1], Extrapolation.CLAMP);
      return {
        transform: [{ scale }, { translateY: offsetY }],
        opacity,
      };
    });

    const keepStampStyle = useAnimatedStyle(() => {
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
    });

    const trashStampStyle = useAnimatedStyle(() => {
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
    });

    const keepTintStyle = useAnimatedStyle(() => ({
      opacity: interpolate(
        translateX.value,
        [15, swipeThreshold * 1.1],
        [0, 0.28],
        Extrapolation.CLAMP
      ),
    }));

    const trashTintStyle = useAnimatedStyle(() => ({
      opacity: interpolate(
        translateX.value,
        [-swipeThreshold * 1.1, -15],
        [0.32, 0],
        Extrapolation.CLAMP
      ),
    }));

    if (!topCard) {
      return null;
    }

    return (
      <View style={styles.deckContainer}>
        {/* Next card peeking underneath for physical deck depth */}
        {nextCard && (
          <Animated.View
            key={`behind-${nextCard.id}`}
            style={[styles.cardWrapper, behindCardStyle]}
            pointerEvents="none"
          >
            <MediaCardContent
              asset={nextCard}
              isActive={false}
              thumbnailUri={thumbnailUris[nextCard.id]}
              downloadState={downloadStates[nextCard.id]}
              autoPlayVideos={false}
              videosMutedByDefault={videosMutedByDefault}
              isPreviouslyReviewed={reviewedIds.has(nextCard.id)}
            />
          </Animated.View>
        )}

        {/* Active interactive front card */}
        <GestureDetector gesture={panGesture}>
          <Animated.View
            key={`front-${topCard.id}`}
            style={[styles.cardWrapper, styles.frontCardShadow, frontCardStyle]}
          >
            <MediaCardContent
              asset={topCard}
              isActive
              thumbnailUri={thumbnailUris[topCard.id]}
              downloadState={downloadStates[topCard.id]}
              autoPlayVideos={autoPlayVideos}
              videosMutedByDefault={videosMutedByDefault}
              isPreviouslyReviewed={reviewedIds.has(topCard.id)}
              onRetryDownload={() => onRetryDownload(topCard)}
              onOpenPanorama={() => onOpenPanorama(topCard)}
              onRequestFallbackVideoUri={
                onRequestFallbackVideoUri
                  ? (stage) => onRequestFallbackVideoUri(topCard, stage)
                  : undefined
              }
            />

            {/* Directional edge glow overlays */}
            <Animated.View
              style={[styles.tintOverlay, styles.keepTint, keepTintStyle]}
              pointerEvents="none"
            />
            <Animated.View
              style={[styles.tintOverlay, styles.trashTint, trashTintStyle]}
              pointerEvents="none"
            />

            {/* KEEP stamp (swipe right) */}
            <Animated.View
              style={[styles.stampBase, styles.keepStamp, keepStampStyle]}
              pointerEvents="none"
            >
              <Text style={[styles.stampText, { color: COLORS.keep }]}>KEEP</Text>
            </Animated.View>

            {/* TRASH stamp (swipe left) */}
            <Animated.View
              style={[styles.stampBase, styles.trashStamp, trashStampStyle]}
              pointerEvents="none"
            >
              <Text style={[styles.stampText, { color: COLORS.trash }]}>TRASH</Text>
            </Animated.View>
          </Animated.View>
        </GestureDetector>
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
