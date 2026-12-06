import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_PREFERENCES,
  PersistedCleanerState,
} from '../types/media';

const STORAGE_KEY = '@swipeclean/state/v1';

const EMPTY_STATE: PersistedCleanerState = {
  reviewedIds: [],
  pendingDeleteIds: [],
  lifetimeFreedBytes: 0,
  lifetimeDeletedCount: 0,
  preferences: DEFAULT_PREFERENCES,
};

export async function loadPersistedState(): Promise<PersistedCleanerState> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return EMPTY_STATE;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedCleanerState>;
    return {
      reviewedIds: Array.isArray(parsed.reviewedIds) ? parsed.reviewedIds : [],
      pendingDeleteIds: Array.isArray(parsed.pendingDeleteIds) ? parsed.pendingDeleteIds : [],
      lifetimeFreedBytes:
        typeof parsed.lifetimeFreedBytes === 'number' && parsed.lifetimeFreedBytes >= 0
          ? parsed.lifetimeFreedBytes
          : 0,
      lifetimeDeletedCount:
        typeof parsed.lifetimeDeletedCount === 'number' && parsed.lifetimeDeletedCount >= 0
          ? parsed.lifetimeDeletedCount
          : 0,
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...(parsed.preferences ?? {}),
      },
    };
  } catch {
    return EMPTY_STATE;
  }
}

export async function savePersistedState(state: PersistedCleanerState): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Non-fatal persistence failure (e.g., private browsing storage quota)
  }
}
