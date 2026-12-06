import { Linking, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';

export interface OpenPhotosResult {
  opened: boolean;
  copiedSearchTerm?: string;
  message?: string;
}

/**
 * Strips the file extension (e.g. `IMG_4821.HEIC` -> `IMG_4821`) so it matches
 * Apple Photos' built-in search bar reliably.
 */
export function getPhotosSearchTerm(filename: string): string {
  const trimmed = filename.trim();
  const dotIndex = trimmed.lastIndexOf('.');
  return dotIndex > 0 ? trimmed.slice(0, dotIndex) : trimmed;
}

/**
 * Opens the native iOS Photos app using `photos-redirect://`.
 * Optionally copies the photo's filename to the clipboard first so the user can
 * paste it directly into Photos Search (Apple iOS does not expose a public URL
 * scheme to deep-link to a specific PHAsset).
 */
export async function openInPhotosApp(filename?: string): Promise<OpenPhotosResult> {
  const searchTerm = filename ? getPhotosSearchTerm(filename) : undefined;

  if (searchTerm) {
    try {
      await Clipboard.setStringAsync(searchTerm);
    } catch {
      // Non-fatal if clipboard access is unavailable
    }
  }

  if (Platform.OS === 'web') {
    return {
      opened: false,
      copiedSearchTerm: searchTerm,
      message: searchTerm
        ? `Copied "${searchTerm}". Opening the Photos app is available on iPhone.`
        : 'Opening the Photos app is available on iPhone.',
    };
  }

  const url =
    Platform.OS === 'ios'
      ? 'photos-redirect://'
      : 'content://media/internal/images/media';

  try {
    await Linking.openURL(url);
    return { opened: true, copiedSearchTerm: searchTerm };
  } catch {
    return {
      opened: false,
      copiedSearchTerm: searchTerm,
      message: 'Unable to open the Photos app on this device.',
    };
  }
}

/**
 * Opens the exact local photo or video file in Apple's native Quick Look viewer
 * (full pinch-to-zoom, Markup, Share, Save, AirDrop), falling back to the native Share sheet.
 */
export async function previewOrShareLocalMedia(
  localFileUri: string,
  title?: string
): Promise<{ opened: boolean; message?: string }> {
  if (Platform.OS === 'web') {
    return {
      opened: false,
      message: 'Native Quick Look preview is available on iPhone.',
    };
  }

  if (!localFileUri || !localFileUri.startsWith('file://')) {
    return {
      opened: false,
      message: 'Still preparing local media file — try again in a moment.',
    };
  }

  try {
    const file = new File(localFileUri);
    const canPreview = await file.canPreview();
    if (canPreview) {
      await file.preview({ title });
      return { opened: true };
    }
  } catch {
    // Fall back to Share sheet below
  }

  try {
    await Share.share({
      url: localFileUri,
      title,
    });
    return { opened: true };
  } catch {
    return {
      opened: false,
      message: 'Could not open native preview for this item.',
    };
  }
}
