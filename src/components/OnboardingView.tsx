import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { LibraryPermissionStatus } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';

interface OnboardingViewProps {
  permissionStatus: LibraryPermissionStatus;
  onRequestPermission: () => void;
  onTryDemo: () => void;
}

export function OnboardingView({
  permissionStatus,
  onRequestPermission,
  onTryDemo,
}: OnboardingViewProps) {
  const isDenied = permissionStatus === 'denied';

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['rgba(16, 185, 129, 0.22)', 'rgba(99, 102, 241, 0.14)', 'transparent']}
        style={styles.heroGlow}
      />

      <View style={styles.content}>
        <View style={styles.logoMark}>
          <Ionicons name="sparkles" size={34} color={COLORS.keep} />
        </View>

        <Text style={styles.title}>SwipeClean</Text>
        <Text style={styles.subtitle}>
          Reclaim gigabytes of iPhone storage in minutes with simple, safe swipes.
        </Text>

        <View style={styles.featuresCard}>
          <FeatureRow
            icon="swap-horizontal"
            color={COLORS.keep}
            title="Swipe Right to Keep, Left to Stage"
            description="Review photos and videos effortlessly, including iCloud media."
          />
          <FeatureRow
            icon="shield-checkmark"
            color={COLORS.cloud}
            title="Zero Accidental Deletions"
            description="Nothing is deleted until you review your trash bin and confirm at the end."
          />
          <FeatureRow
            icon="lock-closed"
            color={COLORS.accent}
            title="100% Free & Private On-Device"
            description="No ads, no subscriptions, and your photos never leave your iPhone."
          />
        </View>

        {isDenied ? (
          <View style={styles.actionsBox}>
            <Text style={styles.deniedText}>
              Photo Library access is currently disabled. Enable Full Access in iOS Settings so
              SwipeClean can sort your photos and videos.
            </Text>
            <Pressable
              style={styles.primaryButton}
              onPress={() => void Linking.openSettings()}
            >
              <Ionicons name="settings-outline" size={19} color={COLORS.background} />
              <Text style={styles.primaryButtonText}>Open iOS Settings</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.actionsBox}>
            <Pressable style={styles.primaryButton} onPress={onRequestPermission}>
              <Ionicons name="images-outline" size={19} color={COLORS.background} />
              <Text style={styles.primaryButtonText}>Allow Photo Library Access</Text>
            </Pressable>
          </View>
        )}

        <Pressable style={styles.secondaryButton} onPress={onTryDemo}>
          <Text style={styles.secondaryButtonText}>Preview with Demo Photos</Text>
        </Pressable>
      </View>
    </View>
  );
}

function FeatureRow({
  icon,
  color,
  title,
  description,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  title: string;
  description: string;
}) {
  return (
    <View style={styles.featureRow}>
      <View style={[styles.featureIcon, { backgroundColor: `${color}22` }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <View style={styles.featureTextCol}>
        <Text style={styles.featureTitle}>{title}</Text>
        <Text style={styles.featureDesc}>{description}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
  },
  heroGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 360,
  },
  content: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  logoMark: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.keepBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  subtitle: {
    marginTop: 8,
    color: COLORS.textSecondary,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  featuresCard: {
    marginTop: 26,
    width: '100%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 16,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  featureTextCol: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  featureDesc: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  actionsBox: {
    width: '100%',
    marginTop: 24,
    gap: 12,
  },
  deniedText: {
    color: '#FDE68A',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  primaryButton: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.keep,
    paddingVertical: 16,
    borderRadius: RADIUS.md,
  },
  primaryButtonText: {
    color: COLORS.background,
    fontSize: 16,
    fontWeight: '800',
  },
  secondaryButton: {
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
});
