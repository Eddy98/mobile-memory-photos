import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useCleaner } from '../context/CleanerContext';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatAssetDate, formatBytes, formatDuration } from '../utils/format';
import { triggerHaptic } from '../utils/haptics';
import { MediaAsset } from '../types/media';
import { DeletionSummaryModal } from '../components/DeletionSummaryModal';

export default function TrashReviewScreen() {
  const {
    isDemoMode,
    pendingDeletes,
    pendingFreedBytes,
    lifetimeFreedBytes,
    lastDeletionSummary,
    dismissDeletionSummary,
    preferences,
    thumbnailUris,
    ensureThumbnailLoaded,
    restoreFromTrash,
    clearTrashBin,
    confirmBatchDelete,
  } = useCleaner();

  const [isDeleting, setIsDeleting] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Ensure thumbnails are generated for every staged item in the grid
  useEffect(() => {
    for (const item of pendingDeletes) {
      void ensureThumbnailLoaded(item);
    }
  }, [pendingDeletes, ensureThumbnailLoaded]);

  // Clear any deletion summary if the user dismisses the iOS modal sheet via swipe-down
  useEffect(() => {
    return () => {
      dismissDeletionSummary();
    };
  }, [dismissDeletionSummary]);

  const handleClose = () => {
    if (lastDeletionSummary) {
      dismissDeletionSummary();
    }
    router.back();
  };

  const handleConfirmDelete = async () => {
    if (pendingDeletes.length === 0 || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setStatusMessage(null);
    setPreviewAsset(null);
    try {
      const outcome = await confirmBatchDelete();
      if (outcome.deleted) {
        triggerHaptic('success', preferences.hapticsEnabled);
        // Stay on this screen and display the inline DeletionSummaryModal —
        // avoids iOS UIKit touch freezes from mounting a <Modal> during router.back().
      } else if (outcome.cancelled) {
        setStatusMessage('Deletion cancelled — your items remain safely in this bin.');
      } else {
        setStatusMessage(outcome.error ?? 'Could not complete deletion.');
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreAll = () => {
    if (pendingDeletes.length === 0) return;

    const doClear = () => {
      triggerHaptic('undo', preferences.hapticsEnabled);
      clearTrashBin();
    };

    if (Platform.OS === 'web') {
      doClear();
      return;
    }

    Alert.alert(
      'Restore All Items?',
      `Put all ${pendingDeletes.length} items back into your deck and keep them?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore All', onPress: doClear },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Modal Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Review Trash Bin</Text>
          <Text style={styles.headerSubtitle}>
            {pendingDeletes.length} {pendingDeletes.length === 1 ? 'item' : 'items'} •{' '}
            <Text style={styles.headerHighlight}>{formatBytes(pendingFreedBytes)}</Text> to
            free
          </Text>
        </View>
        <Pressable
          style={styles.closeBtn}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Close trash review"
        >
          <Ionicons name="close" size={20} color={COLORS.textPrimary} />
        </Pressable>
      </View>

      {lastDeletionSummary ? (
        <DeletionSummaryModal
          summary={lastDeletionSummary}
          lifetimeFreedBytes={lifetimeFreedBytes}
          isDemoMode={isDemoMode}
          onDismiss={handleClose}
        />
      ) : (
        <>
          {/* Safety Notice */}
          <View style={styles.safetyCard}>
            <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.keep} />
            <Text style={styles.safetyText}>
              {isDemoMode
                ? 'Demo mode: Confirming will remove items from this demo session only.'
                : 'Nothing has been deleted yet. Confirming moves these items to Apple’s “Recently Deleted” album for 30 days.'}
            </Text>
          </View>

          {statusMessage && (
            <View style={styles.statusBanner}>
              <Ionicons name="alert-circle-outline" size={16} color={COLORS.undo} />
              <Text style={styles.statusText}>{statusMessage}</Text>
            </View>
          )}

          {/* Grid of Staged Items */}
          {pendingDeletes.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="trash-bin-outline" size={44} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>Trash Bin is Empty</Text>
              <Text style={styles.emptyDesc}>
                Swipe left on photos or videos you want to clear out. They will collect here until
                you’re ready to delete them in one batch.
              </Text>
              <Pressable style={styles.backToSwipeBtn} onPress={handleClose}>
                <Text style={styles.backToSwipeText}>Back to Swiping</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={pendingDeletes}
              keyExtractor={(item) => item.id}
              numColumns={3}
              contentContainerStyle={styles.gridContent}
              columnWrapperStyle={styles.gridRow}
              renderItem={({ item }) => {
                const thumb = thumbnailUris[item.id] || item.thumbnailUri || item.uri;
                return (
                  <View style={styles.gridTile}>
                    <Pressable
                      style={styles.tilePreviewPress}
                      onPress={() => setPreviewAsset(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Preview ${item.filename}, ${formatBytes(item.fileSize)}`}
                    >
                      {thumb ? (
                        <Image
                          source={{ uri: thumb }}
                          cachePolicy={thumb.startsWith('ph://') ? 'memory' : 'memory-disk'}
                          allowDownscaling={!thumb.startsWith('ph://')}
                          contentFit="cover"
                          style={styles.tileImage}
                        />
                      ) : (
                        <View style={styles.tilePlaceholder}>
                          <Ionicons
                            name={item.mediaType === 'video' ? 'videocam' : 'image-outline'}
                            size={24}
                            color={
                              item.mediaType === 'video' ? COLORS.video : COLORS.textMuted
                            }
                          />
                          {item.mediaType === 'video' && (
                            <Text style={styles.tileVideoName} numberOfLines={1}>
                              {item.filename}
                            </Text>
                          )}
                        </View>
                      )}

                      {/* Video duration badge */}
                      {item.mediaType === 'video' && (
                        <View style={styles.tileVideoBadge}>
                          <Ionicons name="play" size={9} color={COLORS.white} />
                          <Text style={styles.tileBadgeText}>{formatDuration(item.duration)}</Text>
                        </View>
                      )}

                      {/* Size footer pill */}
                      <View style={styles.tileSizeFooter}>
                        {item.isInCloud && (
                          <Ionicons name="cloud-outline" size={10} color={COLORS.cloud} />
                        )}
                        <Text style={styles.tileSizeText} numberOfLines={1}>
                          {formatBytes(item.fileSize)}
                        </Text>
                      </View>
                    </Pressable>

                    {/* Sibling Quick Restore Button (avoids nested interactive elements) */}
                    <Pressable
                      style={styles.restoreBadgeBtn}
                      hitSlop={6}
                      onPress={() => {
                        triggerHaptic('undo', preferences.hapticsEnabled);
                        restoreFromTrash(item.id);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Restore ${item.filename}`}
                    >
                      <Ionicons name="arrow-undo" size={13} color={COLORS.white} />
                    </Pressable>
                  </View>
                );
              }}
            />
          )}

          {/* Sticky Bottom Batch-Delete Action Bar */}
          {pendingDeletes.length > 0 && (
            <View style={styles.footer}>
              <Pressable
                style={styles.restoreAllBtn}
                onPress={handleRestoreAll}
                disabled={isDeleting}
              >
                <Text style={styles.restoreAllText}>Restore All</Text>
              </Pressable>

              <Pressable
                style={[styles.deleteAllBtn, isDeleting && styles.deleteAllBtnBusy]}
                onPress={() => void handleConfirmDelete()}
                disabled={isDeleting}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${pendingDeletes.length} items and free ${formatBytes(pendingFreedBytes)}`}
              >
                {isDeleting ? (
                  <ActivityIndicator color={COLORS.white} size="small" />
                ) : (
                  <>
                    <Ionicons name="trash" size={18} color={COLORS.white} />
                    <Text style={styles.deleteAllText}>
                      Delete {pendingDeletes.length} • Free {formatBytes(pendingFreedBytes)}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          )}
        </>
      )}

      {/* Tap-to-Inspect In-Tree Preview Overlay (avoids nested native iOS <Modal>) */}
      {previewAsset && (
        <View style={styles.previewBackdrop}>
          <Pressable
            style={styles.previewDismissLayer}
            onPress={() => setPreviewAsset(null)}
            accessibilityLabel="Dismiss preview"
          />
          <View style={styles.previewCard}>
            <View style={styles.previewMediaBox}>
              <Image
                source={{
                  uri:
                    previewAsset.uri ||
                    thumbnailUris[previewAsset.id] ||
                    previewAsset.thumbnailUri,
                }}
                contentFit="contain"
                style={styles.previewImage}
              />
            </View>

            <View style={styles.previewMeta}>
              <View style={{ flex: 1 }}>
                <Text style={styles.previewFilename} numberOfLines={1}>
                  {previewAsset.filename}
                </Text>
                <Text style={styles.previewSub}>
                  {formatAssetDate(previewAsset.creationTime)} •{' '}
                  {formatBytes(previewAsset.fileSize)}
                  {previewAsset.mediaType === 'video'
                    ? ` • Video (${formatDuration(previewAsset.duration)})`
                    : ''}
                </Text>
              </View>
            </View>

            <View style={styles.previewActions}>
              <Pressable
                style={styles.previewRestoreBtn}
                onPress={() => {
                  triggerHaptic('undo', preferences.hapticsEnabled);
                  restoreFromTrash(previewAsset.id);
                  setPreviewAsset(null);
                }}
              >
                <Ionicons name="arrow-undo" size={16} color={COLORS.background} />
                <Text style={styles.previewRestoreText}>Restore & Keep</Text>
              </Pressable>

              <Pressable
                style={styles.previewCloseBtn}
                onPress={() => setPreviewAsset(null)}
              >
                <Text style={styles.previewCloseText}>Keep in Trash</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: '800',
  },
  headerSubtitle: {
    marginTop: 2,
    color: COLORS.textSecondary,
    fontSize: 13.5,
  },
  headerHighlight: {
    color: '#FCA5A5',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  safetyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
  },
  safetyText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 17,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    padding: 10,
    borderRadius: RADIUS.sm,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  statusText: {
    flex: 1,
    color: '#FDE68A',
    fontSize: 12.5,
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 36,
    gap: 10,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: '700',
  },
  emptyDesc: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  backToSwipeBtn: {
    marginTop: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  backToSwipeText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  gridContent: {
    padding: SPACING.lg,
    gap: 8,
    paddingBottom: 24,
  },
  gridRow: {
    gap: 8,
  },
  gridTile: {
    flex: 1,
    maxWidth: '32%',
    aspectRatio: 0.85,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  tilePreviewPress: {
    width: '100%',
    height: '100%',
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  tilePlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 4,
  },
  tileVideoName: {
    color: COLORS.textSecondary,
    fontSize: 9.5,
    fontWeight: '600',
  },
  restoreBadgeBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(9, 12, 18, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tileVideoBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(126, 34, 206, 0.86)',
  },
  tileBadgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '700',
  },
  tileSizeFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
    backgroundColor: 'rgba(9, 12, 18, 0.78)',
  },
  tileSizeText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  restoreAllBtn: {
    paddingHorizontal: 14,
    paddingVertical: 15,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  restoreAllText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  deleteAllBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.trash,
  },
  deleteAllBtnBusy: {
    opacity: 0.7,
  },
  deleteAllText: {
    color: COLORS.white,
    fontSize: 14.5,
    fontWeight: '800',
  },
  previewBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
    zIndex: 50,
  },
  previewDismissLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  previewCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
  },
  previewMediaBox: {
    width: '100%',
    height: 360,
    backgroundColor: COLORS.black,
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewMeta: {
    padding: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewFilename: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  previewSub: {
    marginTop: 2,
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  previewActions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.lg,
  },
  previewRestoreBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.keep,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
  },
  previewRestoreText: {
    color: COLORS.background,
    fontSize: 14,
    fontWeight: '800',
  },
  previewCloseBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
  },
  previewCloseText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
});
