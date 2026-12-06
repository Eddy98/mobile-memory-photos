import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SessionDeletionSummary } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatBytes } from '../utils/format';
import { openInPhotosApp } from '../utils/photosApp';

interface DeletionSummaryModalProps {
  summary: SessionDeletionSummary;
  lifetimeFreedBytes: number;
  isDemoMode: boolean;
  onDismiss: () => void;
}

/**
 * Inline celebratory summary displayed inside the Trash Review screen after batch deletion
 * succeeds — avoids stacking a native RN <Modal> on top of a dismissing iOS navigation modal.
 */
export function DeletionSummaryModal({
  summary,
  lifetimeFreedBytes,
  isDemoMode,
  onDismiss,
}: DeletionSummaryModalProps) {
  const [photosFeedback, setPhotosFeedback] = useState<string | null>(null);

  const handleOpenPhotos = async () => {
    setPhotosFeedback(null);
    const res = await openInPhotosApp();
    if (!res.opened && res.message) {
      setPhotosFeedback(res.message);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.card}>
        <View style={styles.iconCircle}>
          <Ionicons name="checkmark-done" size={38} color={COLORS.keep} />
        </View>

        <Text style={styles.heading}>Storage Freed!</Text>
        <Text style={styles.bigNumber}>{formatBytes(summary.freedBytes)}</Text>

        <Text style={styles.description}>
          {summary.deletedCount} {summary.deletedCount === 1 ? 'item' : 'items'}{' '}
          {isDemoMode
            ? 'removed from the demo library.'
            : 'moved to your iPhone’s Recently Deleted folder.'}
        </Text>

        {/* Explicit reminder to empty Recently Deleted in Apple Photos */}
        <View style={styles.reminderBox}>
          <View style={styles.reminderHeader}>
            <Ionicons name="alert-circle" size={18} color={COLORS.undo} />
            <Text style={styles.reminderTitle}>
              Empty “Recently Deleted” to Free Space Now
            </Text>
          </View>
          <Text style={styles.reminderBody}>
            iOS keeps deleted photos and videos for 30 days before releasing their storage.
            To reclaim {formatBytes(summary.freedBytes)} right away, open the{' '}
            <Text style={styles.reminderStrong}>Photos</Text> app →{' '}
            <Text style={styles.reminderStrong}>Utilities</Text> →{' '}
            <Text style={styles.reminderStrong}>Recently Deleted</Text> and permanently delete
            them.
          </Text>
        </View>

        <View style={styles.lifetimeBox}>
          <Ionicons name="trophy-outline" size={18} color={COLORS.undo} />
          <Text style={styles.lifetimeText}>
            All-time space reclaimed:{' '}
            <Text style={styles.lifetimeValue}>{formatBytes(lifetimeFreedBytes)}</Text>
          </Text>
        </View>

        <Pressable
          style={styles.ctaButton}
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Continue Cleaning"
        >
          <Text style={styles.ctaText}>Continue Cleaning</Text>
        </Pressable>

        <Pressable
          style={styles.openPhotosButton}
          onPress={() => void handleOpenPhotos()}
          accessibilityRole="button"
          accessibilityLabel="Open Photos app to empty Recently Deleted"
        >
          <Ionicons name="images-outline" size={17} color={COLORS.textPrimary} />
          <Text style={styles.openPhotosText}>Open Photos App</Text>
          <Ionicons name="open-outline" size={15} color={COLORS.textSecondary} />
        </Pressable>

        {photosFeedback && <Text style={styles.feedbackText}>{photosFeedback}</Text>}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.keepBorder,
    padding: 24,
    alignItems: 'center',
  },
  iconCircle: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: COLORS.keepSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  heading: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  bigNumber: {
    marginTop: 4,
    color: COLORS.keep,
    fontSize: 38,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  description: {
    marginTop: 8,
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  reminderBox: {
    marginTop: 16,
    width: '100%',
    padding: 14,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.40)',
    gap: 6,
  },
  reminderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reminderTitle: {
    flex: 1,
    color: '#FDE68A',
    fontSize: 13,
    fontWeight: '800',
  },
  reminderBody: {
    color: '#FEF3C7',
    fontSize: 12.5,
    lineHeight: 18,
  },
  reminderStrong: {
    fontWeight: '800',
    color: COLORS.white,
  },
  lifetimeBox: {
    marginTop: 14,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  lifetimeText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  lifetimeValue: {
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  ctaButton: {
    marginTop: 18,
    width: '100%',
    backgroundColor: COLORS.keep,
    paddingVertical: 15,
    borderRadius: RADIUS.md,
    alignItems: 'center',
  },
  ctaText: {
    color: COLORS.background,
    fontSize: 16,
    fontWeight: '800',
  },
  openPhotosButton: {
    marginTop: 10,
    width: '100%',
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
  openPhotosText: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  feedbackText: {
    marginTop: 8,
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
  },
});
