import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaAsset } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import {
  formatAssetDateTime,
  formatBytes,
  formatDuration,
  formatResolution,
} from '../utils/format';
import { isPanoramaAsset } from '../utils/mediaHelpers';
import {
  getPhotosSearchTerm,
  openInPhotosApp,
  shareLocalMediaFile,
} from '../utils/photosApp';

interface AssetDetailsModalProps {
  asset: MediaAsset | null;
  visible: boolean;
  onClose: () => void;
  onResolveLocalUri?: (asset: MediaAsset) => Promise<string | null>;
  onToggleFavorite?: (asset: MediaAsset) => Promise<boolean>;
}

export function AssetDetailsModal({
  asset,
  visible,
  onClose,
  onResolveLocalUri,
  onToggleFavorite,
}: AssetDetailsModalProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'preview' | 'favorite' | null>(null);

  if (!asset || !visible) {
    return null;
  }

  const isPano = isPanoramaAsset(asset);
  const searchTerm = getPhotosSearchTerm(asset.filename);

  const rows: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { label: 'Filename', value: asset.filename, icon: 'document-outline' },
    {
      label: 'File Size',
      value: `${asset.fileSizeKnown ? '' : '~'}${formatBytes(asset.fileSize)}${
        asset.fileSizeKnown ? ' (Exact)' : ' (Estimated)'
      }`,
      icon: 'hardware-chip-outline',
    },
    {
      label: 'Captured',
      value: formatAssetDateTime(asset.creationTime),
      icon: 'calendar-outline',
    },
    {
      label: 'Media Type',
      value:
        asset.mediaType === 'video'
          ? `Video (${formatDuration(asset.duration)})`
          : isPano
            ? 'Panoramic Photo'
            : 'Photo',
      icon:
        asset.mediaType === 'video'
          ? 'videocam-outline'
          : isPano
            ? 'scan-outline'
            : 'image-outline',
    },
    {
      label: 'Resolution',
      value: formatResolution(asset.width, asset.height),
      icon: 'expand-outline',
    },
    {
      label: 'Storage Location',
      value: asset.isInCloud ? 'iCloud Photos (Optimized)' : 'Stored on iPhone',
      icon: asset.isInCloud ? 'cloud-outline' : 'phone-portrait-outline',
    },
  ];

  if (asset.subtypes.length > 0) {
    rows.push({
      label: 'Tags',
      value: asset.subtypes.join(', '),
      icon: 'pricetag-outline',
    });
  }

  const handleShareMedia = async () => {
    setFeedback(null);
    setBusyAction('preview');
    try {
      const localUri = onResolveLocalUri ? await onResolveLocalUri(asset) : null;
      const result = await shareLocalMediaFile(
        localUri ?? '',
        asset.filename,
        asset.mediaType
      );
      if (!result.opened && result.message) {
        setFeedback(result.message);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleFavorite = async () => {
    if (!onToggleFavorite) return;
    setFeedback(null);
    setBusyAction('favorite');
    try {
      const ok = await onToggleFavorite(asset);
      if (ok) {
        setFeedback(
          asset.isFavorite
            ? 'Removed from Favorites in Apple Photos.'
            : 'Marked as Favorite in Apple Photos.'
        );
      } else {
        setFeedback('Could not update Favorite status in Photos.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyAndOpenPhotos = async () => {
    setFeedback(null);
    const result = await openInPhotosApp(asset.filename);
    if (!result.opened && result.message) {
      setFeedback(result.message);
    }
  };

  const handleClose = () => {
    setFeedback(null);
    onClose();
  };

  return (
    <View style={styles.backdrop}>
      <Pressable
        style={styles.dismissLayer}
        onPress={handleClose}
        accessibilityLabel="Close details"
      />
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title}>Media Details</Text>
          <Pressable onPress={handleClose} style={styles.closeBtn} hitSlop={8}>
            <Ionicons name="close" size={18} color={COLORS.textSecondary} />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} style={styles.scrollArea}>
          <View style={styles.rowsContainer}>
            {rows.map((row) => (
              <View key={row.label} style={styles.row}>
                <View style={styles.rowLeft}>
                  <Ionicons name={row.icon} size={16} color={COLORS.textMuted} />
                  <Text style={styles.rowLabel}>{row.label}</Text>
                </View>
                <Text style={styles.rowValue} numberOfLines={1}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>

          {/* Direct actions on THIS exact photo/video */}
          <View style={styles.quickActionsRow}>
            <Pressable
              style={styles.quickActionBtn}
              onPress={() => void handleShareMedia()}
              disabled={busyAction !== null}
              accessibilityRole="button"
              accessibilityLabel={`Share ${asset.filename}`}
            >
              {busyAction === 'preview' ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Ionicons name="share-outline" size={17} color={COLORS.cloud} />
              )}
              <Text style={styles.quickActionText}>Share</Text>
            </Pressable>

            {onToggleFavorite && (
              <Pressable
                style={[styles.quickActionBtn, asset.isFavorite && styles.favoriteBtnActive]}
                onPress={() => void handleToggleFavorite()}
                disabled={busyAction !== null}
                accessibilityRole="button"
                accessibilityLabel={
                  asset.isFavorite ? 'Remove from Favorites' : 'Add to Favorites in Photos'
                }
              >
                {busyAction === 'favorite' ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Ionicons
                    name={asset.isFavorite ? 'heart' : 'heart-outline'}
                    size={17}
                    color={asset.isFavorite ? '#FB7185' : COLORS.textPrimary}
                  />
                )}
                <Text style={styles.quickActionText}>
                  {asset.isFavorite ? 'Favorited' : 'Favorite'}
                </Text>
              </Pressable>
            )}
          </View>

          {/* Copy Filename + Open Apple Photos */}
          <Pressable
            style={styles.openPhotosAction}
            onPress={() => void handleCopyAndOpenPhotos()}
            accessibilityRole="button"
            accessibilityLabel={`Copy ${searchTerm} and open Photos app`}
          >
            <Ionicons name="copy-outline" size={16} color={COLORS.white} />
            <Text style={styles.openPhotosText} numberOfLines={1}>
              Copy “{searchTerm}” & Open Photos
            </Text>
            <Ionicons name="open-outline" size={15} color="rgba(255,255,255,0.8)" />
          </Pressable>

          <Text style={styles.openPhotosHint}>
            Apple iOS doesn’t let apps jump directly to one photo in Photos — tap Search → Paste
            in Photos to jump straight to “{searchTerm}”.
          </Text>

          {feedback && (
            <View style={styles.feedbackPill}>
              <Ionicons name="information-circle-outline" size={14} color={COLORS.cloud} />
              <Text style={styles.feedbackText}>{feedback}</Text>
            </View>
          )}
        </ScrollView>

        <Pressable style={styles.closeAction} onPress={handleClose}>
          <Text style={styles.closeActionText}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
    zIndex: 100,
  },
  dismissLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '86%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollArea: {
    flexGrow: 0,
  },
  rowsContainer: {
    gap: 11,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 9,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  rowValue: {
    flex: 1,
    textAlign: 'right',
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  quickActionsRow: {
    marginTop: 16,
    flexDirection: 'row',
    gap: 10,
  },
  quickActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  favoriteBtnActive: {
    backgroundColor: 'rgba(251, 113, 133, 0.14)',
    borderColor: 'rgba(251, 113, 133, 0.45)',
  },
  quickActionText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  openPhotosAction: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  openPhotosText: {
    color: COLORS.white,
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  openPhotosHint: {
    marginTop: 7,
    color: COLORS.textMuted,
    fontSize: 11.5,
    textAlign: 'center',
    lineHeight: 16,
  },
  feedbackPill: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.cloudSoft,
  },
  feedbackText: {
    flex: 1,
    color: '#E0F2FE',
    fontSize: 12,
    fontWeight: '500',
  },
  closeAction: {
    marginTop: 14,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  closeActionText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
});
