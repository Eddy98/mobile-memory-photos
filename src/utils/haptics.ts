import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

export function triggerHaptic(
  type: 'keep' | 'trash' | 'undo' | 'selection' | 'success',
  enabled: boolean
): void {
  if (!enabled || Platform.OS === 'web') {
    return;
  }
  try {
    switch (type) {
      case 'keep':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case 'trash':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      case 'undo':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
        break;
      case 'selection':
        void Haptics.selectionAsync();
        break;
      case 'success':
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
    }
  } catch {
    // Haptics not supported on simulator/device
  }
}
