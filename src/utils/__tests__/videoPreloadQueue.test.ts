import { AssetDownloadState, MediaAsset } from '../../types/media';
import {
  computeVideoPoolDiff,
  selectVideosToPreload,
} from '../videoPreloadQueue';

function makeAsset(
  id: string,
  mediaType: 'photo' | 'video',
  overrides: Partial<MediaAsset> = {}
): MediaAsset {
  return {
    id,
    uri: mediaType === 'photo' ? `ph://${id}` : '',
    thumbnailUri: `ph://${id}`,
    videoUri: mediaType === 'video' ? `ph://${id}` : undefined,
    filename: `${id}.${mediaType === 'video' ? 'MOV' : 'HEIC'}`,
    mediaType,
    subtypes: [],
    width: 1920,
    height: 1080,
    creationTime: 1_700_000_000_000,
    modificationTime: 1_700_000_000_000,
    duration: mediaType === 'video' ? 12 : 0,
    fileSize: mediaType === 'video' ? 24_000_000 : 3_000_000,
    fileSizeKnown: true,
    isInCloud: false,
    isFavorite: false,
    ...overrides,
  };
}

describe('selectVideosToPreload', () => {
  it('picks the next 3 upcoming videos across interspersed photos in strict deck priority order', () => {
    const queue: MediaAsset[] = [
      makeAsset('p0', 'photo'),
      makeAsset('p1', 'photo'),
      makeAsset('v1', 'video'),
      makeAsset('p2', 'photo'),
      makeAsset('v2', 'video'),
      makeAsset('v3', 'video'),
      makeAsset('p3', 'photo'),
      makeAsset('v4', 'video'),
    ];

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates: {},
      allowICloudAutoDownload: true,
    });

    expect(targets.map((t) => t.asset.id)).toEqual(['v1', 'v2', 'v3']);
    expect(targets.map((t) => t.priority)).toEqual([1, 2, 3]);
    expect(targets.every((t) => !t.isActive)).toBe(true);
    expect(targets.every((t) => t.playableUri !== null && !t.needsAssetResolution)).toBe(true);
  });

  it('includes the active video at priority 0 plus the next 3 upcoming videos (max 4 total)', () => {
    const queue: MediaAsset[] = [
      makeAsset('v0', 'video'),
      makeAsset('v1', 'video'),
      makeAsset('v2', 'video'),
      makeAsset('v3', 'video'),
      makeAsset('v4', 'video'),
    ];

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates: {},
      allowICloudAutoDownload: true,
    });

    expect(targets.map((t) => t.asset.id)).toEqual(['v0', 'v1', 'v2', 'v3']);
    expect(targets[0].isActive).toBe(true);
    expect(targets[0].priority).toBe(0);
    expect(targets.slice(1).map((t) => t.priority)).toEqual([1, 2, 3]);
  });

  it('caps uncached upcoming iCloud videos to 1 while still preloading local videos behind them', () => {
    const queue: MediaAsset[] = [
      makeAsset('p0', 'photo'),
      makeAsset('cloud1', 'video', { isInCloud: true, videoUri: undefined }),
      makeAsset('cloud2', 'video', { isInCloud: true, videoUri: undefined }),
      makeAsset('local1', 'video', { isInCloud: false }),
      makeAsset('local2', 'video', { isInCloud: false }),
    ];

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates: {},
      allowICloudAutoDownload: true,
      maxUpcomingVideos: 3,
      maxICloudVideosAhead: 1,
    });

    expect(targets.map((t) => t.asset.id)).toEqual(['cloud1', 'local1', 'local2']);
    expect(targets[0].needsAssetResolution).toBe(true);
    expect(targets[0].isLocal).toBe(false);
    expect(targets[1].needsAssetResolution).toBe(false);
    expect(targets[1].isLocal).toBe(true);
  });

  it('skips uncached upcoming iCloud videos when allowICloudAutoDownload is false', () => {
    const queue: MediaAsset[] = [
      makeAsset('p0', 'photo'),
      makeAsset('cloud1', 'video', { isInCloud: true, videoUri: undefined }),
      makeAsset('local1', 'video', { isInCloud: false }),
    ];

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates: {},
      allowICloudAutoDownload: false,
    });

    expect(targets.map((t) => t.asset.id)).toEqual(['local1']);
  });

  it('uses resolved downloadState URI when available (e.g. downloaded iCloud or exported Slo-Mo)', () => {
    const queue: MediaAsset[] = [
      makeAsset('p0', 'photo'),
      makeAsset('slomo1', 'video', { subtypes: ['slomo'], videoUri: undefined }),
      makeAsset('cloudReady', 'video', { isInCloud: true, videoUri: undefined }),
    ];

    const downloadStates: Record<string, AssetDownloadState> = {
      cloudReady: {
        status: 'ready',
        progress: 1,
        resolvedUri: 'file:///cache/cloudReady.mp4',
      },
    };

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates,
      allowICloudAutoDownload: false,
    });

    expect(targets.map((t) => t.asset.id)).toEqual(['slomo1', 'cloudReady']);
    expect(targets[0].playableUri).toBeNull();
    expect(targets[0].needsAssetResolution).toBe(true);
    expect(targets[1].playableUri).toBe('file:///cache/cloudReady.mp4');
    expect(targets[1].needsAssetResolution).toBe(false);
    expect(targets[1].isLocal).toBe(true);
  });

  it('respects the lookaheadCards boundary so distant videos are not loaded prematurely', () => {
    const queue: MediaAsset[] = [
      makeAsset('p0', 'photo'),
      ...Array.from({ length: 14 }, (_, idx) => makeAsset(`p${idx + 1}`, 'photo')),
      makeAsset('farVideo', 'video'),
    ];

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates: {},
      allowICloudAutoDownload: true,
      lookaheadCards: 12,
    });

    expect(targets).toEqual([]);
  });

  it('caps Expo Go ph:// videos probed as iCloud to 1 and marks them non-local', () => {
    const queue: MediaAsset[] = [
      makeAsset('p0', 'photo'),
      makeAsset('phCloud1', 'video', { isInCloud: true, videoUri: 'ph://phCloud1' }),
      makeAsset('phCloud2', 'video', { isInCloud: true, videoUri: 'ph://phCloud2' }),
      makeAsset('phLocal1', 'video', { isInCloud: false, videoUri: 'ph://phLocal1' }),
    ];

    const targets = selectVideosToPreload({
      sessionQueue: queue,
      cursorIndex: 0,
      downloadStates: {},
      allowICloudAutoDownload: true,
      maxICloudVideosAhead: 1,
    });

    expect(targets.map((t) => t.asset.id)).toEqual(['phCloud1', 'phLocal1']);
    expect(targets[0].isLocal).toBe(false);
    expect(targets[1].isLocal).toBe(true);
  });
});

describe('computeVideoPoolDiff', () => {
  it('identifies stale pool entries to evict when advancing the deck', () => {
    const diff = computeVideoPoolDiff(['v0', 'v1', 'v2', 'v3'], ['v1', 'v2', 'v3', 'v4']);
    expect(diff.evictIds).toEqual(['v0']);
    expect(diff.keepIds).toEqual(['v1', 'v2', 'v3', 'v4']);
  });
});
