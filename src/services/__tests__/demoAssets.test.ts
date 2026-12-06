import { createDemoAssets } from '../demoAssets';

describe('createDemoAssets', () => {
  it('provides diverse demo photos, videos, screenshots, and iCloud assets with unique IDs', () => {
    const assets = createDemoAssets();
    expect(assets.length).toBeGreaterThanOrEqual(10);

    const uniqueIds = new Set(assets.map((a) => a.id));
    expect(uniqueIds.size).toBe(assets.length);

    expect(assets.some((a) => a.mediaType === 'video')).toBe(true);
    expect(assets.some((a) => a.mediaType === 'photo')).toBe(true);
    expect(assets.some((a) => a.isInCloud)).toBe(true);
    expect(assets.some((a) => a.subtypes.includes('screenshot'))).toBe(true);
    expect(assets.every((a) => a.fileSize > 0)).toBe(true);
  });
});
