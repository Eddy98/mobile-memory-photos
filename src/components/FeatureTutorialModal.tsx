import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING } from '../theme/colors';

interface FeatureTutorialModalProps {
  visible: boolean;
  onFinish: () => void;
}

interface TutorialStep {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  accent: string;
  icon: keyof typeof Ionicons.glyphMap;
  highlights: {
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    label: string;
    detail: string;
  }[];
  visual:
    | 'swipe'
    | 'trash'
    | 'sort'
    | 'duplicates'
    | 'media'
    | 'privacy';
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'swipe',
    eyebrow: 'STEP 1 OF 6 • CORE GESTURES',
    title: 'Swipe to Clean Fast',
    subtitle:
      'Sort hundreds of photos and videos in minutes using effortless Tinder-style swipes or the bottom action buttons.',
    accent: COLORS.keep,
    icon: 'swap-horizontal',
    visual: 'swipe',
    highlights: [
      {
        icon: 'checkmark-circle',
        color: COLORS.keep,
        label: 'Swipe Right to Keep',
        detail: 'Marks the photo as reviewed so sorted decks skip it next time.',
      },
      {
        icon: 'trash',
        color: COLORS.trash,
        label: 'Swipe Left to Stage for Trash',
        detail: 'Safely moves the item to your Trash Bin and updates your live Gained counter.',
      },
      {
        icon: 'arrow-undo',
        color: COLORS.undo,
        label: 'Multi-Step Undo',
        detail: 'Changed your mind? Tap Undo anytime to bring previous cards right back.',
      },
    ],
  },
  {
    id: 'trash',
    eyebrow: 'STEP 2 OF 6 • ZERO ACCIDENTS',
    title: 'Safe Batch Deletion',
    subtitle:
      'Swiping left never deletes anything right away — review every staged photo and confirm deletion in one single tap.',
    accent: COLORS.trash,
    icon: 'shield-checkmark-outline',
    visual: 'trash',
    highlights: [
      {
        icon: 'grid-outline',
        color: '#FCA5A5',
        label: 'Review Before Deleting',
        detail: 'Inspect thumbnails, restore individual items, or Restore All before confirming.',
      },
      {
        icon: 'layers-outline',
        color: COLORS.cloud,
        label: 'One Single iOS Prompt',
        detail: 'Delete 5 or 500 items together without annoying per-photo popups.',
      },
      {
        icon: 'time-outline',
        color: COLORS.undo,
        label: '30-Day Safety Net',
        detail: 'Deleted items move to Apple Photos → Recently Deleted so you can empty them when ready.',
      },
    ],
  },
  {
    id: 'duplicates',
    eyebrow: 'STEP 3 OF 6 • NEW FEATURE',
    title: 'Duplicate Photo Cleaner',
    subtitle:
      'Automatically finds exact photo copies and rapid repeated bursts so you can clear clutter in seconds.',
    accent: COLORS.accent,
    icon: 'copy-outline',
    visual: 'duplicates',
    highlights: [
      {
        icon: 'star',
        color: COLORS.keep,
        label: 'Smart Best-Shot Pick',
        detail: 'Automatically highlights your favorited, sharpest, highest-resolution shot.',
      },
      {
        icon: 'sparkles-outline',
        color: COLORS.cloud,
        label: 'Keep Best, Trash Repeats',
        detail: 'Keep the best shot (or tap to pick your own) and stage all repeats in one tap.',
      },
      {
        icon: 'trash-outline',
        color: COLORS.trash,
        label: 'Or Trash the Entire Set',
        detail: 'None of the shots turned out well? Stage every photo in the duplicate set together.',
      },
    ],
  },
  {
    id: 'sort',
    eyebrow: 'STEP 4 OF 6 • SMART ORGANIZATION',
    title: 'Sort & Filter Your Way',
    subtitle:
      'Jump straight to your biggest storage hogs, oldest memories, or browse randomly with Complete Shuffle.',
    accent: COLORS.cloud,
    icon: 'options-outline',
    visual: 'sort',
    highlights: [
      {
        icon: 'flame-outline',
        color: COLORS.undo,
        label: '5 Sort Modes',
        detail: 'Newest, Oldest, Largest Size First, Smallest First, and Complete Shuffle.',
      },
      {
        icon: 'funnel-outline',
        color: COLORS.accent,
        label: '6 Media Filters with Live Counts',
        detail: 'Focus on Photos, Videos, Panoramas, Screenshots, or iCloud Media.',
      },
      {
        icon: 'eye-off-outline',
        color: COLORS.keep,
        label: 'No Repeats in Sorted Modes',
        detail: 'Kept items are remembered automatically — switch to Shuffle anytime to revisit everything.',
      },
    ],
  },
  {
    id: 'media',
    eyebrow: 'STEP 5 OF 6 • RICH MEDIA TOOLS',
    title: 'Videos, Panoramas & Info',
    subtitle:
      'Every photo is displayed full-frame without cropping, plus dedicated controls for videos, panoramas, sharing, and favorites.',
    accent: '#A855F7',
    icon: 'videocam-outline',
    visual: 'media',
    highlights: [
      {
        icon: 'play-circle-outline',
        color: '#C084FC',
        label: 'Scrubbable Videos & Fullscreen',
        detail: 'Drag the timeline bar right on the card, skip ±5s, or expand to Fullscreen with 1×–2× speed.',
      },
      {
        icon: 'scan-outline',
        color: COLORS.cloud,
        label: 'Interactive Panorama Viewer',
        detail: 'Tap "Pan Full Panorama" to smoothly pan, zoom 2×, or auto-pan wide panoramas.',
      },
      {
        icon: 'information-circle-outline',
        color: '#FB7185',
        label: 'Info (i) → Share & Favorite',
        detail: 'Inspect exact size & metadata, heart Favorites in Apple Photos, or open the iOS Share Sheet.',
      },
    ],
  },
  {
    id: 'privacy',
    eyebrow: 'STEP 6 OF 6 • 100% PRIVATE',
    title: 'Free & On-Device Forever',
    subtitle:
      'Your memories belong strictly to you. SwipeClean runs 100% locally on your iPhone with zero compromises.',
    accent: COLORS.keep,
    icon: 'lock-closed-outline',
    visual: 'privacy',
    highlights: [
      {
        icon: 'cloud-offline-outline',
        color: COLORS.keep,
        label: 'Zero Cloud Uploads',
        detail: 'Your photos and videos never leave your iPhone — no accounts or servers.',
      },
      {
        icon: 'ban-outline',
        color: COLORS.cloud,
        label: 'No Ads, No Subscriptions',
        detail: 'Every feature — including Duplicates, Videos, and iCloud support — is completely free.',
      },
      {
        icon: 'help-circle-outline',
        color: COLORS.undo,
        label: 'Replay Anytime',
        detail: 'You can reopen this guide anytime from Settings → Replay App Tutorial.',
      },
    ],
  },
];

function StepVisualBanner({ step }: { step: TutorialStep }) {
  if (step.visual === 'swipe') {
    return (
      <View style={styles.visualStage}>
        <View style={[styles.miniPill, styles.miniPillTrash]}>
          <Ionicons name="arrow-back" size={14} color={COLORS.trash} />
          <Text style={[styles.miniPillText, { color: '#FECACA' }]}>TRASH</Text>
        </View>
        <View style={styles.mockCard}>
          <Ionicons name="image" size={30} color={COLORS.keep} />
          <Text style={styles.mockCardSize}>6.8 MB</Text>
        </View>
        <View style={[styles.miniPill, styles.miniPillKeep]}>
          <Text style={[styles.miniPillText, { color: '#A7F3D0' }]}>KEEP</Text>
          <Ionicons name="arrow-forward" size={14} color={COLORS.keep} />
        </View>
      </View>
    );
  }

  if (step.visual === 'duplicates') {
    return (
      <View style={styles.visualStage}>
        <View style={[styles.dupMiniTile, styles.dupMiniBest]}>
          <View style={styles.dupMiniStar}>
            <Ionicons name="star" size={9} color={COLORS.background} />
            <Text style={styles.dupMiniStarText}>BEST</Text>
          </View>
          <Ionicons name="image" size={22} color={COLORS.keep} />
        </View>
        <View style={[styles.dupMiniTile, styles.dupMiniRepeat]}>
          <Ionicons name="trash" size={14} color={COLORS.trash} />
          <Text style={styles.dupMiniSub}>Copy</Text>
        </View>
        <View style={[styles.dupMiniTile, styles.dupMiniRepeat]}>
          <Ionicons name="trash" size={14} color={COLORS.trash} />
          <Text style={styles.dupMiniSub}>Burst</Text>
        </View>
      </View>
    );
  }

  if (step.visual === 'sort') {
    return (
      <View style={styles.visualChipsWrap}>
        {['Largest', 'Newest', 'Oldest', 'Shuffle', 'Videos', 'Panoramas'].map((chip) => (
          <View key={chip} style={styles.visualChip}>
            <Text style={styles.visualChipText}>{chip}</Text>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.visualStage}>
      <View
        style={[
          styles.heroIconRing,
          { backgroundColor: `${step.accent}20`, borderColor: `${step.accent}55` },
        ]}
      >
        <Ionicons name={step.icon} size={36} color={step.accent} />
      </View>
    </View>
  );
}

/**
 * Multi-step skippable first-time user tutorial (rendered in-tree, never uses RN <Modal>).
 */
export function FeatureTutorialModal({ visible, onFinish }: FeatureTutorialModalProps) {
  const [stepIndex, setStepIndex] = useState(0);

  if (!visible) {
    return null;
  }

  const currentStep = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;

  const handleClose = () => {
    setStepIndex(0);
    onFinish();
  };

  return (
    <View style={styles.backdrop}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.card}>
          {/* Top Bar: Step Eyebrow + Always-Visible Skip Button */}
          <View style={styles.topRow}>
            <Text style={styles.eyebrow}>{currentStep.eyebrow}</Text>
            <Pressable
              style={styles.skipBtn}
              onPress={handleClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Skip tutorial"
            >
              <Text style={styles.skipText}>Skip</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* Visual Feature Showcase */}
            <StepVisualBanner step={currentStep} />

            {/* Title & Subtitle */}
            <Text style={styles.title}>{currentStep.title}</Text>
            <Text style={styles.subtitle}>{currentStep.subtitle}</Text>

            {/* Feature Highlight List */}
            <View style={styles.highlightsList}>
              {currentStep.highlights.map((item) => (
                <View key={item.label} style={styles.highlightRow}>
                  <View
                    style={[
                      styles.highlightIcon,
                      { backgroundColor: `${item.color}1F`, borderColor: `${item.color}44` },
                    ]}
                  >
                    <Ionicons name={item.icon} size={18} color={item.color} />
                  </View>
                  <View style={styles.highlightTextCol}>
                    <Text style={styles.highlightLabel}>{item.label}</Text>
                    <Text style={styles.highlightDetail}>{item.detail}</Text>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>

          {/* Progress Dots (tappable to jump to any step) */}
          <View style={styles.dotsRow}>
            {TUTORIAL_STEPS.map((step, idx) => {
              const active = idx === stepIndex;
              return (
                <Pressable
                  key={step.id}
                  onPress={() => setStepIndex(idx)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Go to tutorial step ${idx + 1}`}
                  style={[styles.dot, active && styles.dotActive]}
                />
              );
            })}
          </View>

          {/* Bottom Navigation Bar */}
          <View style={styles.navRow}>
            {!isFirst ? (
              <Pressable
                style={styles.backBtn}
                onPress={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                accessibilityRole="button"
                accessibilityLabel="Previous tutorial step"
              >
                <Ionicons name="chevron-back" size={18} color={COLORS.textPrimary} />
                <Text style={styles.backBtnText}>Back</Text>
              </Pressable>
            ) : (
              <View style={styles.backPlaceholder} />
            )}

            <Pressable
              style={[styles.nextBtn, isLast && styles.finishBtn]}
              onPress={() => {
                if (isLast) {
                  handleClose();
                } else {
                  setStepIndex((prev) => Math.min(TUTORIAL_STEPS.length - 1, prev + 1));
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={isLast ? 'Start Cleaning' : 'Next tutorial step'}
            >
              <Text style={styles.nextBtnText}>{isLast ? 'Start Cleaning' : 'Next'}</Text>
              <Ionicons
                name={isLast ? 'checkmark' : 'chevron-forward'}
                size={18}
                color={COLORS.background}
              />
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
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
    backgroundColor: 'rgba(4, 6, 10, 0.90)',
    zIndex: 140,
  },
  safeArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '94%',
    backgroundColor: COLORS.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 14,
  },
  eyebrow: {
    color: COLORS.textMuted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1,
  },
  skipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  skipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  scrollBody: {
    paddingBottom: 6,
  },
  visualStage: {
    height: 112,
    borderRadius: RADIUS.lg,
    backgroundColor: '#0B0F18',
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginBottom: 18,
    paddingHorizontal: 14,
  },
  heroIconRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mockCard: {
    width: 72,
    height: 84,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1.5,
    borderColor: COLORS.keepBorder,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  mockCardSize: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  miniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  miniPillTrash: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderColor: COLORS.trashBorder,
  },
  miniPillKeep: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: COLORS.keepBorder,
  },
  miniPillText: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  dupMiniTile: {
    width: 68,
    height: 82,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  dupMiniBest: {
    borderColor: COLORS.keep,
  },
  dupMiniRepeat: {
    borderColor: COLORS.trashBorder,
    opacity: 0.85,
  },
  dupMiniStar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.keep,
  },
  dupMiniStarText: {
    color: COLORS.background,
    fontSize: 8.5,
    fontWeight: '900',
  },
  dupMiniSub: {
    color: '#FECACA',
    fontSize: 10,
    fontWeight: '700',
  },
  visualChipsWrap: {
    minHeight: 112,
    borderRadius: RADIUS.lg,
    backgroundColor: '#0B0F18',
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    alignContent: 'center',
    gap: 8,
    padding: 14,
    marginBottom: 18,
  },
  visualChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  visualChipText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  subtitle: {
    marginTop: 6,
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
  },
  highlightsList: {
    marginTop: 18,
    gap: 11,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  highlightIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  highlightTextCol: {
    flex: 1,
    gap: 2,
  },
  highlightLabel: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  highlightDetail: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 16,
    marginBottom: 14,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.borderStrong,
  },
  dotActive: {
    width: 22,
    backgroundColor: COLORS.keep,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backPlaceholder: {
    width: 84,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  backBtnText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.textPrimary,
  },
  finishBtn: {
    backgroundColor: COLORS.keep,
  },
  nextBtnText: {
    color: COLORS.background,
    fontSize: 15,
    fontWeight: '800',
  },
});
