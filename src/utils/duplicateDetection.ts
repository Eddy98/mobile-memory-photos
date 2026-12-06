import { DuplicateGroup, DuplicateGroupKind, MediaAsset } from '../types/media';

const BURST_WINDOW_MS = 4_000;
const EXACT_TIME_WINDOW_MS = 1_500;
const EXACT_SIZE_TIME_WINDOW_MS = 24 * 60 * 60 * 1000;
const VISUAL_HAMMING_THRESHOLD = 5;

const POPCOUNT_4BIT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Computes Hamming distance between two 16-character (64-bit) hex perceptual hashes.
 */
export function hammingDistanceHex64(hexA: string, hexB: string): number {
  if (hexA.length !== 16 || hexB.length !== 16) {
    return 64;
  }
  let dist = 0;
  for (let i = 0; i < 16; i += 1) {
    const a = parseInt(hexA[i], 16);
    const b = parseInt(hexB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) {
      return 64;
    }
    dist += POPCOUNT_4BIT[a ^ b];
  }
  return dist;
}

/**
 * Strips copy suffixes like " (1)", " copy", "_copy", "-1" and extensions from a filename
 * so `IMG_8819.HEIC` and `IMG_8819 (1).HEIC` normalize to the same base key (`img_8819`).
 */
export function normalizeDuplicateBaseName(filename: string): string {
  const withoutExt = filename.replace(/\.[a-zA-Z0-9]+$/, '').trim().toLowerCase();
  const stripped = withoutExt
    .replace(/\s*\(\d+\)$/, '')
    .replace(/[\s_-]+copy(\s*\d+)?$/, '')
    .trim();
  return stripped;
}

function dimensionsMatchNearly(a: MediaAsset, b: MediaAsset, toleranceRatio = 0.04): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  const wDiff = Math.abs(a.width - b.width) / Math.max(a.width, b.width);
  const hDiff = Math.abs(a.height - b.height) / Math.max(a.height, b.height);
  return wDiff <= toleranceRatio && hDiff <= toleranceRatio;
}

function sameOrientation(a: MediaAsset, b: MediaAsset): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return true;
  }
  const aLandscape = a.width >= a.height;
  const bLandscape = b.width >= b.height;
  return aLandscape === bLandscape;
}

/**
 * Picks the recommended "Best" photo to keep in a duplicate set:
 * 1. Favorited in Apple Photos
 * 2. Highest pixel resolution (keeps original over compressed/resized copy)
 * 3. Largest file size (higher quality / less compression)
 * 4. Stored locally on device over iCloud-only
 * 5. Earliest capture time (the original capture)
 */
export function pickBestDuplicateAsset(assets: MediaAsset[]): MediaAsset {
  return [...assets].sort((a, b) => {
    if (a.isFavorite !== b.isFavorite) {
      return a.isFavorite ? -1 : 1;
    }
    const pixelsA = a.width * a.height;
    const pixelsB = b.width * b.height;
    if (pixelsA !== pixelsB) {
      return pixelsB - pixelsA;
    }
    if (a.fileSize !== b.fileSize) {
      return b.fileSize - a.fileSize;
    }
    if (a.isInCloud !== b.isInCloud) {
      return a.isInCloud ? 1 : -1;
    }
    return a.creationTime - b.creationTime || a.id.localeCompare(b.id);
  })[0];
}

class UnionFind {
  private parent: Int32Array;
  private rank: Uint8Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    this.rank = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) {
      this.parent[i] = i;
    }
  }

  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent[curr];
      this.parent[curr] = root;
      curr = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
    } else if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
    } else {
      this.parent[rb] = ra;
      this.rank[ra] += 1;
    }
  }
}

export interface FindDuplicatesOptions {
  allAssets: MediaAsset[];
  pendingDeleteIds?: ReadonlySet<string>;
  dismissedAssetIds?: ReadonlySet<string>;
  /** Optional map of assetId -> 16-char 64-bit dHash hex computed natively on iOS */
  visualHashes?: Record<string, string>;
}

/**
 * Fast, 100% on-device duplicate & repeated-shot clustering:
 * - Exact copies (copied filename / exact size+dimensions / identical capture second)
 * - Rapid repeated shots / bursts (same dimensions captured <= 4s apart)
 * - Visual matches (optional 64-bit perceptual dHash Hamming distance <= 5 via 4-band LSH)
 *
 * Returns non-overlapping DuplicateGroups sorted by highest reclaimable storage first.
 */
export function findDuplicatePhotoGroups(options: FindDuplicatesOptions): DuplicateGroup[] {
  const { allAssets, pendingDeleteIds, dismissedAssetIds, visualHashes } = options;

  const photos = allAssets.filter((asset) => {
    if (asset.mediaType !== 'photo') return false;
    if (pendingDeleteIds?.has(asset.id)) return false;
    if (dismissedAssetIds?.has(asset.id)) return false;
    return true;
  });

  if (photos.length < 2) {
    return [];
  }

  const uf = new UnionFind(photos.length);
  const edgeKind = new Map<number, DuplicateGroupKind>();

  const markEdge = (i: number, j: number, kind: DuplicateGroupKind) => {
    uf.union(i, j);
    const prevI = edgeKind.get(i);
    const prevJ = edgeKind.get(j);
    const priority = (k?: DuplicateGroupKind) =>
      k === 'exact' ? 3 : k === 'visual' ? 2 : k === 'similar' ? 1 : 0;
    const best =
      priority(kind) >= Math.max(priority(prevI), priority(prevJ))
        ? kind
        : priority(prevI) >= priority(prevJ)
          ? prevI!
          : prevJ!;
    edgeKind.set(i, best);
    edgeKind.set(j, best);
  };

  // Pass 1A: Exact filename-base + exact dimensions (e.g., IMG_8819.HEIC & IMG_8819 (1).HEIC)
  const byBaseNameDims = new Map<string, number[]>();
  // Pass 1B: Exact fileSize + exact dimensions (when fileSizeKnown === true)
  const bySizeDims = new Map<string, number[]>();

  for (let i = 0; i < photos.length; i += 1) {
    const p = photos[i];
    if (p.width > 0 && p.height > 0) {
      const base = normalizeDuplicateBaseName(p.filename);
      if (base.length >= 4 && !base.startsWith('media_')) {
        const key = `${base}|${p.width}x${p.height}`;
        const list = byBaseNameDims.get(key);
        if (list) {
          list.push(i);
        } else {
          byBaseNameDims.set(key, [i]);
        }
      }

      if (p.fileSizeKnown && p.fileSize > 0) {
        const sizeKey = `${p.fileSize}|${p.width}x${p.height}`;
        const list = bySizeDims.get(sizeKey);
        if (list) {
          list.push(i);
        } else {
          bySizeDims.set(sizeKey, [i]);
        }
      }
    }
  }

  for (const indices of byBaseNameDims.values()) {
    if (indices.length < 2) continue;
    for (let k = 1; k < indices.length; k += 1) {
      markEdge(indices[0], indices[k], 'exact');
    }
  }

  for (const indices of bySizeDims.values()) {
    if (indices.length < 2) continue;
    // Sort by creationTime so identical-size copies within 24h cluster cleanly
    indices.sort((a, b) => photos[a].creationTime - photos[b].creationTime);
    for (let k = 1; k < indices.length; k += 1) {
      const prev = photos[indices[k - 1]];
      const curr = photos[indices[k]];
      if (Math.abs(curr.creationTime - prev.creationTime) <= EXACT_SIZE_TIME_WINDOW_MS) {
        markEdge(indices[k - 1], indices[k], 'exact');
      }
    }
  }

  // Pass 2: Chronological exact-timestamp duplicates & rapid repeated burst retakes
  const timeOrder = photos.map((_, idx) => idx);
  timeOrder.sort(
    (a, b) =>
      photos[a].creationTime - photos[b].creationTime ||
      photos[a].id.localeCompare(photos[b].id)
  );

  for (let pos = 1; pos < timeOrder.length; pos += 1) {
    const idxPrev = timeOrder[pos - 1];
    const idxCurr = timeOrder[pos];
    const prev = photos[idxPrev];
    const curr = photos[idxCurr];
    const deltaMs = curr.creationTime - prev.creationTime;

    if (deltaMs > BURST_WINDOW_MS) {
      continue;
    }

    const bothScreenshots =
      prev.subtypes.includes('screenshot') && curr.subtypes.includes('screenshot');
    const exactDims = prev.width > 0 && prev.width === curr.width && prev.height === curr.height;
    const sameKnownSize =
      prev.fileSizeKnown && curr.fileSizeKnown && prev.fileSize === curr.fileSize;
    const isExactTimestampCopy =
      exactDims &&
      !bothScreenshots &&
      (sameKnownSize
        ? deltaMs <= EXACT_TIME_WINDOW_MS
        : !prev.fileSizeKnown && !curr.fileSizeKnown && deltaMs <= 250);

    if (isExactTimestampCopy) {
      markEdge(idxPrev, idxCurr, 'exact');
    } else if (!bothScreenshots && dimensionsMatchNearly(prev, curr)) {
      markEdge(idxPrev, idxCurr, 'similar');
    }
  }

  // Pass 3: Optional visual perceptual dHash clustering (4-band 16-bit LSH -> O(N) fast lookup!)
  if (visualHashes) {
    const bands: Map<string, number[]>[] = [new Map(), new Map(), new Map(), new Map()];
    const validHashIndices: number[] = [];

    for (let i = 0; i < photos.length; i += 1) {
      const h = visualHashes[photos[i].id];
      if (!h || h.length !== 16) continue;
      validHashIndices.push(i);
      for (let b = 0; b < 4; b += 1) {
        const slice = h.slice(b * 4, b * 4 + 4);
        const bucket = bands[b].get(slice);
        if (bucket) {
          bucket.push(i);
        } else {
          bands[b].set(slice, [i]);
        }
      }
    }

    for (const i of validHashIndices) {
      const hashI = visualHashes[photos[i].id];
      const candidates = new Set<number>();
      for (let b = 0; b < 4; b += 1) {
        const slice = hashI.slice(b * 4, b * 4 + 4);
        const bucket = bands[b].get(slice);
        if (!bucket || bucket.length > 64) continue;
        for (const j of bucket) {
          if (j > i) {
            candidates.add(j);
          }
        }
      }

      for (const j of candidates) {
        if (!sameOrientation(photos[i], photos[j])) continue;
        const dist = hammingDistanceHex64(hashI, visualHashes[photos[j].id]);
        if (dist <= VISUAL_HAMMING_THRESHOLD) {
          markEdge(i, j, dist === 0 ? 'exact' : 'visual');
        }
      }
    }
  }

  // Collect connected components with >= 2 assets
  const clusters = new Map<number, number[]>();
  for (let i = 0; i < photos.length; i += 1) {
    const root = uf.find(i);
    const list = clusters.get(root);
    if (list) {
      list.push(i);
    } else {
      clusters.set(root, [i]);
    }
  }

  const groups: DuplicateGroup[] = [];

  for (const memberIndices of clusters.values()) {
    if (memberIndices.length < 2) continue;

    let groupKind: DuplicateGroupKind = 'similar';
    for (const idx of memberIndices) {
      const k = edgeKind.get(idx);
      if (k === 'exact') {
        groupKind = 'exact';
        break;
      }
      if (k === 'visual') {
        groupKind = 'visual';
      }
    }

    const memberAssets = memberIndices.map((idx) => photos[idx]);
    const best = pickBestDuplicateAsset(memberAssets);

    // Order assets with Best first, then chronological
    memberAssets.sort((a, b) => {
      if (a.id === best.id) return -1;
      if (b.id === best.id) return 1;
      return a.creationTime - b.creationTime || a.id.localeCompare(b.id);
    });

    const totalBytes = memberAssets.reduce((sum, item) => sum + item.fileSize, 0);
    const reclaimableBytes = Math.max(0, totalBytes - best.fileSize);

    const reason =
      groupKind === 'exact'
        ? `${memberAssets.length} exact copies`
        : groupKind === 'visual'
          ? `${memberAssets.length} visually identical photos`
          : `${memberAssets.length} rapid repeated shots`;

    groups.push({
      id: `dup_${best.id}`,
      kind: groupKind,
      reason,
      assets: memberAssets,
      bestAssetId: best.id,
      reclaimableBytes,
      totalBytes,
    });
  }

  // Largest reclaimable space first
  groups.sort(
    (a, b) => b.reclaimableBytes - a.reclaimableBytes || b.assets.length - a.assets.length
  );

  return groups;
}
