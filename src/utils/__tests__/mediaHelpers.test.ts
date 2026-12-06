import { MediaAsset } from '../../types/media';
import { getPanoramaOrientation, isPanoramaAsset } from '../mediaHelpers';
import { matchesMediaFilter } from '../sorting';

function makeAsset(overrides: Partial<MediaAsset>): MediaAsset {
  return {
    id: 'test-1',
    uri: 'file:///test',
    filename: 'IMG_0001.HEIC',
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

describe('panorama detection and filtering', () => {
  it('detects PhotoKit panorama subtype', () => {
    const pano = makeAsset({ subtypes: ['panorama'], width: 10800, height: 3600 });
    expect(isPanoramaAsset(pano)).toBe(true);
    expect(getPanoramaOrientation(pano)).toBe('horizontal');
    expect(matchesMediaFilter(pano, 'panoramas')).toBe(true);
  });

  it('detects wide aspect ratio panoramas even without PhotoKit subtype', () => {
    const wide = makeAsset({ width: 6000, height: 2000 });
    expect(isPanoramaAsset(wide)).toBe(true);
    expect(getPanoramaOrientation(wide)).toBe('horizontal');
  });

  it('detects vertical panoramas while excluding tall iPhone screenshots', () => {
    const verticalPano = makeAsset({ width: 2000, height: 6000 });
    expect(isPanoramaAsset(verticalPano)).toBe(true);
    expect(getPanoramaOrientation(verticalPano)).toBe('vertical');

    const iphoneScreenshot = makeAsset({
      subtypes: ['screenshot'],
      width: 1179,
      height: 2556,
    });
    expect(isPanoramaAsset(iphoneScreenshot)).toBe(false);
    expect(matchesMediaFilter(iphoneScreenshot, 'panoramas')).toBe(false);
  });

  it('does not classify standard photos or wide videos as panoramas', () => {
    const standardPhoto = makeAsset({ width: 4032, height: 3024 });
    expect(isPanoramaAsset(standardPhoto)).toBe(false);

    const wideVideo = makeAsset({ mediaType: 'video', width: 3840, height: 1400 });
    expect(isPanoramaAsset(wideVideo)).toBe(false);
  });
});
