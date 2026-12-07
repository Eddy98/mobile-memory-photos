import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SharedValue } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { AssetDownloadState, MediaAsset } from '../types/media';
import { COLORS, RADIUS } from '../theme/colors';
import { formatAssetDate, formatBytes, formatDuration } from '../utils/format';
import { isPanoramaAsset } from '../utils/mediaHelpers';
import {
  VideoCardPlayer,
  VideoFallbackStage,
  VideoPlaybackSnapshot,
  VideoResumeState,
} from './VideoCardPlayer';

interface MediaCardContentProps {
  asset: MediaAsset;
  isActive: boolean;
  isVideoFullscreenOpen?: boolean;
  videoResumeState?: VideoResumeState | null;
  gestureLock?: SharedValue<boolean>;
  thumbnailUri?: string;
  downloadState?: AssetDownloadState;
  autoPlayVideos: boolean;
  videosMutedByDefault: boolean;
  isPreviouslyReviewed: boolean;
  onRetryDownload?: () => void;
  onOpenPanorama?: () => void;
  onVideoMuteChange?: (muted: boolean) => void;
  onOpenFullscreenVideo?: (snapshot: VideoPlaybackSnapshot) => void;
  onRequestFallbackVideoUri?: (stage: VideoFallbackStage) => Promise<string | null>;
  onImageLoadError?: () => void;
}

export const MediaCardContent = React.memo(function MediaCardContent({
  asset,
  isActive,
  isVideoFullscreenOpen = false,
  videoResumeState,
  gestureLock,
  thumbnailUri,
  downloadState,
  autoPlayVideos,
  videosMutedByDefault,
  isPreviouslyReviewed,
  onRetryDownload,
  onOpenPanorama,
  onVideoMuteChange,
  onOpenFullscreenVideo,
  onRequestFallbackVideoUri,
  onImageLoadError,
}: MediaCardContentProps) {
  const isVideo = asset.mediaType === 'video';
  const isPano = isPanoramaAsset(asset);
  const resolvedUri = downloadState?.resolvedUri;
  const isDownloading = downloadState?.status === 'downloading';
  const isError = downloadState?.status === 'error';
  const progressPct = Math.round((downloadState?.progress ?? 0) * 100);

  const imageUri = isVideo
    ? thumbnailUri || asset.thumbnailUri || asset.uri
    : resolvedUri || asset.uri || thumbnailUri || asset.thumbnailUri;
  const isPhImage = Boolean(imageUri && imageUri.startsWith('ph://'));

  const playableVideoUri = resolvedUri || asset.videoUri;
  const isLocalVideo =
    !asset.isInCloud ||
    Boolean(
      resolvedUri && (resolvedUri.startsWith('file://') || resolvedUri.startsWith('ph://'))
    );
  const canPlayVideo =
    isVideo &&
    isActive &&
    Boolean(playableVideoUri) &&
    downloadState?.status !== 'downloading' &&
    downloadState?.status !== 'error';

  const isLargeFile = asset.fileSize >= 25_000_000; // >= 25 MB highlight
  const is4K = asset.width >= 3840 || asset.height >= 3840;

  return (
    <View style={styles.card}>
      {/* Background media layer — solid dark backdrop + single-pass uncropped GPU decode */}
      {canPlayVideo && playableVideoUri ? (
        <VideoCardPlayer
          key={asset.id}
          assetId={asset.id}
          uri={playableVideoUri}
          posterUri={imageUri || undefined}
          isLocal={isLocalVideo}
          isActive={isActive}
          isFullscreenOpen={isVideoFullscreenOpen}
          autoPlay={autoPlayVideos}
          defaultMuted={videosMutedByDefault}
          fallbackDuration={asset.duration}
          gestureLock={gestureLock}
          resumeState={videoResumeState}
          onMuteChange={onVideoMuteChange}
          onOpenFullscreen={onOpenFullscreenVideo}
          onRequestFallbackUri={onRequestFallbackVideoUri}
        />
      ) : imageUri ? (
        <View style={styles.fullMediaStage}>
          <Image
            source={{ uri: imageUri }}
            placeholder={
              thumbnailUri && thumbnailUri !== imageUri ? { uri: thumbnailUri } : undefined
            }
            recyclingKey={asset.id}
            // For iOS ph:// assets:
            // 1. cachePolicy="memory" skips re-encoding decoded UIImages to PNG/JPEG on disk.
            // 2. allowDownscaling={false} skips synchronous main-thread UIGraphicsImageRenderer
            //    redraws (PhotoLibraryAssetLoader already hardware-downsamples via PHImageManager).
            cachePolicy={isPhImage ? 'memory' : 'memory-disk'}
            allowDownscaling={!isPhImage}
            priority={isActive ? 'high' : 'low'}
            contentFit="contain"
            transition={0}
            onError={onImageLoadError}
            style={styles.mediaImage}
          />
        </View>
      ) : (
        <View style={styles.placeholderBox}>
          <ActivityIndicator color={COLORS.textSecondary} size="large" />
          <Text style={styles.placeholderText}>Loading preview…</Text>
        </View>
      )}

      {/* Top subtle scrim for legibility of status badges */}
      <LinearGradient
        colors={['rgba(9, 12, 18, 0.65)', 'rgba(9, 12, 18, 0)']}
        style={styles.topGradient}
        pointerEvents="none"
      />

      {/* Top-left media & iCloud status pills */}
      <View style={styles.topBadgesRow}>
        {isVideo && (
          <View style={[styles.badgePill, styles.videoPill]}>
            <Ionicons name="videocam" size={12} color={COLORS.white} />
            <Text style={styles.badgeText}>
              {is4K ? '4K ' : ''}
              {formatDuration(asset.duration)}
            </Text>
          </View>
        )}

        {isPano && (
          <View style={[styles.badgePill, styles.panoPill]}>
            <Ionicons name="scan-outline" size={12} color={COLORS.cloud} />
            <Text style={[styles.badgeText, { color: '#E0F2FE' }]}>PANORAMA</Text>
          </View>
        )}

        {asset.subtypes.includes('screenshot') && (
          <View style={styles.badgePill}>
            <Ionicons name="phone-portrait-outline" size={12} color={COLORS.textPrimary} />
            <Text style={styles.badgeText}>Screenshot</Text>
          </View>
        )}

        {asset.subtypes.includes('livePhoto') && (
          <View style={styles.badgePill}>
            <Ionicons name="radio-button-on" size={12} color={COLORS.textPrimary} />
            <Text style={styles.badgeText}>LIVE</Text>
          </View>
        )}

        {asset.isFavorite && (
          <View style={styles.badgePill}>
            <Ionicons name="heart" size={12} color="#FB7185" />
          </View>
        )}

        {isPreviouslyReviewed && (
          <View style={[styles.badgePill, styles.reviewedPill]}>
            <Ionicons name="checkmark-circle" size={12} color={COLORS.keep} />
            <Text style={[styles.badgeText, { color: '#A7F3D0' }]}>Previously kept</Text>
          </View>
        )}
      </View>

      {/* iCloud download progress pill (non-blocking — user can still swipe immediately!) */}
      {asset.isInCloud && isDownloading && (
        <View style={styles.icloudBanner}>
          <View style={styles.icloudBannerRow}>
            <Ionicons name="cloud-download-outline" size={15} color={COLORS.cloud} />
            <Text style={styles.icloudText}>
              Downloading from iCloud • {progressPct}%
            </Text>
          </View>
          <View style={styles.icloudTrack}>
            <View style={[styles.icloudFill, { width: `${Math.max(8, progressPct)}%` }]} />
          </View>
        </View>
      )}

      {/* iCloud ready subtle badge if loaded from iCloud */}
      {asset.isInCloud && downloadState?.status === 'ready' && (
        <View style={styles.icloudReadyPill} pointerEvents="none">
          <Ionicons name="cloud-done-outline" size={13} color={COLORS.cloud} />
          <Text style={styles.icloudReadyText}>iCloud HD</Text>
        </View>
      )}

      {/* iCloud error / network-required recovery pill */}
      {isError && (
        <Pressable
          style={styles.icloudErrorBanner}
          onPress={onRetryDownload}
          accessibilityRole="button"
          accessibilityLabel="Retry iCloud download"
        >
          <Ionicons name="cloud-offline-outline" size={16} color={COLORS.undo} />
          <Text style={styles.icloudErrorText} numberOfLines={1}>
            {downloadState?.errorMessage ?? 'iCloud download paused'}
          </Text>
          <View style={styles.retryChip}>
            <Text style={styles.retryChipText}>Retry</Text>
          </View>
        </Pressable>
      )}

      {/* Floating Panorama Action Pill (opens full interactive pan & zoom viewer) */}
      {isPano && isActive && onOpenPanorama && (
        <Pressable
          style={styles.panoActionPill}
          onPress={onOpenPanorama}
          accessibilityRole="button"
          accessibilityLabel="Explore full panorama"
        >
          <Ionicons name="swap-horizontal" size={16} color={COLORS.white} />
          <Text style={styles.panoActionText}>Pan Full Panorama</Text>
          <Ionicons name="expand-outline" size={15} color="rgba(255,255,255,0.85)" />
        </Pressable>
      )}

      {/* Compact bottom metadata scrim */}
      <LinearGradient
        colors={['rgba(9, 12, 18, 0)', 'rgba(9, 12, 18, 0.76)', 'rgba(9, 12, 18, 0.94)']}
        style={styles.bottomGradient}
        pointerEvents="none"
      >
        <View style={styles.bottomMetaRow}>
          <View style={styles.dateColumn}>
            <Text style={styles.dateTitle}>{formatAssetDate(asset.creationTime)}</Text>
            <Text style={styles.filenameText} numberOfLines={1}>
              {asset.filename}
              {asset.isInCloud ? ' • iCloud' : ''}
            </Text>
          </View>

          <View style={[styles.sizeChip, isLargeFile && styles.sizeChipLarge]}>
            <Ionicons
              name={isLargeFile ? 'flame' : 'hardware-chip-outline'}
              size={14}
              color={isLargeFile ? '#FDE68A' : COLORS.textPrimary}
            />
            <Text style={[styles.sizeChipText, isLargeFile && styles.sizeChipTextLarge]}>
              {asset.fileSizeKnown ? '' : '~'}
              {formatBytes(asset.fileSize)}
            </Text>
          </View>
        </View>
      </LinearGradient>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: '#05070B',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  fullMediaStage: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0A0D14',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  placeholderBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
  },
  placeholderText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  topGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 86,
  },
  topBadgesRow: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 60,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(9, 12, 18, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  videoPill: {
    backgroundColor: 'rgba(126, 34, 206, 0.85)',
    borderColor: 'rgba(216, 180, 254, 0.35)',
  },
  panoPill: {
    backgroundColor: 'rgba(14, 116, 144, 0.85)',
    borderColor: 'rgba(56, 189, 248, 0.5)',
  },
  reviewedPill: {
    backgroundColor: 'rgba(6, 78, 59, 0.82)',
    borderColor: 'rgba(16, 185, 129, 0.45)',
  },
  badgeText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '600',
  },
  icloudBanner: {
    position: 'absolute',
    top: 52,
    left: 14,
    backgroundColor: 'rgba(9, 12, 18, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
    minWidth: 205,
  },
  icloudBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  icloudText: {
    color: '#E0F2FE',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  icloudTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    overflow: 'hidden',
  },
  icloudFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: COLORS.cloud,
  },
  icloudReadyPill: {
    position: 'absolute',
    top: 52,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(9, 12, 18, 0.68)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  icloudReadyText: {
    color: '#BAE6FD',
    fontSize: 11,
    fontWeight: '600',
  },
  icloudErrorBanner: {
    position: 'absolute',
    top: 52,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(9, 12, 18, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  icloudErrorText: {
    flex: 1,
    color: '#FEF3C7',
    fontSize: 12,
    fontWeight: '500',
  },
  retryChip: {
    backgroundColor: COLORS.undo,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  retryChipText: {
    color: COLORS.black,
    fontSize: 11,
    fontWeight: '700',
  },
  panoActionPill: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.55)',
    zIndex: 15,
  },
  panoActionText: {
    color: COLORS.white,
    fontSize: 13.5,
    fontWeight: '700',
  },
  bottomGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 28,
    paddingBottom: 14,
    paddingHorizontal: 16,
  },
  bottomMetaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  dateColumn: {
    flex: 1,
    gap: 2,
  },
  dateTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  filenameText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  sizeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  sizeChipLarge: {
    backgroundColor: 'rgba(217, 119, 6, 0.38)',
    borderColor: 'rgba(251, 191, 36, 0.55)',
  },
  sizeChipText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  sizeChipTextLarge: {
    color: '#FEF3C7',
  },
});
