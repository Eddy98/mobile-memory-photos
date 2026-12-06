import { Linking, Platform } from 'react-native';

export interface OpenPhotosResult {
  opened: boolean;
  message?: string;
}

/**
 * Opens the native iOS Photos app using `photos-redirect://`.
 * Note: Apple does not provide a public URL scheme to jump directly to a specific PHAsset,
 * so the UI pairs this button with the photo's capture date for quick navigation.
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
