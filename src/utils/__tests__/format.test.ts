import {
  formatBytes,
  formatDuration,
  formatResolution,
} from '../format';

describe('formatBytes', () => {
  it('handles zero, negative, and non-finite inputs safely', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(-500)).toBe('0 MB');
    expect(formatBytes(Number.NaN)).toBe('0 MB');
  });

  it('formats bytes, KB, MB, and GB using decimal SI units matching iOS Storage', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(420_000)).toBe('420.0 KB');
    expect(formatBytes(6_840_000)).toBe('6.8 MB');
    expect(formatBytes(284_200_000)).toBe('284.2 MB');
    expect(formatBytes(1_540_000_000)).toBe('1.54 GB');
  });
});

describe('formatDuration', () => {
  it('formats seconds into M:SS and H:MM:SS', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(9)).toBe('0:09');
    expect(formatDuration(48)).toBe('0:48');
    expect(formatDuration(125)).toBe('2:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
});

describe('formatResolution', () => {
  it('shows width x height and megapixel count', () => {
    expect(formatResolution(4032, 3024)).toBe('4032 × 3024 (12.2 MP)');
    expect(formatResolution(0, 0)).toBe('Unknown');
  });
});
