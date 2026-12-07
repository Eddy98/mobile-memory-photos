import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { useCleaner } from '../context/CleanerContext';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatBytes } from '../utils/format';
import { getSortOptionMeta, matchesMediaFilter } from '../utils/sorting';
import { triggerHaptic } from '../utils/haptics';
import { MediaAsset } from '../types/media';
import { SwipeCardDeck, SwipeCardDeckRef } from '../components/SwipeCardDeck';
import { SortFilterSheet } from '../components/SortFilterSheet';
import { AssetDetailsModal } from '../components/AssetDetailsModal';
import { OnboardingView } from '../components/OnboardingView';
import { PanoramaViewer } from '../components/PanoramaViewer';
import { VideoFullscreenViewer } from '../components/VideoFullscreenViewer';
import { VideoPlaybackSnapshot, VideoResumeState } from '../components/VideoCardPlayer';
import { FeatureTutorialModal } from '../components/FeatureTutorialModal';

export default function HomeSwipeScreen() {
  const {
    isDemoMode,
    permissionStatus,
    isHydrating,
    isIndexingLibrary,
    isRebuildingDeck,
    rebuildingLabel,
    indexingProgress,
    allAssets,
    visibleCards,
    remainingCount,
    pendingDeletes,
    pendingFreedBytes,
    lifetimeFreedBytes,
    reviewedCount,
    isAssetReviewed,
    undoCount,
    canUndo,
    duplicateGroups,
    preferences,
    downloadStates,
    thumbnailUris,
    requestPermission,
    openLimitedPicker,
    enterDemoMode,
    exitDemoMode,
    swipeLeft,
    swipeRight,
    undoLastSwipe,
    ensureAssetLoaded,
    requestFallbackVideoUri,
    getLocalFileUri,
    toggleAssetFavorite,
    handleImageLoadError,
    setSortMode,
    setMediaFilter,
    reshuffleDeck,
    updatePreferences,
    resetReviewedHistory,
  } = useCleaner();

  const deckRef = useRef<SwipeCardDeckRef>(null);
  const [sortSheetVisible, setSortSheetVisible] = useState(false);
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [panoramaAsset, setPanoramaAsset] = useState<MediaAsset | null>(null);
  const [fullscreenVideo, setFullscreenVideo] = useState<{
    asset: MediaAsset;
    initialTime: number;
    initialMuted: boolean;
  } | null>(null);
  const [videoResumeState, setVideoResumeState] = useState<VideoResumeState | null>(null);
  const fullscreenVideoIdRef = useRef<string | null>(null);
  // Session-wide mute memory: once the user unmutes (or mutes) any video, all subsequent videos
  // automatically inherit that state (while still respecting any explicit Settings toggle change).
  const [sessionMuteState, setSessionMuteState] = useState<{
    basePref: boolean;
    muted: boolean;
  }>(() => ({
    basePref: preferences.videosMutedByDefault,
    muted: preferences.videosMutedByDefault,
  }));

  const effectiveVideosMuted =
    sessionMuteState.basePref === preferences.videosMutedByDefault
      ? sessionMuteState.muted
      : preferences.videosMutedByDefault;

  const handleVideoMuteChange = useCallback(
    (nextMuted: boolean) => {
      setSessionMuteState({
        basePref: preferences.videosMutedByDefault,
        muted: nextMuted,
      });
    },
    [preferences.videosMutedByDefault]
  );

  const counterScale = useSharedValue(1);
  const counterAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: counterScale.value }],
  }));

  const pulseSavingsCounter = useCallback(() => {
    counterScale.set(
      withSequence(
        withSpring(1.12, { damping: 10, stiffness: 320 }),
        withSpring(1, { damping: 14, stiffness: 260 })
      )
    );
  }, [counterScale]);

  const handleSwipeLeft = useCallback(
    (asset: MediaAsset) => {
      triggerHaptic('trash', preferences.hapticsEnabled);
      swipeLeft(asset);
      pulseSavingsCounter();
    },
    [preferences.hapticsEnabled, swipeLeft, pulseSavingsCounter]
  );

  const handleSwipeRight = useCallback(
    (asset: MediaAsset) => {
      triggerHaptic('keep', preferences.hapticsEnabled);
      swipeRight(asset);
    },
    [preferences.hapticsEnabled, swipeRight]
  );

  const handleUndo = useCallback(() => {
    if (!canUndo) {
      return;
    }
    triggerHaptic('undo', preferences.hapticsEnabled);
    undoLastSwipe();
  }, [canUndo, preferences.hapticsEnabled, undoLastSwipe]);

  const handleRetryDownload = useCallback(
    (asset: MediaAsset) => {
      void ensureAssetLoaded(asset, true);
    },
    [ensureAssetLoaded]
  );

  const handleOpenPanorama = useCallback(
    (asset: MediaAsset) => {
      triggerHaptic('selection', preferences.hapticsEnabled);
      setPanoramaAsset(asset);
    },
    [preferences.hapticsEnabled]
  );

  const handleOpenFullscreenVideo = useCallback(
    (asset: MediaAsset, snapshot: VideoPlaybackSnapshot) => {
      triggerHaptic('selection', preferences.hapticsEnabled);
      fullscreenVideoIdRef.current = asset.id;
      setFullscreenVideo({
        asset,
        initialTime: snapshot.currentTime,
        initialMuted: snapshot.muted,
      });
    },
    [preferences.hapticsEnabled]
  );

  const handleCloseFullscreenVideo = useCallback(
    (resumeTime: number, muted: boolean) => {
      const closingId = fullscreenVideoIdRef.current;
      fullscreenVideoIdRef.current = null;
      setFullscreenVideo(null);
      handleVideoMuteChange(muted);
      if (closingId) {
        setVideoResumeState({
          assetId: closingId,
          time: resumeTime,
          muted,
          nonce: Date.now(),
        });
      }
    },
    [handleVideoMuteChange]
  );

  const showTutorial =
    !isHydrating &&
    !isIndexingLibrary &&
    permissionStatus !== 'undetermined' &&
    permissionStatus !== 'denied' &&
    !preferences.hasCompletedTutorial;

  const handleFinishTutorial = useCallback(() => {
    triggerHaptic('selection', preferences.hapticsEnabled);
    updatePreferences({ hasCompletedTutorial: true });
  }, [preferences.hapticsEnabled, updatePreferences]);

  // Keyboard shortcuts on Web for fast testing (Left = Trash, Right = Keep, Z/Backspace = Undo)
  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        showTutorial ||
        sortSheetVisible ||
        detailsVisible ||
        Boolean(panoramaAsset) ||
        Boolean(fullscreenVideo)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        deckRef.current?.swipeLeft();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        deckRef.current?.swipeRight();
      } else if (event.key === 'z' || event.key === 'Z' || event.key === 'Backspace') {
        event.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTutorial, sortSheetVisible, detailsVisible, panoramaAsset, fullscreenVideo, handleUndo]);

  const filterCounts = useMemo(() => {
    const counts = {
      all: allAssets.length,
      photos: 0,
      videos: 0,
      panoramas: 0,
      screenshots: 0,
      icloud: 0,
    };
    for (const item of allAssets) {
      if (matchesMediaFilter(item, 'photos')) counts.photos += 1;
      if (matchesMediaFilter(item, 'videos')) counts.videos += 1;
      if (matchesMediaFilter(item, 'panoramas')) counts.panoramas += 1;
      if (matchesMediaFilter(item, 'screenshots')) counts.screenshots += 1;
      if (matchesMediaFilter(item, 'icloud')) counts.icloud += 1;
    }
    return counts;
  }, [allAssets]);

  if (isHydrating) {
    return (
      <SafeAreaView style={styles.centeredScreen}>
        <ActivityIndicator size="large" color={COLORS.keep} />
        <Text style={styles.loadingTitle}>Preparing SwipeClean…</Text>
      </SafeAreaView>
    );
  }

  if (permissionStatus === 'undetermined' || permissionStatus === 'denied') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <OnboardingView
          permissionStatus={permissionStatus}
          onRequestPermission={() => void requestPermission()}
          onTryDemo={enterDemoMode}
        />
      </SafeAreaView>
    );
  }

  const currentCard = visibleCards[0] ?? null;
  const sortMeta = getSortOptionMeta(preferences.sortMode);
  const totalMemoryGained = lifetimeFreedBytes + pendingFreedBytes;
  const hasFilter = preferences.mediaFilter !== 'all';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Top Navigation & Memory Counter Header */}
      <View style={styles.header}>
        <Pressable
          style={styles.sortPill}
          onPress={() => {
            triggerHaptic('selection', preferences.hapticsEnabled);
            setSortSheetVisible(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Change sort order and media filter"
        >
          {isRebuildingDeck ? (
            <ActivityIndicator size="small" color={COLORS.keep} />
          ) : (
            <Ionicons
              name={sortMeta.icon as keyof typeof Ionicons.glyphMap}
              size={15}
              color={COLORS.keep}
            />
          )}
          <Text style={styles.sortPillText}>
            {isRebuildingDeck
              ? preferences.sortMode === 'shuffle'
                ? 'Shuffling…'
                : 'Sorting…'
              : sortMeta.shortLabel}
          </Text>
          {hasFilter && <View style={styles.filterActiveDot} />}
          <Ionicons name="chevron-down" size={14} color={COLORS.textSecondary} />
        </Pressable>

        <View style={styles.headerRightGroup}>
          <Animated.View style={counterAnimatedStyle}>
            <Pressable
              style={[
                styles.trashPill,
                pendingDeletes.length > 0 && styles.trashPillActive,
              ]}
              onPress={() => {
                triggerHaptic('selection', preferences.hapticsEnabled);
                router.push('/trash');
              }}
              accessibilityRole="button"
              accessibilityLabel={`Review trash bin, ${pendingDeletes.length} items, ${formatBytes(pendingFreedBytes)} staged`}
            >
              <Ionicons
                name="trash-outline"
                size={15}
                color={pendingDeletes.length > 0 ? '#FCA5A5' : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.trashPillText,
                  pendingDeletes.length > 0 && styles.trashPillTextActive,
                ]}
              >
                {pendingDeletes.length > 0 ? formatBytes(pendingFreedBytes) : '0 MB'}
              </Text>
              {pendingDeletes.length > 0 && (
                <View style={styles.trashCountBadge}>
                  <Text style={styles.trashCountBadgeText}>{pendingDeletes.length}</Text>
                </View>
              )}
            </Pressable>
          </Animated.View>

          <Pressable
            style={[
              styles.iconButton,
              duplicateGroups.length > 0 && styles.duplicatesIconBtnActive,
            ]}
            onPress={() => {
              triggerHaptic('selection', preferences.hapticsEnabled);
              router.push('/duplicates');
            }}
            accessibilityRole="button"
            accessibilityLabel={
              duplicateGroups.length > 0
                ? `Review ${duplicateGroups.length} duplicate photo sets`
                : 'Open duplicate photos finder'
            }
          >
            <Ionicons
              name="copy-outline"
              size={18}
              color={duplicateGroups.length > 0 ? '#C7D2FE' : COLORS.textPrimary}
            />
            {duplicateGroups.length > 0 && (
              <View style={styles.duplicatesBadge}>
                <Text style={styles.duplicatesBadgeText}>
                  {duplicateGroups.length > 99 ? '99+' : duplicateGroups.length}
                </Text>
              </View>
            )}
          </Pressable>

          <Pressable
            style={styles.iconButton}
            onPress={() => {
              triggerHaptic('selection', preferences.hapticsEnabled);
              router.push('/settings');
            }}
            accessibilityRole="button"
            accessibilityLabel="Open settings"
          >
            <Ionicons name="settings-outline" size={19} color={COLORS.textPrimary} />
          </Pressable>
        </View>
      </View>

      {/* Memory Gained & Progress Summary Strip */}
      <View style={styles.statsStrip}>
        <View style={styles.statBlock}>
          <Ionicons name="sparkles" size={13} color={COLORS.keep} />
          <Text style={styles.statText}>
            Gained:{' '}
            <Text style={styles.statHighlight}>{formatBytes(totalMemoryGained)}</Text>
            {pendingFreedBytes > 0 && lifetimeFreedBytes > 0
              ? ` (${formatBytes(pendingFreedBytes)} bin)`
              : ''}
          </Text>
        </View>
        <Text style={styles.statCounterRight}>
          {remainingCount} left • {reviewedCount}/{allAssets.length} seen
        </Text>
      </View>

      {/* Contextual Banners: iOS Limited Library OR Demo Mode */}
      {permissionStatus === 'limited' && !isDemoMode && (
        <View style={styles.bannerRow}>
          <Ionicons name="information-circle-outline" size={16} color={COLORS.undo} />
          <Text style={styles.bannerText} numberOfLines={1}>
            Limited photo access active
          </Text>
          <Pressable style={styles.bannerAction} onPress={() => void openLimitedPicker()}>
            <Text style={styles.bannerActionText}>Select More</Text>
          </Pressable>
        </View>
      )}

      {isDemoMode && (
        <View style={[styles.bannerRow, styles.demoBanner]}>
          <Ionicons name="flask-outline" size={15} color={COLORS.cloud} />
          <Text style={styles.bannerText} numberOfLines={1}>
            {Platform.OS === 'web'
              ? 'Demo Mode • Drag cards or press ← / → / Z'
              : 'Previewing Demo Camera Roll'}
          </Text>
          {Platform.OS !== 'web' && (
            <Pressable style={styles.bannerAction} onPress={() => void exitDemoMode()}>
              <Text style={styles.bannerActionText}>Use My Photos</Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Main Card Stage */}
      <View style={styles.stageContainer}>
        {isIndexingLibrary ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator size="large" color={COLORS.keep} />
            <Text style={styles.emptyTitle}>Indexing Your Library…</Text>
            <Text style={styles.emptySubtitle}>
              {indexingProgress.total > 0
                ? `Scanned ${indexingProgress.loaded.toLocaleString()} of ${indexingProgress.total.toLocaleString()} photos & videos`
                : 'Reading sizes and iCloud status without using extra space'}
            </Text>
          </View>
        ) : visibleCards.length > 0 ? (
          <SwipeCardDeck
            ref={deckRef}
            cards={visibleCards}
            isAssetReviewed={isAssetReviewed}
            downloadStates={downloadStates}
            thumbnailUris={thumbnailUris}
            autoPlayVideos={preferences.autoPlayVideos}
            videosMutedByDefault={effectiveVideosMuted}
            isVideoFullscreenOpen={Boolean(fullscreenVideo) || showTutorial}
            videoResumeState={videoResumeState}
            onSwipeLeft={handleSwipeLeft}
            onSwipeRight={handleSwipeRight}
            onRetryDownload={handleRetryDownload}
            onOpenPanorama={handleOpenPanorama}
            onVideoMuteChange={handleVideoMuteChange}
            onOpenFullscreenVideo={handleOpenFullscreenVideo}
            onRequestFallbackVideoUri={requestFallbackVideoUri}
            onImageLoadError={handleImageLoadError}
          />
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="checkmark-done-circle" size={44} color={COLORS.keep} />
            </View>
            <Text style={styles.emptyTitle}>
              {allAssets.length === 0
                ? 'No Photos Found'
                : hasFilter
                  ? 'No More Matches for Filter'
                  : 'All Caught Up!'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {pendingDeletes.length > 0
                ? `You have ${pendingDeletes.length} item${pendingDeletes.length === 1 ? '' : 's'} staged (${formatBytes(pendingFreedBytes)}) ready for final deletion.`
                : 'Every photo and video in this view has already been reviewed.'}
            </Text>

            <View style={styles.emptyActions}>
              {pendingDeletes.length > 0 && (
                <Pressable
                  style={styles.emptyPrimaryDangerBtn}
                  onPress={() => router.push('/trash')}
                >
                  <Ionicons name="trash" size={18} color={COLORS.white} />
                  <Text style={styles.emptyPrimaryBtnText}>
                    Review & Delete {pendingDeletes.length} Items ({formatBytes(pendingFreedBytes)})
                  </Text>
                </Pressable>
              )}

              {hasFilter && (
                <Pressable
                  style={styles.emptySecondaryBtn}
                  onPress={() => setMediaFilter('all')}
                >
                  <Text style={styles.emptySecondaryBtnText}>Show All Media Types</Text>
                </Pressable>
              )}

              <Pressable
                style={styles.emptySecondaryBtn}
                onPress={() => {
                  setSortMode('shuffle');
                  reshuffleDeck();
                }}
              >
                <Ionicons name="shuffle" size={16} color={COLORS.textPrimary} />
                <Text style={styles.emptySecondaryBtnText}>
                  Switch to Complete Shuffle
                </Text>
              </Pressable>

              {reviewedCount > 0 && (
                <Pressable
                  style={styles.emptyGhostBtn}
                  onPress={resetReviewedHistory}
                >
                  <Text style={styles.emptyGhostBtnText}>Reset Review History</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Bottom Ergonomic Action Bar */}
      <View style={styles.controlsBar}>
        {/* Go Back / Undo Button */}
        <Pressable
          style={[styles.smallControlBtn, !canUndo && styles.controlDisabled]}
          onPress={handleUndo}
          disabled={!canUndo}
          accessibilityRole="button"
          accessibilityLabel="Go back to previous photo"
        >
          <Ionicons
            name="arrow-undo"
            size={22}
            color={canUndo ? COLORS.undo : COLORS.textMuted}
          />
          {undoCount > 0 && (
            <View style={styles.undoBadge}>
              <Text style={styles.undoBadgeText}>
                {undoCount > 99 ? '99+' : undoCount}
              </Text>
            </View>
          )}
        </Pressable>

        {/* Swipe Left -> Stage for Delete */}
        <Pressable
          style={[
            styles.largeControlBtn,
            styles.trashControlBtn,
            !currentCard && styles.controlDisabled,
          ]}
          onPress={() => deckRef.current?.swipeLeft()}
          disabled={!currentCard}
          accessibilityRole="button"
          accessibilityLabel="Stage photo for deletion"
        >
          <Ionicons name="close" size={34} color={COLORS.trash} />
        </Pressable>

        {/* Swipe Right -> Keep */}
        <Pressable
          style={[
            styles.largeControlBtn,
            styles.keepControlBtn,
            !currentCard && styles.controlDisabled,
          ]}
          onPress={() => deckRef.current?.swipeRight()}
          disabled={!currentCard}
          accessibilityRole="button"
          accessibilityLabel="Keep photo"
        >
          <Ionicons name="checkmark" size={34} color={COLORS.keep} />
        </Pressable>

        {/* Media Details Info Button */}
        <Pressable
          style={[styles.smallControlBtn, !currentCard && styles.controlDisabled]}
          onPress={() => {
            triggerHaptic('selection', preferences.hapticsEnabled);
            setDetailsVisible(true);
          }}
          disabled={!currentCard}
          accessibilityRole="button"
          accessibilityLabel="View photo details"
        >
          <Ionicons
            name="information-circle-outline"
            size={23}
            color={currentCard ? COLORS.cloud : COLORS.textMuted}
          />
        </Pressable>
      </View>

      {/* End-of-Session Quick Finish Bar when items are in Trash Bin */}
      {pendingDeletes.length > 0 && remainingCount > 0 && (
        <Pressable
          style={styles.finishSessionStrip}
          onPress={() => {
            triggerHaptic('selection', preferences.hapticsEnabled);
            router.push('/trash');
          }}
        >
          <Text style={styles.finishSessionText}>
            Finish Session • Review {pendingDeletes.length}{' '}
            {pendingDeletes.length === 1 ? 'item' : 'items'} ({formatBytes(pendingFreedBytes)})
          </Text>
          <Ionicons name="chevron-forward" size={16} color="#FCA5A5" />
        </Pressable>
      )}

      {/* Sheets & Modals */}
      <SortFilterSheet
        visible={sortSheetVisible}
        sortMode={preferences.sortMode}
        mediaFilter={preferences.mediaFilter}
        filterCounts={filterCounts}
        isRebuildingDeck={isRebuildingDeck}
        rebuildingLabel={rebuildingLabel}
        onClose={() => setSortSheetVisible(false)}
        onSelectSort={(mode) => {
          triggerHaptic('selection', preferences.hapticsEnabled);
          setSortMode(mode);
        }}
        onSelectFilter={(filter) => {
          triggerHaptic('selection', preferences.hapticsEnabled);
          setMediaFilter(filter);
        }}
        onReshuffle={reshuffleDeck}
      />

      <AssetDetailsModal
        asset={currentCard}
        visible={detailsVisible}
        onClose={() => setDetailsVisible(false)}
        onResolveLocalUri={getLocalFileUri}
        onToggleFavorite={toggleAssetFavorite}
      />

      <PanoramaViewer
        asset={panoramaAsset}
        imageUri={
          panoramaAsset
            ? downloadStates[panoramaAsset.id]?.resolvedUri || panoramaAsset.uri
            : undefined
        }
        thumbnailUri={
          panoramaAsset
            ? thumbnailUris[panoramaAsset.id] || panoramaAsset.thumbnailUri
            : undefined
        }
        onClose={() => setPanoramaAsset(null)}
        onTrash={handleSwipeLeft}
        onKeep={handleSwipeRight}
      />

      <VideoFullscreenViewer
        asset={fullscreenVideo?.asset ?? null}
        videoUri={
          fullscreenVideo
            ? downloadStates[fullscreenVideo.asset.id]?.resolvedUri ||
              fullscreenVideo.asset.videoUri ||
              fullscreenVideo.asset.uri
            : undefined
        }
        initialTime={fullscreenVideo?.initialTime ?? 0}
        initialMuted={fullscreenVideo?.initialMuted ?? effectiveVideosMuted}
        onMuteChange={handleVideoMuteChange}
        onClose={handleCloseFullscreenVideo}
        onTrash={handleSwipeLeft}
        onKeep={handleSwipeRight}
        onRequestFallbackUri={requestFallbackVideoUri}
      />

      <FeatureTutorialModal visible={showTutorial} onFinish={handleFinishTutorial} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centeredScreen: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingTitle: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: RADIUS.pill,
  },
  sortPillText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  filterActiveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.accent,
  },
  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trashPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
  },
  trashPillActive: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderColor: COLORS.trashBorder,
  },
  trashPillText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  trashPillTextActive: {
    color: '#FECACA',
  },
  trashCountBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: COLORS.trash,
    justifyContent: 'center',
    alignItems: 'center',
  },
  trashCountBadgeText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  duplicatesIconBtnActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    borderColor: 'rgba(129, 140, 248, 0.5)',
  },
  duplicatesBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: COLORS.accent,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.background,
  },
  duplicatesBadgeText: {
    color: COLORS.white,
    fontSize: 9.5,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  statsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg + 2,
    paddingBottom: SPACING.sm,
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  statBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '500',
  },
  statHighlight: {
    color: COLORS.keep,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statCounterRight: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    width: 'auto',
    maxWidth: 508,
    alignSelf: 'center',
  },
  demoBanner: {
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  bannerText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  bannerAction: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
  },
  bannerActionText: {
    color: COLORS.textPrimary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  stageContainer: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
    justifyContent: 'center',
  },
  emptyCard: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
  },
  emptyIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: COLORS.keepSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySubtitle: {
    marginTop: 8,
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyActions: {
    marginTop: 22,
    width: '100%',
    gap: 10,
  },
  emptyPrimaryDangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.trash,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: RADIUS.md,
  },
  emptyPrimaryBtnText: {
    color: COLORS.white,
    fontSize: 14.5,
    fontWeight: '700',
  },
  emptySecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
  },
  emptySecondaryBtnText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyGhostBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  emptyGhostBtnText: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  controlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.lg,
  },
  smallControlBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  largeControlBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
  },
  trashControlBtn: {
    backgroundColor: COLORS.trashSoft,
    borderColor: COLORS.trashBorder,
  },
  keepControlBtn: {
    backgroundColor: COLORS.keepSoft,
    borderColor: COLORS.keepBorder,
  },
  controlDisabled: {
    opacity: 0.35,
  },
  undoBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 4,
    backgroundColor: COLORS.undo,
    justifyContent: 'center',
    alignItems: 'center',
  },
  undoBadgeText: {
    color: COLORS.black,
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  finishSessionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.32)',
    maxWidth: 480,
    alignSelf: 'center',
    width: '92%',
  },
  finishSessionText: {
    color: '#FECACA',
    fontSize: 13,
    fontWeight: '700',
  },
});
