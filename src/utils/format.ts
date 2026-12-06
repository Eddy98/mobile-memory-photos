/**
 * Human-readable byte formatter using decimal SI units (matching iOS Storage settings,
 * where 1 MB = 1,000,000 bytes and 1 GB = 1,000,000,000 bytes).
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 MB';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1000;

  if (bytes < k) {
    return `${Math.round(bytes)} B`;
  }

  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    units.length - 1
  );
  const value = bytes / Math.pow(k, unitIndex);
  const precision = unitIndex >= 3 ? Math.max(decimals, 2) : decimals;

  return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

/**
 * Formats video duration in seconds to M:SS or H:MM:SS.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  const paddedSecs = secs.toString().padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${paddedSecs}`;
  }
  return `${mins}:${paddedSecs}`;
}

/**
 * Formats a Unix timestamp (ms) into a concise iOS-style date string.
 */
export function formatAssetDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Unknown Date';
  }
  const date = new Date(timestampMs);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Formats a Unix timestamp (ms) into date + time for the details sheet.
 */
export function formatAssetDateTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Unknown Date';
  }
  const date = new Date(timestampMs);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatResolution(width: number, height: number): string {
  if (!width || !height) {
    return 'Unknown';
  }
  const megapixels = (width * height) / 1_000_000;
  const mpLabel = megapixels >= 1 ? ` (${megapixels.toFixed(1)} MP)` : '';
  return `${width} × ${height}${mpLabel}`;
}
