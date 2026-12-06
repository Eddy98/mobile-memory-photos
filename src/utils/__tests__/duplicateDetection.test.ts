import { MediaAsset } from '../../types/media';
import {
  findDuplicatePhotoGroups,
  hammingDistanceHex64,
  normalizeDuplicateBaseName,
  pickBestDuplicateAsset,
} from '../duplicateDetection';

function makePhoto(overrides: Partial<MediaAsset> & { id: string }): MediaAsset {
  return {
    uri: `ph://${overrides.id}`,
    filename: `${overrides.id}.HEIC`,
    mediaType: 'photo',
    subtypes: [],
    width: 4032,
    height: 3024,
    creationTime: 1_700_000_000_000,
    modificationTime: 1_700_000_000_000,
    duration: 0,
    fileSize: 4_000_000,
    fileSizeKnown: true,
    isInCloud: false,
    isFavorite: false,
    ...overrides,
  };
}

describe('duplicateDetection', () => {
  it('normalizes copy filenames cleanly', () => {
    expect(normalizeDuplicateBaseName('IMG_8819.HEIC')).toBe('img_8819');
    expect(normalizeDuplicateBaseName('IMG_8819 (1).HEIC')).toBe('img_8819');
    expect(normalizeDuplicateBaseName('IMG_8819 copy.jpg')).toBe('img_8819');
  });

  it('computes accurate 64-bit hex Hamming distance', () => {
    expect(hammingDistanceHex64('0000000000000000', '0000000000000000')).toBe(0);
    expect(hammingDistanceHex64('0000000000000000', '000000000000000f')).toBe(4);
    expect(hammingDistanceHex64('ffffffffffffffff', '0000000000000000')).toBe(64);
  });

  it('detects exact duplicate copies by filename base and size+dimensions', () => {
    const a = makePhoto({
      id: 'p1',
      filename: 'IMG_5000.HEIC',
      fileSize: 6_000_000,
      isFavorite: true,
      creationTime: 1_700_000_000_000,
    });
    const b = makePhoto({
      id: 'p2',
      filename: 'IMG_5000 (1).HEIC',
      fileSize: 6_000_000,
      isFavorite: false,
      creationTime: 1_700_000_500_000,
    });
    const unrelated = makePhoto({
      id: 'p3',
      filename: 'IMG_9999.HEIC',
      fileSize: 2_300_000,
      creationTime: 1_700_999_000_000,
    });

    const groups = findDuplicatePhotoGroups({ allAssets: [a, b, unrelated] });
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('exact');
    expect(groups[0].bestAssetId).toBe('p1');
    expect(groups[0].assets.map((x) => x.id)).toEqual(['p1', 'p2']);
    expect(groups[0].reclaimableBytes).toBe(6_000_000);
    expect(groups[0].totalBytes).toBe(12_000_000);
  });

  it('chains rapid repeated burst shots taken within 4 seconds', () => {
    const t0 = 1_710_000_000_000;
    const shots = [
      makePhoto({ id: 'b1', filename: 'IMG_1001.HEIC', creationTime: t0, fileSize: 4_100_000 }),
      makePhoto({ id: 'b2', filename: 'IMG_1002.HEIC', creationTime: t0 + 1800, fileSize: 4_900_000 }),
      makePhoto({ id: 'b3', filename: 'IMG_1003.HEIC', creationTime: t0 + 3600, fileSize: 4_300_000 }),
      makePhoto({ id: 'later', filename: 'IMG_1004.HEIC', creationTime: t0 + 60_000, fileSize: 4_200_000 }),
    ];

    const groups = findDuplicatePhotoGroups({ allAssets: shots });
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('similar');
    expect(groups[0].assets).toHaveLength(3);
    // Picks b2 as Best because it has the largest file size among equal-resolution shots
    expect(groups[0].bestAssetId).toBe('b2');
  });

  it('clusters visually identical photos taken weeks apart using 64-bit dHashes', () => {
    const oldCopy = makePhoto({
      id: 'v1',
      filename: 'VACATION_A.JPG',
      width: 4032,
      height: 3024,
      fileSize: 5_000_000,
      creationTime: 1_700_000_000_000,
    });
    const reSavedWeeksLater = makePhoto({
      id: 'v2',
      filename: 'WHATSAPP_SAVE.JPG',
      width: 1600,
      height: 1200,
      fileSize: 420_000,
      creationTime: 1_705_000_000_000,
    });

    const groups = findDuplicatePhotoGroups({
      allAssets: [oldCopy, reSavedWeeksLater],
      visualHashes: {
        v1: 'a1b2c3d4e5f60718',
        v2: 'a1b2c3d4e5f60719', // Hamming distance = 1 bit
      },
    });

    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('visual');
    // Picks higher-resolution original (4032x3024) as Best!
    expect(groups[0].bestAssetId).toBe('v1');
  });

  it('excludes pending-delete and dismissed assets from duplicate groups', () => {
    const a = makePhoto({ id: 'd1', filename: 'IMG_1.HEIC', creationTime: 1_700_000_000_000 });
    const b = makePhoto({ id: 'd2', filename: 'IMG_1 (1).HEIC', creationTime: 1_700_000_000_500 });

    const withTrashed = findDuplicatePhotoGroups({
      allAssets: [a, b],
      pendingDeleteIds: new Set(['d2']),
    });
    expect(withTrashed).toHaveLength(0);

    const withDismissed = findDuplicatePhotoGroups({
      allAssets: [a, b],
      dismissedAssetIds: new Set(['d1']),
    });
    expect(withDismissed).toHaveLength(0);
  });

  it('ranks favorite > higher resolution > larger size in pickBestDuplicateAsset', () => {
    const lowResFav = makePhoto({ id: 'fav', width: 1000, height: 1000, isFavorite: true });
    const hiRes = makePhoto({ id: 'hires', width: 4032, height: 3024, isFavorite: false });
    expect(pickBestDuplicateAsset([hiRes, lowResFav]).id).toBe('fav');

    const bigger = makePhoto({ id: 'big', width: 4032, height: 3024, fileSize: 8_000_000 });
    const smaller = makePhoto({ id: 'small', width: 4032, height: 3024, fileSize: 3_000_000 });
    expect(pickBestDuplicateAsset([smaller, bigger]).id).toBe('big');
  });

  it('classifies rapid shots 1.4s apart with different known sizes as similar rather than exact', () => {
    const t0 = 1_720_000_000_000;
    const shots = [
      makePhoto({ id: 'c1', filename: 'IMG_8412.HEIC', creationTime: t0, fileSize: 5_450_000 }),
      makePhoto({ id: 'c2', filename: 'IMG_8413.HEIC', creationTime: t0 + 1400, fileSize: 5_210_000 }),
      makePhoto({ id: 'c3', filename: 'IMG_8414.HEIC', creationTime: t0 + 2900, fileSize: 5_100_000 }),
    ];
    const groups = findDuplicatePhotoGroups({ allAssets: shots });
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('similar');
    expect(groups[0].bestAssetId).toBe('c1');
  });
});
