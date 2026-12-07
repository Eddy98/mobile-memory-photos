import { MediaAsset } from '../../types/media';
import {
  findDuplicatePhotoGroups,
  matchPhotosByThumbhashes,
  normalizeDuplicateBaseName,
  pickBestDuplicateAsset,
  selectVisualCandidatePhotoIds,
} from '../duplicateDetection';
import { compareThumbhashVectors, decodeThumbhashBase64 } from '../thumbhashCompare';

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

// Helper to build synthetic valid 21-byte base64 ThumbHash strings with controllable LPQ DC + AC
function makeSyntheticThumbhash(opts: {
  lDc: number; // 0..63
  pDc: number; // 0..63 (32 = neutral)
  qDc: number; // 0..63 (32 = neutral)
  lScale?: number; // 0..31
  pScale?: number; // 0..63
  qScale?: number; // 0..63
  isLandscape?: boolean;
  acNibbles?: number[]; // 0..15
}): string {
  const bytes = new Uint8Array(21);
  const lScale = opts.lScale ?? 18;
  const pScale = opts.pScale ?? 20;
  const qScale = opts.qScale ?? 20;
  const isLandscape = opts.isLandscape ?? true;

  const header24 =
    (opts.lDc & 63) |
    ((opts.pDc & 63) << 6) |
    ((opts.qDc & 63) << 12) |
    ((lScale & 31) << 18);
  const header16 =
    (5 & 7) | ((pScale & 63) << 3) | ((qScale & 63) << 9) | ((isLandscape ? 1 : 0) << 15);

  bytes[0] = header24 & 0xff;
  bytes[1] = (header24 >> 8) & 0xff;
  bytes[2] = (header24 >> 16) & 0xff;
  bytes[3] = header16 & 0xff;
  bytes[4] = (header16 >> 8) & 0xff;

  const nibbles = opts.acNibbles ?? Array(32).fill(7);
  for (let i = 0; i < Math.min(nibbles.length, 32); i += 1) {
    const byteIdx = 5 + (i >> 1);
    const val = nibbles[i] & 15;
    if ((i & 1) === 0) {
      bytes[byteIdx] |= val;
    } else {
      bytes[byteIdx] |= val << 4;
    }
  }

  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += chars[(triple >> 18) & 63];
    out += chars[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? chars[triple & 63] : '=';
  }
  return out;
}

describe('duplicateDetection (zero false positives)', () => {
  it('normalizes copy filenames cleanly', () => {
    expect(normalizeDuplicateBaseName('IMG_8819.HEIC')).toBe('img_8819');
    expect(normalizeDuplicateBaseName('IMG_8819 (1).HEIC')).toBe('img_8819');
    expect(normalizeDuplicateBaseName('IMG_8819 copy.jpg')).toBe('img_8819');
  });

  it('NEVER falsely groups unrelated photos just because timestamps are 1-3 seconds apart', () => {
    const t0 = 1_710_000_000_000;
    const unrelatedShots = [
      makePhoto({
        id: 'u1',
        filename: 'IMG_1001.HEIC',
        creationTime: t0,
        fileSize: 4_100_000,
        fileSizeKnown: false, // Expo Go mode
      }),
      makePhoto({
        id: 'u2',
        filename: 'IMG_1002.HEIC',
        creationTime: t0 + 1200,
        fileSize: 4_100_000,
        fileSizeKnown: false,
      }),
      makePhoto({
        id: 'u3',
        filename: 'IMG_1003.HEIC',
        creationTime: t0 + 2500,
        fileSize: 4_100_000,
        fileSizeKnown: false,
      }),
    ];

    const groups = findDuplicatePhotoGroups({ allAssets: unrelatedShots });
    expect(groups).toHaveLength(0);
  });

  it('detects true exact duplicate copies by copied filename + dimensions or exact known byte size', () => {
    const a = makePhoto({
      id: 'p1',
      filename: 'IMG_5000.HEIC',
      fileSize: 6_000_123,
      fileSizeKnown: true,
      isFavorite: true,
      creationTime: 1_700_000_000_000,
    });
    const b = makePhoto({
      id: 'p2',
      filename: 'IMG_5000 (1).HEIC',
      fileSize: 6_000_123,
      fileSizeKnown: true,
      isFavorite: false,
      creationTime: 1_700_000_500_000,
    });
    const unrelated = makePhoto({
      id: 'p3',
      filename: 'IMG_9999.HEIC',
      fileSize: 2_300_000,
      fileSizeKnown: true,
      creationTime: 1_700_000_001_000,
    });

    const groups = findDuplicatePhotoGroups({ allAssets: [a, b, unrelated] });
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('exact');
    expect(groups[0].bestAssetId).toBe('p1');
    expect(groups[0].assets.map((x) => x.id)).toEqual(['p1', 'p2']);
  });

  it('matches visually identical ThumbHashes and strictly rejects different scenes/colors', () => {
    const sunsetHash = makeSyntheticThumbhash({
      lDc: 42,
      pDc: 48,
      qDc: 50,
      acNibbles: [12, 11, 3, 2, 13, 10, 4, 2, 11, 9, 5, 3, 12, 10, 4, 3],
    });
    const sunsetCopyHash = makeSyntheticThumbhash({
      lDc: 42,
      pDc: 48,
      qDc: 49,
      acNibbles: [12, 11, 3, 2, 13, 10, 4, 2, 11, 9, 5, 3, 12, 10, 4, 3],
    });
    const blueOceanHash = makeSyntheticThumbhash({
      lDc: 24,
      pDc: 14,
      qDc: 20,
      acNibbles: [2, 3, 13, 14, 1, 4, 12, 14, 3, 5, 11, 13, 2, 4, 12, 13],
    });

    const vSunset = decodeThumbhashBase64(sunsetHash)!;
    const vCopy = decodeThumbhashBase64(sunsetCopyHash)!;
    const vOcean = decodeThumbhashBase64(blueOceanHash)!;

    expect(compareThumbhashVectors(vSunset, vCopy).verdict).toBe('exact');
    expect(compareThumbhashVectors(vSunset, vOcean).verdict).toBe('different');

    const p1 = makePhoto({ id: 'sun1', filename: 'IMG_1.HEIC', fileSize: 5_000_000 });
    const p2 = makePhoto({ id: 'sun2', filename: 'IMG_2.HEIC', fileSize: 4_800_000 });
    const p3 = makePhoto({ id: 'sea1', filename: 'IMG_3.HEIC', fileSize: 5_100_000 });

    const pairs = matchPhotosByThumbhashes([p1, p2, p3], {
      sun1: sunsetHash,
      sun2: sunsetCopyHash,
      sea1: blueOceanHash,
    });
    expect(pairs).toHaveLength(1);
    expect(pairs[0].a).toBe('sun1');
    expect(pairs[0].b).toBe('sun2');

    const groups = findDuplicatePhotoGroups({
      allAssets: [p1, p2, p3],
      thumbhashes: {
        sun1: sunsetHash,
        sun2: sunsetCopyHash,
        sea1: blueOceanHash,
      },
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].assets.map((a) => a.id)).toEqual(['sun1', 'sun2']);
  });

  it('clusters Apple Vision verified visual pairs across different dates and picks highest-res Best', () => {
    const original = makePhoto({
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
      allAssets: [original, reSavedWeeksLater],
      verifiedVisualPairs: [{ a: 'v1', b: 'v2', kind: 'visual', distance: 5.2 }],
    });

    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('visual');
    expect(groups[0].bestAssetId).toBe('v1');
  });

  it('excludes pending-delete and dismissed assets cleanly', () => {
    const a = makePhoto({ id: 'd1', filename: 'IMG_1.HEIC', fileSize: 5_000_000 });
    const b = makePhoto({ id: 'd2', filename: 'IMG_1 (1).HEIC', fileSize: 5_000_000 });

    expect(
      findDuplicatePhotoGroups({ allAssets: [a, b], pendingDeleteIds: new Set(['d2']) })
    ).toHaveLength(0);
    expect(
      findDuplicatePhotoGroups({ allAssets: [a, b], dismissedAssetIds: new Set(['d1']) })
    ).toHaveLength(0);
  });

  it('ranks favorite > higher resolution > larger size in pickBestDuplicateAsset', () => {
    const lowResFav = makePhoto({ id: 'fav', width: 1000, height: 1000, isFavorite: true });
    const hiRes = makePhoto({ id: 'hires', width: 4032, height: 3024, isFavorite: false });
    expect(pickBestDuplicateAsset([hiRes, lowResFav]).id).toBe('fav');

    const bigger = makePhoto({ id: 'big', width: 4032, height: 3024, fileSize: 8_000_000 });
    const smaller = makePhoto({ id: 'small', width: 4032, height: 3024, fileSize: 3_000_000 });
    expect(pickBestDuplicateAsset([smaller, bigger]).id).toBe('big');
  });

  it('prioritizes close-timestamp candidate photos cleanly within maxCandidates budget', () => {
    const t0 = 1_720_000_000_000;
    const photos = [
      makePhoto({ id: 'old-pair-1', creationTime: t0 - 10_000_000 }),
      makePhoto({ id: 'old-pair-2', creationTime: t0 - 10_000_000 + 3000 }),
      makePhoto({ id: 'recent-solo', creationTime: t0 }),
    ];
    const selected = selectVisualCandidatePhotoIds(photos, 2);
    expect(selected).toHaveLength(2);
    expect(selected).toContain('old-pair-1');
    expect(selected).toContain('old-pair-2');
  });
});
