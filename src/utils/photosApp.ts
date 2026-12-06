import { Linking, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';

const SHARE_STAGING_SUBDIR = 'swipeclean-share';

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

function sanitizeFilenameForShare(filename: string, fallbackExt: string): string {
  const clean = filename.replace(/[^a-zA-Z0-9._-]/g, '_').trim();
  if (!clean) {
    return `SwipeClean_Media${fallbackExt}`;
  }
  return clean.includes('.') ? clean : `${clean}${fallbackExt}`;
}

/**
 * Immediately opens Apple's native iOS Share Sheet (`UIActivityViewController`) for the
 * given photo or video — never shows an intermediate Quick Look preview screen.
 * Stages external PhotoKit files into `Paths.cache` with their clean human filename
 * so `expo-sharing` passes iOS sandbox readability checks reliably.
 */
export async function shareLocalMediaFile(
  localFileUri: string,
  filename: string,
  mediaType: 'photo' | 'video'
): Promise<{ opened: boolean; message?: string }> {
  if (Platform.OS === 'web') {
    return {
      opened: false,
      message: 'Native iOS Share Sheet is available on iPhone.',
    };
  }

  if (!localFileUri || !localFileUri.startsWith('file://')) {
    return {
      opened: false,
      message: 'Could not prepare this file for sharing — try again in a moment.',
    };
  }

  // Stage a readable copy in our cache folder with the original human filename
  // (required by ExpoSharing's `FileSystemUtilities.isReadableFile` sandbox check on iOS).
  let shareUri = localFileUri;
  let stagedFile: File | null = null;
  try {
    const shareDir = new Directory(Paths.cache, SHARE_STAGING_SUBDIR);
    if (!shareDir.exists) {
      shareDir.create({ intermediates: true, idempotent: true });
    }
    const safeName = sanitizeFilenameForShare(
      filename,
      mediaType === 'video' ? '.mov' : '.jpg'
    );
    const targetFile = new File(shareDir, safeName);
    if (targetFile.exists) {
      targetFile.delete();
    }
    const sourceFile = new File(localFileUri);
    await sourceFile.copy(targetFile);
    shareUri = targetFile.uri;
    stagedFile = targetFile;
  } catch {
    // If copy wasn't needed or failed, attempt sharing the original URI directly
    shareUri = localFileUri;
  }

  try {
    const available = await Sharing.isAvailableAsync();
    if (available) {
      const uti =
        mediaType === 'video'
          ? 'public.movie'
          : filename.toLowerCase().endsWith('.png')
            ? 'public.png'
            : 'public.image';

      await Sharing.shareAsync(shareUri, {
        UTI: uti,
        dialogTitle: filename,
      });
      return { opened: true };
    }

    await Share.share({ url: shareUri, title: filename });
    return { opened: true };
  } catch {
    return {
      opened: false,
      message: 'Unable to open the Share Sheet for this item.',
    };
  } finally {
    // Clean up temporary share copy once the Share Sheet closes
    if (stagedFile && stagedFile.exists) {
      try {
        stagedFile.delete();
      } catch {
        // Non-fatal cleanup error
      }
    }
  }
}
