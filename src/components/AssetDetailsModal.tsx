import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaAsset } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import {
  formatAssetDateTime,
  formatBytes,
  formatDuration,
  formatResolution,
} from '../utils/format';

interface AssetDetailsModalProps {
  asset: MediaAsset | null;
  visible: boolean;
  onClose: () => void;
}

export function AssetDetailsModal({ asset, visible, onClose }: AssetDetailsModalProps) {
  if (!asset || !visible) {
    return null;
  }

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
          : 'Photo',
      icon: asset.mediaType === 'video' ? 'videocam-outline' : 'image-outline',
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

  return (
    <View style={styles.backdrop}>
      <Pressable style={styles.dismissLayer} onPress={onClose} accessibilityLabel="Close details" />
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title}>Media Details</Text>
          <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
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

        <Pressable style={styles.closeAction} onPress={onClose}>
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
  closeAction: {
    marginTop: 18,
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
