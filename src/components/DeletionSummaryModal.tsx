import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SessionDeletionSummary } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatBytes } from '../utils/format';

interface DeletionSummaryModalProps {
  summary: SessionDeletionSummary | null;
  lifetimeFreedBytes: number;
  isDemoMode: boolean;
  onDismiss: () => void;
}

export function DeletionSummaryModal({
  summary,
  lifetimeFreedBytes,
  isDemoMode,
  onDismiss,
}: DeletionSummaryModalProps) {
  if (!summary) {
    return null;
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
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

          <Pressable style={styles.ctaButton} onPress={onDismiss}>
            <Text style={styles.ctaText}>Continue Cleaning</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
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
