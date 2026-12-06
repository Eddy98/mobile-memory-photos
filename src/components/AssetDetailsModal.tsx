import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaAsset } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import {
  formatAssetDate,
  formatAssetDateTime,
  formatBytes,
  formatDuration,
  formatResolution,
} from '../utils/format';
import { isPanoramaAsset } from '../utils/mediaHelpers';
import { openInPhotosApp } from '../utils/photosApp';

interface AssetDetailsModalProps {
  asset: MediaAsset | null;
  visible: boolean;
  onClose: () => void;
}

export function AssetDetailsModal({ asset, visible, onClose }: AssetDetailsModalProps) {
  const [photosFeedback, setPhotosFeedback] = useState<string | null>(null);

  if (!asset || !visible) {
    return null;
  }

  const isPano = isPanoramaAsset(asset);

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

  const handleOpenInPhotos = async () => {
    setPhotosFeedback(null);
    const result = await openInPhotosApp();
    if (!result.opened && result.message) {
      setPhotosFeedback(result.message);
    }
  };

  const handleClose = () => {
    setPhotosFeedback(null);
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

        <Pressable
          style={styles.openPhotosAction}
          onPress={() => void handleOpenInPhotos()}
          accessibilityRole="button"
          accessibilityLabel="Open in Photos app"
        >
          <Ionicons name="images-outline" size={18} color={COLORS.white} />
          <Text style={styles.openPhotosText}>Open in Photos App</Text>
          <Ionicons name="open-outline" size={16} color="rgba(255,255,255,0.8)" />
        </Pressable>

        <Text style={styles.openPhotosHint}>
          Opens Apple Photos — jump to {formatAssetDate(asset.creationTime)} to view or edit
        </Text>

        {photosFeedback && (
          <View style={styles.feedbackPill}>
            <Ionicons name="information-circle-outline" size={14} color={COLORS.cloud} />
            <Text style={styles.feedbackText}>{photosFeedback}</Text>
          </View>
        )}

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
    marginBottom: 16,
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
  rowsContainer: {
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 10,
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
  openPhotosAction: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  openPhotosText: {
    color: COLORS.white,
    fontSize: 14.5,
    fontWeight: '700',
  },
  openPhotosHint: {
    marginTop: 6,
    color: COLORS.textMuted,
    fontSize: 11.5,
    textAlign: 'center',
  },
  feedbackPill: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.cloudSoft,
  },
  feedbackText: {
    color: '#E0F2FE',
    fontSize: 12,
    fontWeight: '500',
  },
  closeAction: {
    marginTop: 12,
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
