import { MediaAsset } from '../../types/media';
import { buildSwipeDeck, matchesMediaFilter } from '../sorting';

function makeAsset(overrides: Partial<MediaAsset> & { id: string }): MediaAsset {
  return {
    uri: `file:///${overrides.id}`,
    filename: `${overrides.id}.HEIC`,
    mediaType: 'photo',
    subtypes: [],
    width: 4032,
    height: 3024,
    creationTime: 1_700_000_000_000,
    modificationTime: 1_700_000_000_000,
    duration: 0,
    fileSize: 3_000_000,
    fileSizeKnown: true,
    isInCloud: false,
    isFavorite: false,
    ...overrides,
  };
}

const SAMPLE_ASSETS: MediaAsset[] = [
  makeAsset({
    id: 'oldest-small-screenshot',
    mediaType: 'photo',
    subtypes: ['screenshot'],
    creationTime: 1_600_000_000_000,
    fileSize: 500_000,
    isInCloud: false,
  }),
  makeAsset({
    id: 'middle-huge-icloud-video',
    mediaType: 'video',
    duration: 62,
    creationTime: 1_700_000_000_000,
    fileSize: 320_000_000,
    isInCloud: true,
  }),
  makeAsset({
    id: 'newest-medium-photo',
    mediaType: 'photo',
    creationTime: 1_800_000_000_000,
    fileSize: 8_500_000,
    isInCloud: false,
  }),
  makeAsset({
    id: 'icloud-photo',
    mediaType: 'photo',
    creationTime: 1_750_000_000_000,
    fileSize: 15_000_000,
    isInCloud: true,
  }),
];

describe('buildSwipeDeck sorting & review rules', () => {
  it('sorts newest first', () => {
    const deck = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'newest',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 42,
    });
    expect(deck.map((a) => a.id)).toEqual([
      'newest-medium-photo',
      'icloud-photo',
      'middle-huge-icloud-video',
      'oldest-small-screenshot',
    ]);
  });

  it('sorts oldest first (earlier to older)', () => {
    const deck = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'oldest',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 42,
    });
    expect(deck.map((a) => a.id)).toEqual([
      'oldest-small-screenshot',
      'middle-huge-icloud-video',
      'icloud-photo',
      'newest-medium-photo',
    ]);
  });

  it('sorts largest file size first', () => {
    const deck = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'largest',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 42,
    });
    expect(deck.map((a) => a.id)).toEqual([
      'middle-huge-icloud-video',
      'icloud-photo',
      'newest-medium-photo',
      'oldest-small-screenshot',
    ]);
  });

  it('sorts smallest file size first', () => {
    const deck = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'smallest',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 42,
    });
    expect(deck.map((a) => a.id)).toEqual([
      'oldest-small-screenshot',
      'newest-medium-photo',
      'icloud-photo',
      'middle-huge-icloud-video',
    ]);
  });

  it('never shows previously reviewed items in non-shuffle modes', () => {
    const reviewed = new Set(['newest-medium-photo', 'middle-huge-icloud-video']);
    for (const mode of ['newest', 'oldest', 'largest', 'smallest'] as const) {
      const deck = buildSwipeDeck({
        allAssets: SAMPLE_ASSETS,
        sortMode: mode,
        mediaFilter: 'all',
        reviewedIds: reviewed,
        pendingDeleteIds: new Set(),
        sessionShownIds: new Set(),
        shuffleSeed: 42,
      });
      const ids = deck.map((a) => a.id);
      expect(ids).not.toContain('newest-medium-photo');
      expect(ids).not.toContain('middle-huge-icloud-video');
      expect(ids).toHaveLength(2);
    }
  });

  it('includes previously reviewed items in complete shuffle mode', () => {
    const reviewed = new Set(['newest-medium-photo', 'middle-huge-icloud-video']);
    const deck = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: reviewed,
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 12345,
    });
    expect(deck).toHaveLength(4);
    expect(deck.map((a) => a.id)).toContain('newest-medium-photo');
    expect(deck.map((a) => a.id)).toContain('middle-huge-icloud-video');
  });

  it('never shows items staged for deletion even in shuffle mode', () => {
    const deck = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(['middle-huge-icloud-video']),
      sessionShownIds: new Set(),
      shuffleSeed: 12345,
    });
    expect(deck.map((a) => a.id)).not.toContain('middle-huge-icloud-video');
    expect(deck).toHaveLength(3);
  });

  it('keeps shuffle order stable across swipes and puts undone card back on top', () => {
    const initial = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 987654,
    });
    const firstId = initial[0].id;
    const secondId = initial[1].id;

    // Swipe first card
    const afterFirstSwipe = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set([firstId]),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set([firstId]),
      shuffleSeed: 987654,
    });
    expect(afterFirstSwipe[0].id).toBe(secondId);

    // Swipe second card
    const afterSecondSwipe = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set([firstId]),
      pendingDeleteIds: new Set([secondId]),
      sessionShownIds: new Set([firstId, secondId]),
      shuffleSeed: 987654,
    });
    expect(afterSecondSwipe).toHaveLength(2);

    // Undo second card -> MUST return to index 0!
    const afterUndoSecond = buildSwipeDeck({
      allAssets: SAMPLE_ASSETS,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set([firstId]),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set([firstId]),
      shuffleSeed: 987654,
    });
    expect(afterUndoSecond[0].id).toBe(secondId);
  });

  it('shuffles 10,000 items deterministically and rapidly without dropping or duplicating IDs', () => {
    const largeLibrary: MediaAsset[] = Array.from({ length: 10_000 }, (_, i) =>
      makeAsset({
        id: `ph://ASSET-${i.toString(16).padStart(8, '0')}/L0/001`,
        creationTime: 1_700_000_000_000 + i * 1000,
      })
    );

    const start = Date.now();
    const firstPass = buildSwipeDeck({
      allAssets: largeLibrary,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 20261206,
    });
    const elapsedMs = Date.now() - start;

    const secondPass = buildSwipeDeck({
      allAssets: largeLibrary,
      sortMode: 'shuffle',
      mediaFilter: 'all',
      reviewedIds: new Set(),
      pendingDeleteIds: new Set(),
      sessionShownIds: new Set(),
      shuffleSeed: 20261206,
    });

    expect(firstPass).toHaveLength(10_000);
    expect(new Set(firstPass.map((a) => a.id)).size).toBe(10_000);
    expect(firstPass.slice(0, 25).map((a) => a.id)).toEqual(
      secondPass.slice(0, 25).map((a) => a.id)
    );
    // Ensure it actually shuffled (not sequential) and ran fast (< 500ms even on slow CI)
    expect(firstPass[0].id).not.toBe(largeLibrary[0].id);
    expect(elapsedMs).toBeLessThan(500);
  });
});

describe('matchesMediaFilter', () => {
  it('filters photos, videos, screenshots, and iCloud media accurately', () => {
    expect(SAMPLE_ASSETS.filter((a) => matchesMediaFilter(a, 'videos')).map((a) => a.id)).toEqual([
      'middle-huge-icloud-video',
    ]);
    expect(
      SAMPLE_ASSETS.filter((a) => matchesMediaFilter(a, 'screenshots')).map((a) => a.id)
    ).toEqual(['oldest-small-screenshot']);
    expect(SAMPLE_ASSETS.filter((a) => matchesMediaFilter(a, 'icloud')).map((a) => a.id)).toEqual([
      'middle-huge-icloud-video',
      'icloud-photo',
    ]);
    expect(SAMPLE_ASSETS.filter((a) => matchesMediaFilter(a, 'photos'))).toHaveLength(3);
  });
});
