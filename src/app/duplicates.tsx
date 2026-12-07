import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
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
import { formatAssetDate, formatBytes, formatResolution } from '../utils/format';
import { triggerHaptic } from '../utils/haptics';
import { DuplicateGroup, MediaAsset } from '../types/media';

interface PreviewState {
  group: DuplicateGroup;
  index: number;
}

export default function DuplicatesReviewScreen() {
  const {
    backend,
    duplicateGroups,
    duplicateReclaimableBytes,
    isScanningVisualDuplicates,
    visualScanProgress,
    hasCompletedVisualScan,
    pendingDeletes,
    pendingFreedBytes,
    preferences,
    thumbnailUris,
    stageMultipleForDelete,
    keepAllInDuplicateGroup,
    runDeepVisualDuplicateScan,
    cancelVisualDuplicateScan,
  } = useCleaner();

  // Map of groupId -> Set of assetIds the user wants to KEEP (defaults to { group.bestAssetId })
  const [keepOverrides, setKeepOverrides] = useState<Record<string, Set<string>>>({});
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const totalDuplicatePhotos = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + g.assets.length, 0),
    [duplicateGroups]
  );

  const totalRepeatsCount = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + Math.max(0, g.assets.length - 1), 0),
    [duplicateGroups]
  );

  const getKeepSetForGroup = useCallback(
    (group: DuplicateGroup): Set<string> => {
      const override = keepOverrides[group.id];
      if (override) {
        return override;
      }
      return new Set([group.bestAssetId]);
    },
    [keepOverrides]
  );

  const toggleAssetKeep = useCallback(
    (group: DuplicateGroup, assetId: string) => {
      triggerHaptic('selection', preferences.hapticsEnabled);
      setKeepOverrides((prev) => {
        const current = new Set(prev[group.id] ?? [group.bestAssetId]);
        if (current.has(assetId)) {
          current.delete(assetId);
        } else {
          current.add(assetId);
        }
        return { ...prev, [group.id]: current };
      });
    },
    [preferences.hapticsEnabled]
  );

  const handleTrashRepeats = useCallback(
    (group: DuplicateGroup) => {
      const keepSet = getKeepSetForGroup(group);
      const toTrash = group.assets.filter((item) => !keepSet.has(item.id));
      const toKeep = group.assets.filter((item) => keepSet.has(item.id));

      if (toTrash.length === 0) {
        // User selected all photos to keep -> dismiss group cleanly
        triggerHaptic('keep', preferences.hapticsEnabled);
        keepAllInDuplicateGroup(group.assets);
        setBannerMessage(`Kept all ${group.assets.length} photos in this set.`);
        return;
      }

      triggerHaptic('trash', preferences.hapticsEnabled);
      stageMultipleForDelete(toTrash);
      if (toKeep.length > 0) {
        keepAllInDuplicateGroup(toKeep);
      }
      const bytes = toTrash.reduce((acc, a) => acc + a.fileSize, 0);
      setBannerMessage(
        `Staged ${toTrash.length} ${toTrash.length === 1 ? 'repeat' : 'repeats'} (${formatBytes(bytes)}) for Trash.`
      );
    },
    [
      getKeepSetForGroup,
      preferences.hapticsEnabled,
      stageMultipleForDelete,
      keepAllInDuplicateGroup,
    ]
  );

  const handleTrashEntireSet = useCallback(
    (group: DuplicateGroup) => {
      triggerHaptic('trash', preferences.hapticsEnabled);
      stageMultipleForDelete(group.assets);
      setBannerMessage(
        `Staged all ${group.assets.length} photos (${formatBytes(group.totalBytes)}) for Trash.`
      );
    },
    [preferences.hapticsEnabled, stageMultipleForDelete]
  );

  const handleKeepAll = useCallback(
    (group: DuplicateGroup) => {
      triggerHaptic('keep', preferences.hapticsEnabled);
      keepAllInDuplicateGroup(group.assets);
      setBannerMessage(`Kept all ${group.assets.length} photos in this set.`);
    },
    [preferences.hapticsEnabled, keepAllInDuplicateGroup]
  );

  const handleQuickCleanAll = useCallback(() => {
    if (duplicateGroups.length === 0) return;

    const executeClean = () => {
      const allRepeats: MediaAsset[] = [];
      const allKept: MediaAsset[] = [];
      for (const group of duplicateGroups) {
        const keepSet = getKeepSetForGroup(group);
        for (const asset of group.assets) {
          if (keepSet.has(asset.id)) {
            allKept.push(asset);
          } else {
            allRepeats.push(asset);
          }
        }
      }
      if (allRepeats.length > 0) {
        triggerHaptic('trash', preferences.hapticsEnabled);
        stageMultipleForDelete(allRepeats);
      }
      if (allKept.length > 0) {
        keepAllInDuplicateGroup(allKept);
      }
      const bytes = allRepeats.reduce((sum, a) => sum + a.fileSize, 0);
      setBannerMessage(
        `Kept the best photo in each set and staged ${allRepeats.length} repeats (${formatBytes(bytes)}) for Trash.`
      );
    };

    if (Platform.OS === 'web') {
      executeClean();
      return;
    }

    Alert.alert(
      'Stage All Duplicate Repeats?',
      `Keep the best photo from all ${duplicateGroups.length} sets and move ${totalRepeatsCount} repeated photos (${formatBytes(duplicateReclaimableBytes)}) to your Trash Bin? Nothing is deleted until you confirm in Trash Bin.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stage Repeats', style: 'destructive', onPress: executeClean },
      ]
    );
  }, [
    duplicateGroups,
    totalRepeatsCount,
    duplicateReclaimableBytes,
    getKeepSetForGroup,
    preferences.hapticsEnabled,
    stageMultipleForDelete,
    keepAllInDuplicateGroup,
  ]);

  const handleDeepVisualScan = useCallback(async () => {
    setBannerMessage(null);
    const totalFound = await runDeepVisualDuplicateScan();
    triggerHaptic('success', preferences.hapticsEnabled);
    setBannerMessage(
      totalFound > 0
        ? `Visual scan complete — ${totalFound} duplicate ${totalFound === 1 ? 'set' : 'sets'} ready for review.`
        : 'Visual scan complete — no additional visual duplicates found.'
    );
  }, [runDeepVisualDuplicateScan, preferences.hapticsEnabled]);

  const renderGroupCard = ({ item: group }: { item: DuplicateGroup }) => {
    const keepSet = getKeepSetForGroup(group);
    const trashItems = group.assets.filter((a) => !keepSet.has(a.id));
    const keepCount = group.assets.length - trashItems.length;
    const trashBytes = trashItems.reduce((sum, a) => sum + a.fileSize, 0);

    const kindBadgeLabel =
      group.kind === 'exact'
        ? 'EXACT COPY'
        : group.kind === 'visual'
          ? 'VISUALLY IDENTICAL'
          : 'REPEATED SHOTS';

    const kindBadgeStyle =
      group.kind === 'exact'
        ? styles.badgeExact
        : group.kind === 'visual'
          ? styles.badgeVisual
          : styles.badgeSimilar;

    return (
      <View style={styles.groupCard}>
        {/* Group Header */}
        <View style={styles.groupHeader}>
          <View style={styles.groupTitleCol}>
            <View style={styles.groupBadgesRow}>
              <View style={[styles.kindBadge, kindBadgeStyle]}>
                <Text style={styles.kindBadgeText}>{kindBadgeLabel}</Text>
              </View>
              <Text style={styles.groupDate}>
                {formatAssetDate(group.assets[0].creationTime)}
              </Text>
            </View>
            <Text style={styles.groupReason}>{group.reason}</Text>
          </View>

          <View style={styles.savingsTag}>
            <Text style={styles.savingsTagLabel}>
              {trashItems.length > 0 ? `Save ${formatBytes(trashBytes)}` : 'All Kept'}
            </Text>
          </View>
        </View>

        {/* Horizontal Photo Comparison Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.photosStrip}
        >
          {group.assets.map((asset, index) => {
            const isKept = keepSet.has(asset.id);
            const isBest = asset.id === group.bestAssetId;
            const uri = thumbnailUris[asset.id] || asset.thumbnailUri || asset.uri;
            const isPh = Boolean(uri && uri.startsWith('ph://'));

            return (
              <View
                key={asset.id}
                style={[
                  styles.photoTile,
                  isKept ? styles.photoTileKeep : styles.photoTileTrash,
                ]}
              >
                <Pressable
                  style={styles.photoTilePress}
                  onPress={() => toggleAssetKeep(group, asset.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isKept }}
                  accessibilityLabel={`${asset.filename}, ${isKept ? 'Keeping' : 'Marked for trash'}, tap to toggle`}
                >
                  {uri ? (
                    <Image
                      source={{ uri }}
                      cachePolicy={isPh ? 'memory' : 'memory-disk'}
                      allowDownscaling={!isPh}
                      contentFit="cover"
                      style={styles.photoImage}
                    />
                  ) : (
                    <View style={styles.photoPlaceholder}>
                      <Ionicons name="image-outline" size={24} color={COLORS.textMuted} />
                    </View>
                  )}

                  {/* Top-left Best Pick badge */}
                  {isBest && (
                    <View style={styles.bestBadge}>
                      <Ionicons name="star" size={9} color={COLORS.background} />
                      <Text style={styles.bestBadgeText}>BEST</Text>
                    </View>
                  )}

                  {/* Top-right Keep / Trash status pill */}
                  <View
                    style={[
                      styles.statusDot,
                      isKept ? styles.statusDotKeep : styles.statusDotTrash,
                    ]}
                  >
                    <Ionicons
                      name={isKept ? 'checkmark' : 'trash'}
                      size={12}
                      color={COLORS.white}
                    />
                  </View>

                  {/* Bottom metadata strip */}
                  <View style={styles.tileFooter}>
                    <Text style={styles.tileSize} numberOfLines={1}>
                      {asset.fileSizeKnown ? '' : '~'}
                      {formatBytes(asset.fileSize)}
                    </Text>
                    <Text style={styles.tileDims} numberOfLines={1}>
                      {asset.width}×{asset.height}
                    </Text>
                  </View>
                </Pressable>

                {/* Sibling Zoom / Compare Preview Button (no nested buttons!) */}
                <Pressable
                  style={styles.inspectIconBtn}
                  hitSlop={6}
                  onPress={() => setPreviewState({ group, index })}
                  accessibilityRole="button"
                  accessibilityLabel={`Inspect ${asset.filename} full size`}
                >
                  <Ionicons name="expand-outline" size={13} color={COLORS.white} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>

        <Text style={styles.tapHint}>
          Tap photos to toggle Keep vs. Trash • Tap expand icon to compare full-size
        </Text>

        {/* Per-Group Action Buttons: Keep Best & Trash Repeats | Trash Entire Set | Keep All */}
        <View style={styles.groupActions}>
          <Pressable
            style={[
              styles.actionPrimaryBtn,
              trashItems.length === 0 && styles.actionPrimaryKeepAll,
            ]}
            onPress={() => handleTrashRepeats(group)}
            accessibilityRole="button"
            accessibilityLabel={
              trashItems.length > 0
                ? `Keep ${keepCount} and trash ${trashItems.length} repeats`
                : `Keep all ${group.assets.length} photos`
            }
          >
            <Ionicons
              name={trashItems.length > 0 ? 'sparkles-outline' : 'checkmark-circle-outline'}
              size={15}
              color={COLORS.background}
            />
            <Text style={styles.actionPrimaryText} numberOfLines={1}>
              {trashItems.length === 0
                ? 'Keep All Selected'
                : keepCount > 0
                  ? `Keep ${keepCount} • Trash ${trashItems.length}`
                  : `Trash All ${trashItems.length}`}
            </Text>
          </Pressable>

          <Pressable
            style={styles.actionTrashAllBtn}
            onPress={() => handleTrashEntireSet(group)}
            accessibilityRole="button"
            accessibilityLabel={`Trash all ${group.assets.length} photos in this duplicate set`}
          >
            <Ionicons name="trash-outline" size={15} color="#FCA5A5" />
            <Text style={styles.actionTrashAllText} numberOfLines={1}>
              Trash All {group.assets.length}
            </Text>
          </Pressable>

          <Pressable
            style={styles.actionKeepAllBtn}
            onPress={() => handleKeepAll(group)}
            accessibilityRole="button"
            accessibilityLabel={`Keep all ${group.assets.length} photos and dismiss duplicate group`}
          >
            <Text style={styles.actionKeepAllText}>Keep All</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const previewAsset = previewState
    ? previewState.group.assets[previewState.index] ?? null
    : null;
  const previewUri = previewAsset
    ? previewAsset.uri || thumbnailUris[previewAsset.id] || previewAsset.thumbnailUri
    : undefined;
  const previewIsKept =
    previewState && previewAsset
      ? getKeepSetForGroup(previewState.group).has(previewAsset.id)
      : false;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Modal Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Duplicate Photos</Text>
          <Text style={styles.headerSubtitle}>
            {duplicateGroups.length}{' '}
            {duplicateGroups.length === 1 ? 'set' : 'sets'} ({totalDuplicatePhotos} photos) •{' '}
            <Text style={styles.headerHighlight}>
              {formatBytes(duplicateReclaimableBytes)}
            </Text>{' '}
            reclaimable
          </Text>
        </View>
        <Pressable
          style={styles.closeBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Close duplicate photos"
        >
          <Ionicons name="close" size={20} color={COLORS.textPrimary} />
        </Pressable>
      </View>

      {/* Visual Pixel Duplicate Scan Card — available on ALL backends (Apple Vision AI on
          App Store build, ThumbHash LPQ-DCT pixel comparison in Expo Go & Demo Mode) */}
      <View style={styles.visualScanRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.visualScanTitle}>
            {isScanningVisualDuplicates
              ? `Scanning Pixels: ${visualScanProgress?.scanned.toLocaleString() ?? 0} / ${visualScanProgress?.total.toLocaleString() ?? 0}`
              : hasCompletedVisualScan
                ? 'Visual Pixel Scan Complete'
                : 'Scan Photos Visually'}
          </Text>
          <Text style={styles.visualScanDesc}>
            {backend === 'native-ios'
              ? hasCompletedVisualScan
                ? 'Verified with Apple Vision on-device — only real visual duplicates are shown.'
                : 'Compares actual image pixels with Apple Vision AI to find true duplicates & retakes.'
              : hasCompletedVisualScan
                ? 'Pixel comparison complete — only visually verified duplicates are grouped.'
                : 'Compares actual photo pixels on-device to find real repeated shots without false matches.'}
          </Text>
        </View>
        {isScanningVisualDuplicates ? (
          <Pressable
            style={[styles.visualScanBtn, styles.visualScanBtnCancel]}
            onPress={cancelVisualDuplicateScan}
            accessibilityRole="button"
            accessibilityLabel="Stop visual duplicate scan"
          >
            <ActivityIndicator size="small" color={COLORS.white} />
            <Text style={styles.visualScanBtnText}>Stop</Text>
          </Pressable>
        ) : (
          <Pressable
            style={[
              styles.visualScanBtn,
              hasCompletedVisualScan && styles.visualScanBtnDone,
            ]}
            onPress={() => void handleDeepVisualScan()}
            accessibilityRole="button"
            accessibilityLabel="Run visual duplicate scan"
          >
            <Ionicons
              name={hasCompletedVisualScan ? 'checkmark-circle' : 'scan-outline'}
              size={15}
              color={COLORS.white}
            />
            <Text style={styles.visualScanBtnText}>
              {hasCompletedVisualScan ? 'Rescan' : 'Visual Scan'}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Bulk Quick-Clean Action Bar */}
      {duplicateGroups.length > 0 && (
        <View style={styles.bulkBar}>
          <Pressable
            style={styles.quickCleanBtn}
            onPress={handleQuickCleanAll}
            accessibilityRole="button"
            accessibilityLabel={`Keep best and stage all ${totalRepeatsCount} repeated photos for deletion`}
          >
            <Ionicons name="flash" size={16} color={COLORS.background} />
            <Text style={styles.quickCleanText}>
              Keep Best & Trash All {totalRepeatsCount} Repeats (
              {formatBytes(duplicateReclaimableBytes)})
            </Text>
          </Pressable>
        </View>
      )}

      {bannerMessage && (
        <View style={styles.bannerPill}>
          <Ionicons name="checkmark-circle" size={15} color={COLORS.keep} />
          <Text style={styles.bannerText}>{bannerMessage}</Text>
        </View>
      )}

      {/* Duplicate Sets List or Empty State */}
      {duplicateGroups.length === 0 ? (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="copy-outline" size={38} color={COLORS.keep} />
          </View>
          <Text style={styles.emptyTitle}>No Duplicates Remaining!</Text>
          <Text style={styles.emptyDesc}>
            {pendingDeletes.length > 0
              ? `All duplicate sets have been reviewed. You have ${pendingDeletes.length} items (${formatBytes(pendingFreedBytes)}) staged in your Trash Bin ready to delete.`
              : hasCompletedVisualScan
                ? 'Your library looks super clean — no visually verified duplicates or exact copies were found.'
                : 'No exact filename/size duplicates found yet. Tap "Visual Scan" above to compare actual photo pixels and find identical or near-identical shots.'}
          </Text>

          {pendingDeletes.length > 0 && (
            <Pressable
              style={styles.emptyTrashBtn}
              onPress={() => router.replace('/trash')}
            >
              <Ionicons name="trash" size={17} color={COLORS.white} />
              <Text style={styles.emptyTrashBtnText}>
                Review Trash Bin ({pendingDeletes.length} • {formatBytes(pendingFreedBytes)})
              </Text>
            </Pressable>
          )}

          <Pressable style={styles.emptyBackBtn} onPress={() => router.back()}>
            <Text style={styles.emptyBackBtnText}>Back to Swiping</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={duplicateGroups}
          keyExtractor={(item) => item.id}
          renderItem={renderGroupCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      )}

      {/* Sticky Footer to jump directly to Trash Review when items are staged */}
      {pendingDeletes.length > 0 && duplicateGroups.length > 0 && (
        <View style={styles.footer}>
          <Pressable
            style={styles.goToTrashBtn}
            onPress={() => router.replace('/trash')}
            accessibilityRole="button"
            accessibilityLabel={`Review trash bin with ${pendingDeletes.length} staged items`}
          >
            <Ionicons name="trash" size={17} color={COLORS.white} />
            <Text style={styles.goToTrashText}>
              Review Trash Bin • {pendingDeletes.length}{' '}
              {pendingDeletes.length === 1 ? 'item' : 'items'} (
              {formatBytes(pendingFreedBytes)})
            </Text>
            <Ionicons name="chevron-forward" size={17} color={COLORS.white} />
          </Pressable>
        </View>
      )}

      {/* In-Tree Full-Size Side-by-Side Comparison Overlay (never uses RN <Modal>) */}
      {previewState && previewAsset && (
        <View style={styles.previewBackdrop}>
          <Pressable
            style={styles.previewDismissLayer}
            onPress={() => setPreviewState(null)}
            accessibilityLabel="Close full-size duplicate preview"
          />
          <View style={styles.previewCard}>
            <View style={styles.previewHeader}>
              <Text style={styles.previewCounter}>
                Photo {previewState.index + 1} of {previewState.group.assets.length}
                {previewAsset.id === previewState.group.bestAssetId ? ' • ★ Best Pick' : ''}
              </Text>
              <Pressable
                style={styles.previewCloseIcon}
                onPress={() => setPreviewState(null)}
                hitSlop={8}
              >
                <Ionicons name="close" size={18} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.previewMediaBox}>
              {previewUri ? (
                <Image
                  source={{ uri: previewUri }}
                  cachePolicy={previewUri.startsWith('ph://') ? 'memory' : 'memory-disk'}
                  allowDownscaling={!previewUri.startsWith('ph://')}
                  contentFit="contain"
                  style={styles.previewImage}
                />
              ) : null}

              {previewState.group.assets.length > 1 && (
                <>
                  <Pressable
                    style={[styles.previewNavBtn, styles.previewNavLeft]}
                    onPress={() =>
                      setPreviewState((prev) =>
                        prev
                          ? {
                              ...prev,
                              index:
                                (prev.index - 1 + prev.group.assets.length) %
                                prev.group.assets.length,
                            }
                          : null
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Previous photo in duplicate set"
                  >
                    <Ionicons name="chevron-back" size={20} color={COLORS.white} />
                  </Pressable>
                  <Pressable
                    style={[styles.previewNavBtn, styles.previewNavRight]}
                    onPress={() =>
                      setPreviewState((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index + 1) % prev.group.assets.length,
                            }
                          : null
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Next photo in duplicate set"
                  >
                    <Ionicons name="chevron-forward" size={20} color={COLORS.white} />
                  </Pressable>
                </>
              )}
            </View>

            <View style={styles.previewMeta}>
              <Text style={styles.previewFilename} numberOfLines={1}>
                {previewAsset.filename}
              </Text>
              <Text style={styles.previewSub}>
                {formatBytes(previewAsset.fileSize)} •{' '}
                {formatResolution(previewAsset.width, previewAsset.height)} •{' '}
                {formatAssetDate(previewAsset.creationTime)}
              </Text>
            </View>

            <View style={styles.previewActions}>
              <Pressable
                style={[
                  styles.previewToggleBtn,
                  previewIsKept ? styles.previewToggleKeep : styles.previewToggleTrash,
                ]}
                onPress={() => toggleAssetKeep(previewState.group, previewAsset.id)}
              >
                <Ionicons
                  name={previewIsKept ? 'checkmark-circle' : 'trash'}
                  size={17}
                  color={COLORS.white}
                />
                <Text style={styles.previewToggleText}>
                  {previewIsKept ? 'Marked to Keep' : 'Marked for Trash'}
                </Text>
              </Pressable>

              <Pressable
                style={styles.previewDoneBtn}
                onPress={() => setPreviewState(null)}
              >
                <Text style={styles.previewDoneText}>Done</Text>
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
    gap: 12,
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
    fontSize: 13,
  },
  headerHighlight: {
    color: COLORS.keep,
    fontWeight: '800',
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
  visualScanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
  },
  visualScanTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  visualScanDesc: {
    marginTop: 2,
    color: COLORS.textSecondary,
    fontSize: 11.5,
    lineHeight: 15,
  },
  visualScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADIUS.pill,
  },
  visualScanBtnDone: {
    backgroundColor: 'rgba(16, 185, 129, 0.25)',
  },
  visualScanBtnCancel: {
    backgroundColor: 'rgba(239, 68, 68, 0.78)',
  },
  visualScanBtnText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
  bulkBar: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
  quickCleanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.keep,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
  },
  quickCleanText: {
    color: COLORS.background,
    fontSize: 13.5,
    fontWeight: '800',
  },
  bannerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.keepSoft,
    borderWidth: 1,
    borderColor: COLORS.keepBorder,
  },
  bannerText: {
    flex: 1,
    color: '#A7F3D0',
    fontSize: 12.5,
    fontWeight: '600',
  },
  listContent: {
    padding: SPACING.lg,
    gap: 14,
    paddingBottom: 28,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
  },
  groupCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  groupTitleCol: {
    flex: 1,
    gap: 4,
  },
  groupBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  kindBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  badgeExact: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: 'rgba(245, 158, 11, 0.45)',
  },
  badgeVisual: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.45)',
  },
  badgeSimilar: {
    backgroundColor: 'rgba(139, 92, 246, 0.18)',
    borderColor: 'rgba(139, 92, 246, 0.45)',
  },
  kindBadgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  groupDate: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  groupReason: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  savingsTag: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  savingsTagLabel: {
    color: '#A7F3D0',
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  photosStrip: {
    gap: 10,
    paddingVertical: 2,
  },
  photoTile: {
    width: 128,
    height: 168,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 2,
    position: 'relative',
  },
  photoTileKeep: {
    borderColor: COLORS.keep,
  },
  photoTileTrash: {
    borderColor: COLORS.trash,
    opacity: 0.88,
  },
  photoTilePress: {
    width: '100%',
    height: '100%',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  photoPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bestBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.keep,
  },
  bestBadgeText: {
    color: COLORS.background,
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  statusDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusDotKeep: {
    backgroundColor: COLORS.keep,
  },
  statusDotTrash: {
    backgroundColor: COLORS.trash,
  },
  tileFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 7,
    paddingVertical: 5,
    backgroundColor: 'rgba(9, 12, 18, 0.82)',
  },
  tileSize: {
    color: COLORS.white,
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tileDims: {
    color: COLORS.textSecondary,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
  },
  inspectIconBtn: {
    position: 'absolute',
    right: 6,
    bottom: 42,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(9, 12, 18, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tapHint: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  groupActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  actionPrimaryBtn: {
    flex: 1.35,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.keep,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
  },
  actionPrimaryKeepAll: {
    backgroundColor: COLORS.cloud,
  },
  actionPrimaryText: {
    color: COLORS.background,
    fontSize: 12.5,
    fontWeight: '800',
  },
  actionTrashAllBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderWidth: 1,
    borderColor: COLORS.trashBorder,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: RADIUS.sm,
  },
  actionTrashAllText: {
    color: '#FECACA',
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionKeepAllBtn: {
    paddingVertical: 11,
    paddingHorizontal: 11,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  actionKeepAllText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 10,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.keepSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 21,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyDesc: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 340,
  },
  emptyTrashBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.trash,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
  },
  emptyTrashBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
  },
  emptyBackBtn: {
    marginTop: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  emptyBackBtnText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  goToTrashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.trash,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: RADIUS.md,
  },
  goToTrashText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
  },
  previewBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
    zIndex: 60,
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
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  previewCounter: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  previewCloseIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewMediaBox: {
    width: '100%',
    height: 360,
    backgroundColor: COLORS.black,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewNavBtn: {
    position: 'absolute',
    top: '44%',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(9, 12, 18, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewNavLeft: {
    left: 10,
  },
  previewNavRight: {
    right: 10,
  },
  previewMeta: {
    padding: SPACING.lg,
    gap: 2,
  },
  previewFilename: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  previewSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  previewActions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.lg,
  },
  previewToggleBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  previewToggleKeep: {
    backgroundColor: COLORS.keep,
  },
  previewToggleTrash: {
    backgroundColor: COLORS.trash,
  },
  previewToggleText: {
    color: COLORS.white,
    fontSize: 13.5,
    fontWeight: '800',
  },
  previewDoneBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  previewDoneText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
});
