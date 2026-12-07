/**
 * Pure-TypeScript ThumbHash perceptual vector decoder & visual similarity comparator.
 * Matches Evan Wallace's exact ThumbHash binary layout (used natively by expo-image's
 * `Image.generateThumbhashAsync`).
 *
 * By Parseval's Theorem, comparing decoded (L, P, Q) DC + AC DCT coefficients directly
 * measures perceptual luminance + full-color structural similarity between two photos in ~2µs
 * without needing to reconstruct pixel buffers.
 */

export interface DecodedThumbhashVector {
  lx: number;
  ly: number;
  isLandscape: boolean;
  lDc: number;
  pDc: number;
  qDc: number;
  lAc: number[];
  pAc: number[];
  qAc: number[];
}

export interface VisualSimilarityScore {
  /** Combined perceptual distance (0 = identical; < 0.04 = exact copy; < 0.11 = very similar) */
  distance: number;
  /** Average color + brightness distance */
  dcDiff: number;
  /** Pearson correlation of 2D spatial luminance layout (-1 to 1; > 0.88 = same layout) */
  lumaCorrelation: number;
  /** Classification verdict: 'exact' | 'visual' | 'different' */
  verdict: 'exact' | 'visual' | 'different';
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64ToBytes(b64: string): Uint8Array | null {
  const clean = b64.replace(/[\r\n\s=]+/g, '');
  if (clean.length < 7) {
    return null;
  }
  const byteLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(byteLen);
  let outIdx = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i]);
    const c1 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c2 = i + 2 < clean.length ? BASE64_CHARS.indexOf(clean[i + 2]) : 0;
    const c3 = i + 3 < clean.length ? BASE64_CHARS.indexOf(clean[i + 3]) : 0;
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      return null;
    }
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIdx < byteLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

/**
 * Decodes a base64 ThumbHash string into its LPQ DCT frequency coefficients.
 */
export function decodeThumbhashBase64(b64: string): DecodedThumbhashVector | null {
  const hash = base64ToBytes(b64);
  if (!hash || hash.length < 6) {
    return null;
  }

  const header24 = hash[0] | (hash[1] << 8) | (hash[2] << 16);
  const header16 = hash[3] | (hash[4] << 8);

  const lDc = (header24 & 63) / 63;
  const pDc = ((header24 >> 6) & 63) / 31.5 - 1;
  const qDc = ((header24 >> 12) & 63) / 31.5 - 1;
  const lScale = ((header24 >> 18) & 31) / 31;
  const hasAlpha = (header24 >> 23) !== 0;

  const pScale = ((header16 >> 3) & 63) / 63;
  const qScale = ((header16 >> 9) & 63) / 63;
  const isLandscape = (header16 >> 15) !== 0;

  const lx = Math.max(3, isLandscape ? (hasAlpha ? 5 : 7) : header16 & 7);
  const ly = Math.max(3, isLandscape ? header16 & 7 : hasAlpha ? 5 : 7);

  const acStart = hasAlpha ? 6 : 5;
  let acIndex = 0;

  const decodeChannel = (nx: number, ny: number, scale: number): number[] => {
    const ac: number[] = [];
    for (let cy = 0; cy < ny; cy += 1) {
      for (let cx = cy > 0 ? 0 : 1; cx * ny < nx * (ny - cy); cx += 1) {
        const byteIdx = acStart + (acIndex >> 1);
        const nibble = byteIdx < hash.length ? (hash[byteIdx] >> ((acIndex & 1) << 2)) & 15 : 7;
        ac.push((nibble / 7.5 - 1) * scale);
        acIndex += 1;
      }
    }
    return ac;
  };

  const lAc = decodeChannel(lx, ly, lScale);
  const pAc = decodeChannel(3, 3, pScale * 1.25);
  const qAc = decodeChannel(3, 3, qScale * 1.25);

  return { lx, ly, isLandscape, lDc, pDc, qDc, lAc, pAc, qAc };
}

/**
 * Compares two decoded ThumbHash perceptual vectors and returns a strict similarity verdict.
 * Requires matching orientation, close average color/brightness, low spatial DCT distance,
 * AND high luminance structural correlation to avoid false positives.
 */
export function compareThumbhashVectors(
  a: DecodedThumbhashVector,
  b: DecodedThumbhashVector
): VisualSimilarityScore {
  if (a.isLandscape !== b.isLandscape || a.lx !== b.lx || a.ly !== b.ly) {
    return { distance: 99, dcDiff: 99, lumaCorrelation: 0, verdict: 'different' };
  }

  const dl = a.lDc - b.lDc;
  const dp = a.pDc - b.pDc;
  const dq = a.qDc - b.qDc;
  const dcDiff = Math.sqrt(dl * dl + 1.6 * dp * dp + 1.6 * dq * dq);

  let lSumSq = 0;
  let dotL = 0;
  let normAL = 0;
  let normBL = 0;
  const lCount = Math.min(a.lAc.length, b.lAc.length);

  for (let i = 0; i < lCount; i += 1) {
    const va = a.lAc[i];
    const vb = b.lAc[i];
    const d = va - vb;
    lSumSq += d * d;
    dotL += va * vb;
    normAL += va * va;
    normBL += vb * vb;
  }

  let cSumSq = 0;
  const pCount = Math.min(a.pAc.length, b.pAc.length);
  for (let i = 0; i < pCount; i += 1) {
    const d = a.pAc[i] - b.pAc[i];
    cSumSq += d * d;
  }
  const qCount = Math.min(a.qAc.length, b.qAc.length);
  for (let i = 0; i < qCount; i += 1) {
    const d = a.qAc[i] - b.qAc[i];
    cSumSq += d * d;
  }

  const acLumaRms = lCount > 0 ? Math.sqrt(lSumSq / lCount) : 0;
  const acColorRms = pCount + qCount > 0 ? Math.sqrt(cSumSq / (pCount + qCount)) : 0;
  const distance = Math.sqrt(
    dcDiff * dcDiff + 2.2 * acLumaRms * acLumaRms + 2.0 * acColorRms * acColorRms
  );

  // For flat/solid-color images (near-zero AC energy in both), treat layout correlation as 1
  const lumaCorrelation =
    normAL < 1e-4 && normBL < 1e-4
      ? 1
      : normAL > 1e-4 && normBL > 1e-4
        ? dotL / Math.sqrt(normAL * normBL)
        : 0;

  if (distance <= 0.05 && dcDiff <= 0.045 && lumaCorrelation >= 0.96) {
    return { distance, dcDiff, lumaCorrelation, verdict: 'exact' };
  }

  if (distance <= 0.11 && dcDiff <= 0.075 && lumaCorrelation >= 0.89) {
    return { distance, dcDiff, lumaCorrelation, verdict: 'visual' };
  }

  return { distance, dcDiff, lumaCorrelation, verdict: 'different' };
}
