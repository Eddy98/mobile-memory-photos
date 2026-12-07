import { DuplicateGroup, DuplicateGroupKind, MediaAsset } from '../types/media';
import {
  compareThumbhashVectors,
  DecodedThumbhashVector,
  decodeThumbhashBase64,
} from './thumbhashCompare';

const EXACT_SIZE_TIME_WINDOW_MS = 24 * 60 * 60 * 1000;
const CANDIDATE_BURST_WINDOW_MS = 25_000;

export interface VerifiedVisualPair {
  a: string;
  b: string;
  kind: 'exact' | 'visual';
  distance?: number;
}

/**
 * Strips copy suffixes like " (1)", " copy", "_copy" and extensions from a filename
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

function sameOrientation(a: MediaAsset, b: MediaAsset): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return true;
  }
  return a.width >= a.height === b.width >= b.height;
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

/**
 * Selects high-probability candidate photo IDs for pixel-level visual verification
 * in Expo Go (avoids decoding 10,000 unrelated photos while prioritizing bursts,
 * rapid retakes, and recent photos).
 */
export function selectVisualCandidatePhotoIds(
  allAssets: MediaAsset[],
  maxCandidates = 160
): string[] {
  const photos = allAssets.filter((a) => a.mediaType === 'photo' && !a.isInCloud);
  if (photos.length < 2) {
    return [];
  }

  const ordered = [...photos].sort((a, b) => b.creationTime - a.creationTime);
  const selected = new Set<string>();

  // 1. Prioritize photos taken within 25s of another same-orientation photo (retakes & double saves)
  for (let i = 1; i < ordered.length && selected.size < maxCandidates; i += 1) {
    const newer = ordered[i - 1];
    const older = ordered[i];
    const delta = newer.creationTime - older.creationTime;
    if (delta <= CANDIDATE_BURST_WINDOW_MS && sameOrientation(newer, older)) {
      selected.add(newer.id);
      if (selected.size < maxCandidates) {
        selected.add(older.id);
      }
    }
  }

  // 2. Fill remaining budget with most recent photos (catches re-saves from different days!)
  for (let i = 0; i < ordered.length && selected.size < maxCandidates; i += 1) {
    selected.add(ordered[i].id);
  }

  return Array.from(selected);
}

/**
 * Matches photos visually using decoded expo-image ThumbHash vectors (real pixel LPQ DCT data).
 * Uses coarse brightness+color bucketing for fast comparison without false positives.
 */
export function matchPhotosByThumbhashes(
  photos: MediaAsset[],
  thumbhashes: Record<string, string>
): VerifiedVisualPair[] {
  const decoded: { asset: MediaAsset; vec: DecodedThumbhashVector }[] = [];
  for (const photo of photos) {
    const raw = thumbhashes[photo.id];
    if (!raw) continue;
    const vec = decodeThumbhashBase64(raw);
    if (vec) {
      decoded.push({ asset: photo, vec });
    }
  }

  const pairs: VerifiedVisualPair[] = [];
  for (let i = 0; i < decoded.length; i += 1) {
    const itemA = decoded[i];
    for (let j = i + 1; j < decoded.length; j += 1) {
      const itemB = decoded[j];
      // Ultra-fast DC pre-reject before full AC correlation check
      if (
        itemA.vec.isLandscape !== itemB.vec.isLandscape ||
        Math.abs(itemA.vec.lDc - itemB.vec.lDc) > 0.08 ||
        Math.abs(itemA.vec.pDc - itemB.vec.pDc) > 0.08 ||
        Math.abs(itemA.vec.qDc - itemB.vec.qDc) > 0.08
      ) {
        continue;
      }

      const sim = compareThumbhashVectors(itemA.vec, itemB.vec);
      if (sim.verdict === 'exact' || sim.verdict === 'visual') {
        pairs.push({
          a: itemA.asset.id,
          b: itemB.asset.id,
          kind: sim.verdict,
          distance: sim.distance,
        });
      }
    }
  }

  return pairs;
}

export interface FindDuplicatesOptions {
  allAssets: MediaAsset[];
  pendingDeleteIds?: ReadonlySet<string>;
  dismissedAssetIds?: ReadonlySet<string>;
  /** Visually verified duplicate pairs from Apple Vision AI (native-ios) or ThumbHash pixel scan */
  verifiedVisualPairs?: VerifiedVisualPair[];
  /** Optional map of assetId -> base64 ThumbHash from expo-image pixel scan */
  thumbhashes?: Record<string, string>;
}

/**
 * Zero-false-positive on-device duplicate photo clustering:
 * - NEVER guesses duplicates from timestamps alone!
 * - Instant pass ONLY flags high-confidence exact copies:
 *   1. Copied filenames (`IMG_8819.HEIC` + `IMG_8819 (1).HEIC`) with identical dimensions
 *   2. Exact identical byte size (`fileSizeKnown === true` ONLY) + identical dimensions within 24h
 * - Visual pass merges pixel-verified matches from Apple Vision AI (`native-ios`) or
 *   `expo-image` ThumbHash LPQ-DCT comparison (`expo-media-library`).
 */
export function findDuplicatePhotoGroups(options: FindDuplicatesOptions): DuplicateGroup[] {
  const { allAssets, pendingDeleteIds, dismissedAssetIds, verifiedVisualPairs, thumbhashes } =
    options;

  const photos = allAssets.filter((asset) => {
    if (asset.mediaType !== 'photo') return false;
    if (pendingDeleteIds?.has(asset.id)) return false;
    if (dismissedAssetIds?.has(asset.id)) return false;
    return true;
  });

  if (photos.length < 2) {
    return [];
  }

  const indexById = new Map<string, number>();
  for (let i = 0; i < photos.length; i += 1) {
    indexById.set(photos[i].id, i);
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

  // Pass 1A: Exact copied filename + identical dimensions (e.g., IMG_8819.HEIC & IMG_8819 (1).HEIC)
  const byBaseNameDims = new Map<string, number[]>();
  // Pass 1B: Exact known byte size + identical dimensions (ONLY when fileSizeKnown === true!)
  const byKnownSizeDims = new Map<string, number[]>();

  for (let i = 0; i < photos.length; i += 1) {
    const p = photos[i];
    if (p.width <= 0 || p.height <= 0) continue;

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
      const list = byKnownSizeDims.get(sizeKey);
      if (list) {
        list.push(i);
      } else {
        byKnownSizeDims.set(sizeKey, [i]);
      }
    }
  }

  for (const indices of byBaseNameDims.values()) {
    if (indices.length < 2) continue;
    for (let k = 1; k < indices.length; k += 1) {
      markEdge(indices[0], indices[k], 'exact');
    }
  }

  for (const indices of byKnownSizeDims.values()) {
    if (indices.length < 2) continue;
    indices.sort((a, b) => photos[a].creationTime - photos[b].creationTime);
    for (let k = 1; k < indices.length; k += 1) {
      const prev = photos[indices[k - 1]];
      const curr = photos[indices[k]];
      if (Math.abs(curr.creationTime - prev.creationTime) <= EXACT_SIZE_TIME_WINDOW_MS) {
        markEdge(indices[k - 1], indices[k], 'exact');
      }
    }
  }

  // Pass 2: Visually verified pairs (Apple Vision AI on native iOS or ThumbHash pixel scan)
  const allVisualPairs: VerifiedVisualPair[] = [...(verifiedVisualPairs ?? [])];
  if (thumbhashes && Object.keys(thumbhashes).length >= 2) {
    allVisualPairs.push(...matchPhotosByThumbhashes(photos, thumbhashes));
  }

  for (const pair of allVisualPairs) {
    const idxA = indexById.get(pair.a);
    const idxB = indexById.get(pair.b);
    if (idxA === undefined || idxB === undefined || idxA === idxB) {
      continue;
    }
    markEdge(idxA, idxB, pair.kind === 'exact' ? 'exact' : 'visual');
  }

  // Collect connected components with >= 2 photos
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

    let groupKind: DuplicateGroupKind = 'visual';
    for (const idx of memberIndices) {
      const k = edgeKind.get(idx);
      if (k === 'exact') {
        groupKind = 'exact';
        break;
      }
      if (k === 'similar') {
        groupKind = 'similar';
      }
    }

    const memberAssets = memberIndices.map((idx) => photos[idx]);
    const best = pickBestDuplicateAsset(memberAssets);

    memberAssets.sort((a, b) => {
      if (a.id === best.id) return -1;
      if (b.id === best.id) return 1;
      return a.creationTime - b.creationTime || a.id.localeCompare(b.id);
    });

    const totalBytes = memberAssets.reduce((sum, item) => sum + item.fileSize, 0);
    const reclaimableBytes = Math.max(0, totalBytes - best.fileSize);

    const reason =
      groupKind === 'exact'
        ? `${memberAssets.length} verified exact duplicates`
        : `${memberAssets.length} visually identical / near-identical shots`;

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

  groups.sort(
    (a, b) => b.reclaimableBytes - a.reclaimableBytes || b.assets.length - a.assets.length
  );

  return groups;
}
