import { MediaAsset } from '../types/media';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.now();

/**
 * Realistic demo camera roll for Web testing and pre-permission preview on iOS.
 * Includes high-res photos, videos, screenshots, Live Photos, and simulated iCloud downloads
 * with varied file sizes (420 KB to 284 MB) so every sort/filter/storage counter can be verified.
 */
export function createDemoAssets(): MediaAsset[] {
  return [
    {
      id: 'demo-vid-4k-surf',
      uri: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1080&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=240&q=45',
      videoUri: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
      filename: 'IMG_8842.MOV',
      mediaType: 'video',
      subtypes: ['cinematic'],
      width: 3840,
      height: 2160,
      creationTime: NOW - 2 * DAY_MS,
      modificationTime: NOW - 2 * DAY_MS,
      duration: 48,
      fileSize: 284_200_000, // 284.2 MB
      fileSizeKnown: true,
      isInCloud: true,
      isFavorite: false,
      simulatedDownloadMs: 1800,
    },
    {
      id: 'demo-photo-mountain',
      uri: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8819.HEIC',
      mediaType: 'photo',
      subtypes: ['hdr', 'livePhoto'],
      width: 4032,
      height: 3024,
      creationTime: NOW - 4 * DAY_MS,
      modificationTime: NOW - 4 * DAY_MS,
      duration: 0,
      fileSize: 6_840_000, // 6.8 MB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: true,
    },
    {
      id: 'demo-photo-mountain-copy',
      uri: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8819 (1).HEIC',
      mediaType: 'photo',
      subtypes: ['hdr'],
      width: 4032,
      height: 3024,
      creationTime: NOW - 4 * DAY_MS + 800,
      modificationTime: NOW - 4 * DAY_MS + 800,
      duration: 0,
      fileSize: 6_840_000, // 6.8 MB exact duplicate
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-screenshot-receipt',
      uri: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=1080&q=80',
      thumbnailUri:
        'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8790.PNG',
      mediaType: 'photo',
      subtypes: ['screenshot'],
      width: 1179,
      height: 2556,
      creationTime: NOW - 6 * DAY_MS,
      modificationTime: NOW - 6 * DAY_MS,
      duration: 0,
      fileSize: 1_920_000, // 1.9 MB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-photo-icloud-tokyo',
      uri: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=1200&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=200&q=35',
      filename: 'IMG_8621.HEIC',
      mediaType: 'photo',
      subtypes: ['hdr'],
      width: 5712,
      height: 4284,
      creationTime: NOW - 15 * DAY_MS,
      modificationTime: NOW - 15 * DAY_MS,
      duration: 0,
      fileSize: 14_600_000, // 14.6 MB (48MP ProRAW-like)
      fileSizeKnown: true,
      isInCloud: true,
      isFavorite: false,
      simulatedDownloadMs: 1400,
    },
    {
      id: 'demo-vid-concert',
      uri: 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1080&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=240&q=45',
      videoUri:
        'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
      filename: 'IMG_8504.MOV',
      mediaType: 'video',
      subtypes: ['slomo'],
      width: 1920,
      height: 1080,
      creationTime: NOW - 28 * DAY_MS,
      modificationTime: NOW - 28 * DAY_MS,
      duration: 15,
      fileSize: 148_500_000, // 148.5 MB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-photo-coffee',
      uri: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1080&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8412.HEIC',
      mediaType: 'photo',
      subtypes: ['livePhoto'],
      width: 4032,
      height: 3024,
      creationTime: NOW - 45 * DAY_MS,
      modificationTime: NOW - 45 * DAY_MS,
      duration: 0,
      fileSize: 5_450_000, // 5.5 MB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-photo-coffee-burst-2',
      uri: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1080&q=80',
      thumbnailUri:
        'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8413.HEIC',
      mediaType: 'photo',
      subtypes: [],
      width: 4032,
      height: 3024,
      creationTime: NOW - 45 * DAY_MS + 1400,
      modificationTime: NOW - 45 * DAY_MS + 1400,
      duration: 0,
      fileSize: 5_210_000, // 5.2 MB rapid retake #2
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-photo-coffee-burst-3',
      uri: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1080&q=75',
      thumbnailUri:
        'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8414.HEIC',
      mediaType: 'photo',
      subtypes: [],
      width: 4032,
      height: 3024,
      creationTime: NOW - 45 * DAY_MS + 2900,
      modificationTime: NOW - 45 * DAY_MS + 2900,
      duration: 0,
      fileSize: 5_100_000, // 5.1 MB rapid retake #3
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-screenshot-map',
      uri: 'https://images.unsplash.com/photo-1524661135-423995f22d0b?auto=format&fit=crop&w=1080&q=80',
      thumbnailUri:
        'https://images.unsplash.com/photo-1524661135-423995f22d0b?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_8109.PNG',
      mediaType: 'photo',
      subtypes: ['screenshot'],
      width: 1179,
      height: 2556,
      creationTime: NOW - 72 * DAY_MS,
      modificationTime: NOW - 72 * DAY_MS,
      duration: 0,
      fileSize: 420_000, // 420 KB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-photo-icloud-alps',
      uri: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=2400&h=800&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=480&h=160&q=45',
      filename: 'IMG_7910.HEIC',
      mediaType: 'photo',
      subtypes: ['panorama'],
      width: 10800,
      height: 3600,
      creationTime: NOW - 110 * DAY_MS,
      modificationTime: NOW - 110 * DAY_MS,
      duration: 0,
      fileSize: 22_300_000, // 22.3 MB Panorama
      fileSizeKnown: true,
      isInCloud: true,
      isFavorite: true,
      simulatedDownloadMs: 1600,
    },
    {
      id: 'demo-photo-dog',
      uri: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=1080&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_7402.HEIC',
      mediaType: 'photo',
      subtypes: ['livePhoto'],
      width: 4032,
      height: 3024,
      creationTime: NOW - 180 * DAY_MS,
      modificationTime: NOW - 180 * DAY_MS,
      duration: 0,
      fileSize: 4_780_000, // 4.8 MB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: true,
    },
    {
      id: 'demo-vid-roadtrip',
      uri: 'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1080&q=85',
      thumbnailUri:
        'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=240&q=45',
      videoUri: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
      filename: 'IMG_6920.MOV',
      mediaType: 'video',
      subtypes: ['timelapse'],
      width: 3840,
      height: 2160,
      creationTime: NOW - 290 * DAY_MS,
      modificationTime: NOW - 290 * DAY_MS,
      duration: 32,
      fileSize: 196_400_000, // 196.4 MB
      fileSizeKnown: true,
      isInCloud: true,
      isFavorite: false,
      simulatedDownloadMs: 2000,
    },
    {
      id: 'demo-photo-blurry-desk',
      uri: 'https://images.unsplash.com/photo-1497215842964-222b430dc094?auto=format&fit=crop&w=1080&q=80',
      thumbnailUri:
        'https://images.unsplash.com/photo-1497215842964-222b430dc094?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_6120.JPG',
      mediaType: 'photo',
      subtypes: [],
      width: 3024,
      height: 4032,
      creationTime: NOW - 410 * DAY_MS,
      modificationTime: NOW - 410 * DAY_MS,
      duration: 0,
      fileSize: 3_150_000, // 3.2 MB
      fileSizeKnown: true,
      isInCloud: false,
      isFavorite: false,
    },
    {
      id: 'demo-photo-oldest-beach',
      uri: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1080&q=80&sat=-20',
      thumbnailUri:
        'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=240&q=45',
      filename: 'IMG_4201.JPG',
      mediaType: 'photo',
      subtypes: [],
      width: 3024,
      height: 4032,
      creationTime: NOW - 760 * DAY_MS,
      modificationTime: NOW - 760 * DAY_MS,
      duration: 0,
      fileSize: 2_650_000, // 2.7 MB
      fileSizeKnown: true,
      isInCloud: true,
      isFavorite: false,
      simulatedDownloadMs: 1200,
    },
  ];
}
