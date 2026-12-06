import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SessionDeletionSummary } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatBytes } from '../utils/format';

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
  return (
    <View style={styles.container}>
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
            : 'moved to your iPhone’s Recently Deleted album, where Apple keeps them recoverable for 30 days.'}
        </Text>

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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.keepBorder,
    padding: 26,
    alignItems: 'center',
  },
  iconCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: COLORS.keepSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  heading: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  bigNumber: {
    marginTop: 6,
    color: COLORS.keep,
    fontSize: 40,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  description: {
    marginTop: 12,
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  lifetimeBox: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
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
    marginTop: 22,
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
});
