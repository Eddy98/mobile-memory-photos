import { Linking, Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';

const SHARE_STAGING_SUBDIR = 'swipeclean-share';

export interface OpenPhotosResult {
  opened: boolean;
  message?: string;
}

/**
 * Opens the native iOS Photos app using `photos-redirect://` (used from the post-deletion
 * screen so the user can open Photos -> Utilities -> Recently Deleted).
 */
export async function openInPhotosApp(): Promise<OpenPhotosResult> {
  if (Platform.OS === 'web') {
    return {
      opened: false,
      message: 'Opening the Photos app is available on iPhone.',
    };
  }

  const url =
    Platform.OS === 'ios'
      ? 'photos-redirect://'
      : 'content://media/internal/images/media';

  try {
    await Linking.openURL(url);
    return { opened: true };
  } catch {
    return {
      opened: false,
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

  // If the file is already staged inside our app's readable Paths.cache directory (e.g. from
  // native PhotoCleanerNativeModule's share export or video cache), share it directly with
  // ZERO extra byte-for-byte file copy!
  const cacheRootUri = Paths.cache.uri;
  const alreadyInAppCache = Boolean(cacheRootUri && localFileUri.startsWith(cacheRootUri));

  let shareUri = localFileUri;
  let stagedFile: File | null = null;
  if (!alreadyInAppCache) {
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
      shareUri = localFileUri;
    }
  }

  try {
    const available = await Sharing.isAvailableAsync();
    if (available) {
      // Omit `UTI` so expo-sharing's SharingModule skips its main-thread `prepareShareUrl`
      // second copy; UIActivityViewController infers the exact UTType from the file extension.
      await Sharing.shareAsync(shareUri, {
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
    if (stagedFile && stagedFile.exists) {
      try {
        stagedFile.delete();
      } catch {
        // Non-fatal cleanup error
      }
    }
  }
}
