import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaFilter, SortMode } from '../types/media';
import { COLORS, RADIUS, SPACING } from '../theme/colors';
import { FILTER_OPTIONS, SORT_OPTIONS } from '../utils/sorting';

interface SortFilterSheetProps {
  visible: boolean;
  sortMode: SortMode;
  mediaFilter: MediaFilter;
  filterCounts?: Partial<Record<MediaFilter, number>>;
  isRebuildingDeck?: boolean;
  rebuildingLabel?: string | null;
  onClose: () => void;
  onSelectSort: (mode: SortMode) => void;
  onSelectFilter: (filter: MediaFilter) => void;
  onReshuffle: () => void;
}

export function SortFilterSheet({
  visible,
  sortMode,
  mediaFilter,
  filterCounts,
  isRebuildingDeck = false,
  rebuildingLabel,
  onClose,
  onSelectSort,
  onSelectFilter,
  onReshuffle,
}: SortFilterSheetProps) {
  if (!visible) {
    return null;
  }

  return (
    <View style={styles.backdrop}>
      <Pressable style={styles.dismissLayer} onPress={onClose} accessibilityLabel="Close sheet" />
      <View style={styles.sheet}>
        <View style={styles.grabber} />

          <View style={styles.headerRow}>
            <Text style={styles.sheetTitle}>Sort & Filter</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeButton}>
              <Ionicons name="close" size={20} color={COLORS.textSecondary} />
            </Pressable>
          </View>

          {isRebuildingDeck && (
            <View style={styles.rebuildingBanner}>
              <ActivityIndicator size="small" color={COLORS.keep} />
              <Text style={styles.rebuildingBannerText}>
                {rebuildingLabel ?? 'Updating library order…'}
              </Text>
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
            <Text style={styles.sectionLabel}>SORT ORDER</Text>

            <View style={styles.optionsList}>
              {SORT_OPTIONS.map((option) => {
                const selected = option.id === sortMode;
                return (
                  <Pressable
                    key={option.id}
                    style={[styles.sortRow, selected && styles.sortRowSelected]}
                    onPress={() => onSelectSort(option.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                  >
                    <View
                      style={[
                        styles.sortIconBox,
                        selected && styles.sortIconBoxSelected,
                      ]}
                    >
                      <Ionicons
                        name={option.icon as keyof typeof Ionicons.glyphMap}
                        size={20}
                        color={selected ? COLORS.white : COLORS.textSecondary}
                      />
                    </View>
                    <View style={styles.sortTextCol}>
                      <Text style={[styles.sortTitle, selected && styles.sortTitleSelected]}>
                        {option.label}
                      </Text>
                      <Text style={styles.sortDesc}>{option.description}</Text>
                    </View>
                    {selected &&
                      (isRebuildingDeck ? (
                        <ActivityIndicator size="small" color={COLORS.keep} />
                      ) : (
                        <Ionicons name="checkmark-circle" size={22} color={COLORS.keep} />
                      ))}
                  </Pressable>
                );
              })}
            </View>

            {sortMode === 'shuffle' && (
              <Pressable
                style={styles.reshuffleButton}
                onPress={() => {
                  onReshuffle();
                  onClose();
                }}
              >
                <Ionicons name="shuffle" size={18} color={COLORS.white} />
                <Text style={styles.reshuffleText}>Generate Fresh Shuffle Order</Text>
              </Pressable>
            )}

            <Text style={[styles.sectionLabel, { marginTop: SPACING.xl }]}>MEDIA TYPE</Text>
            <View style={styles.filterChipsWrap}>
              {FILTER_OPTIONS.map((opt) => {
                const active = opt.id === mediaFilter;
                const count = filterCounts?.[opt.id];
                return (
                  <Pressable
                    key={opt.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => onSelectFilter(opt.id)}
                  >
                    <Ionicons
                      name={opt.icon as keyof typeof Ionicons.glyphMap}
                      size={15}
                      color={active ? COLORS.white : COLORS.textSecondary}
                    />
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {opt.label}
                      {typeof count === 'number' ? ` (${count.toLocaleString()})` : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.infoNote}>
              <Ionicons name="sparkles-outline" size={16} color={COLORS.cloud} />
              <Text style={styles.infoNoteText}>
                Photos you swipe right to keep are automatically remembered and skipped in sorted
                modes. Switch to Complete Shuffle anytime to revisit everything randomly.
              </Text>
            </View>
          </ScrollView>

        <Pressable
          style={[styles.doneButton, isRebuildingDeck && styles.doneButtonBusy]}
          onPress={onClose}
        >
          {isRebuildingDeck ? (
            <View style={styles.doneBusyRow}>
              <ActivityIndicator size="small" color={COLORS.background} />
              <Text style={styles.doneButtonText}>
                {rebuildingLabel ?? 'Updating…'}
              </Text>
            </View>
          ) : (
            <Text style={styles.doneButtonText}>Done</Text>
          )}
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
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
    zIndex: 100,
  },
  dismissLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: SPACING.xl,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: '86%',
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
    alignSelf: 'center',
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: '700',
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingBottom: 16,
  },
  sectionLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 10,
  },
  optionsList: {
    gap: 8,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sortRowSelected: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: COLORS.keepBorder,
  },
  sortIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sortIconBoxSelected: {
    backgroundColor: COLORS.keep,
  },
  sortTextCol: {
    flex: 1,
    gap: 2,
  },
  sortTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  sortTitleSelected: {
    color: COLORS.white,
  },
  sortDesc: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  reshuffleButton: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
  },
  reshuffleText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
  filterChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: COLORS.white,
  },
  infoNote: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.22)',
  },
  infoNoteText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  doneButton: {
    marginTop: 10,
    backgroundColor: COLORS.textPrimary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  doneButtonBusy: {
    opacity: 0.9,
  },
  doneBusyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  doneButtonText: {
    color: COLORS.background,
    fontSize: 15,
    fontWeight: '700',
  },
  rebuildingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  rebuildingBannerText: {
    color: '#A7F3D0',
    fontSize: 13,
    fontWeight: '700',
  },
});
