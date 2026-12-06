import React, { useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useCleaner } from '../context/CleanerContext';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { formatBytes } from '../utils/format';
import { triggerHaptic } from '../utils/haptics';

export default function SettingsScreen() {
  const {
    backend,
    isDemoMode,
    permissionStatus,
    allAssets,
    reviewedCount,
    duplicateGroups,
    duplicateReclaimableBytes,
    pendingDeletes,
    pendingFreedBytes,
    lifetimeFreedBytes,
    lifetimeDeletedCount,
    preferences,
    updatePreferences,
    resetReviewedHistory,
    reloadLibrary,
    openLimitedPicker,
    clearAppCache,
    enterDemoMode,
    exitDemoMode,
  } = useCleaner();

  const [cacheMessage, setCacheMessage] = useState<string | null>(null);

  const handleResetReviewed = () => {
    const doReset = () => {
      triggerHaptic('undo', preferences.hapticsEnabled);
      resetReviewedHistory();
      setCacheMessage('Review history cleared — previously kept photos can be reviewed again.');
    };

    if (Platform.OS === 'web') {
      doReset();
      return;
    }

    Alert.alert(
      'Reset Review History?',
      `This will clear the "already seen" status on ${reviewedCount} kept items so they appear again in sorted modes.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset History', style: 'destructive', onPress: doReset },
      ]
    );
  };

  const handleClearCache = async () => {
    await clearAppCache();
    triggerHaptic('success', preferences.hapticsEnabled);
    setCacheMessage('Temporary thumbnail & video preview cache cleared.');
  };

  const backendLabel =
    backend === 'native-ios'
      ? 'Native iOS PhotoKit (Full iCloud + Exact Sizes)'
      : backend === 'expo-media-library'
        ? 'Expo Media Library (Standard Mode)'
        : 'Interactive Demo Camera Roll';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Settings & Stats</Text>
        <Pressable
          style={styles.closeBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Close settings"
        >
          <Ionicons name="close" size={20} color={COLORS.textPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Storage Reclaimed Hero Card */}
        <View style={styles.statsCard}>
          <Text style={styles.statsEyebrow}>STORAGE IMPACT</Text>
          <Text style={styles.statsBigValue}>
            {formatBytes(lifetimeFreedBytes + pendingFreedBytes)}
          </Text>
          <Text style={styles.statsCaption}>
            {formatBytes(lifetimeFreedBytes)} permanently freed •{' '}
            {formatBytes(pendingFreedBytes)} in trash bin
          </Text>

          <View style={styles.statsGrid}>
            <StatPill label="Deleted" value={lifetimeDeletedCount.toLocaleString()} />
            <StatPill label="In Bin" value={pendingDeletes.length.toLocaleString()} />
            <StatPill label="Reviewed" value={reviewedCount.toLocaleString()} />
            <StatPill label="Library" value={allAssets.length.toLocaleString()} />
          </View>
        </View>

        {cacheMessage && (
          <View style={styles.feedbackBanner}>
            <Ionicons name="checkmark-circle" size={16} color={COLORS.keep} />
            <Text style={styles.feedbackText}>{cacheMessage}</Text>
          </View>
        )}

        {/* Playback & iCloud Preferences */}
        <Text style={styles.sectionTitle}>PLAYBACK & ICLOUD</Text>
        <View style={styles.cardGroup}>
          <ToggleRow
            icon="play-circle-outline"
            title="Auto-Play Videos"
            subtitle="Start playing videos automatically on the active card"
            value={preferences.autoPlayVideos}
            onValueChange={(val) => updatePreferences({ autoPlayVideos: val })}
          />
          <ToggleRow
            icon="volume-mute-outline"
            title="Start Videos Muted"
            subtitle="Tap the speaker icon anytime to listen"
            value={preferences.videosMutedByDefault}
            onValueChange={(val) => updatePreferences({ videosMutedByDefault: val })}
          />
          <ToggleRow
            icon="cloud-download-outline"
            title="Auto-Download iCloud Media"
            subtitle="Fetch full-res iCloud photos & videos automatically when viewing"
            value={preferences.downloadICloudOnCellular}
            onValueChange={(val) => updatePreferences({ downloadICloudOnCellular: val })}
          />
          <ToggleRow
            icon="phone-portrait-outline"
            title="Haptic Feedback"
            subtitle="Subtle Taptic confirmation on swipes and undo"
            value={preferences.hapticsEnabled}
            onValueChange={(val) => updatePreferences({ hapticsEnabled: val })}
            isLast
          />
        </View>

        {/* Library & Maintenance */}
        <Text style={styles.sectionTitle}>LIBRARY & STORAGE</Text>
        <View style={styles.cardGroup}>
          <ActionRow
            icon="copy-outline"
            title="Review Duplicate Photos"
            subtitle={
              duplicateGroups.length > 0
                ? `${duplicateGroups.length} ${duplicateGroups.length === 1 ? 'set' : 'sets'} detected • up to ${formatBytes(duplicateReclaimableBytes)} reclaimable`
                : 'Find exact copies and rapid repeated shots'
            }
            onPress={() => {
              triggerHaptic('selection', preferences.hapticsEnabled);
              router.replace('/duplicates');
            }}
          />
          <ActionRow
            icon="book-outline"
            title="Replay App Tutorial"
            subtitle="View the 6-step guide to all SwipeClean features"
            onPress={() => {
              triggerHaptic('selection', preferences.hapticsEnabled);
              updatePreferences({ hasCompletedTutorial: false });
              router.back();
            }}
          />
          <ActionRow
            icon="refresh-outline"
            title="Refresh Photo Library"
            subtitle="Re-scan for new photos, videos, and updated file sizes"
            onPress={() => {
              void reloadLibrary();
              setCacheMessage('Library refreshed.');
            }}
          />
          {permissionStatus === 'limited' && !isDemoMode && (
            <ActionRow
              icon="images-outline"
              title="Manage Selected Photos"
              subtitle="Expand iOS Limited Photo Library access"
              onPress={() => void openLimitedPicker()}
            />
          )}
          <ActionRow
            icon="sparkles-outline"
            title="Clear Temporary Preview Cache"
            subtitle="Remove cached iCloud thumbnails & exported video previews"
            onPress={() => void handleClearCache()}
          />
          <ActionRow
            icon="time-outline"
            title="Reset Already-Reviewed History"
            subtitle={`Allow ${reviewedCount} previously kept items back into sorted decks`}
            danger
            onPress={handleResetReviewed}
            isLast={Platform.OS === 'web'}
          />
          {Platform.OS !== 'web' && (
            <ActionRow
              icon="flask-outline"
              title={isDemoMode ? 'Switch Back to My iPhone Library' : 'Try Demo Camera Roll'}
              subtitle={
                isDemoMode
                  ? 'Exit demo preview and use your real photos'
                  : 'Test swiping safely with sample photos & videos'
              }
              onPress={() => (isDemoMode ? void exitDemoMode() : enterDemoMode())}
              isLast
            />
          )}
        </View>

        {/* Privacy & Free App Card */}
        <View style={styles.privacyCard}>
          <View style={styles.privacyTitleRow}>
            <Ionicons name="shield-checkmark" size={18} color={COLORS.keep} />
            <Text style={styles.privacyTitle}>100% Free & On-Device Privacy</Text>
          </View>
          <Text style={styles.privacyBody}>
            SwipeClean is completely free with zero ads, zero subscriptions, and zero analytics
            tracking. All photo sorting and deletion runs locally on your iPhone.
          </Text>
          <Text style={styles.engineMeta}>Engine: {backendLabel}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statPill}>
      <Text style={styles.statPillValue}>{value}</Text>
      <Text style={styles.statPillLabel}>{label}</Text>
    </View>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  value,
  onValueChange,
  isLast,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
  isLast?: boolean;
}) {
  return (
    <View style={[styles.rowItem, !isLast && styles.rowBorder]}>
      <Ionicons name={icon} size={20} color={COLORS.textSecondary} />
      <View style={styles.rowTextCol}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: COLORS.surface, true: COLORS.keep }}
        thumbColor={COLORS.white}
      />
    </View>
  );
}

function ActionRow({
  icon,
  title,
  subtitle,
  danger,
  onPress,
  isLast,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  danger?: boolean;
  onPress: () => void;
  isLast?: boolean;
}) {
  return (
    <Pressable
      style={[styles.rowItem, !isLast && styles.rowBorder]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Ionicons
        name={icon}
        size={20}
        color={danger ? COLORS.trash : COLORS.textSecondary}
      />
      <View style={styles.rowTextCol}>
        <Text style={[styles.rowTitle, danger && { color: '#FCA5A5' }]}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={17} color={COLORS.textMuted} />
    </Pressable>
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
  content: {
    padding: SPACING.lg,
    paddingBottom: 40,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  statsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.keepBorder,
    padding: 20,
    alignItems: 'center',
  },
  statsEyebrow: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  statsBigValue: {
    marginTop: 6,
    color: COLORS.keep,
    fontSize: 36,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  statsCaption: {
    marginTop: 4,
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  statsGrid: {
    marginTop: 18,
    flexDirection: 'row',
    width: '100%',
    gap: 8,
  },
  statPill: {
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADIUS.sm,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statPillValue: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statPillLabel: {
    marginTop: 2,
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  feedbackBanner: {
    marginTop: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.keepSoft,
    borderWidth: 1,
    borderColor: COLORS.keepBorder,
  },
  feedbackText: {
    flex: 1,
    color: '#A7F3D0',
    fontSize: 12.5,
    fontWeight: '600',
  },
  sectionTitle: {
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
    marginLeft: 4,
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  cardGroup: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowTextCol: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '600',
  },
  rowSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  privacyCard: {
    marginTop: SPACING.xl,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 8,
  },
  privacyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  privacyTitle: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  privacyBody: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  engineMeta: {
    marginTop: 4,
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
});
