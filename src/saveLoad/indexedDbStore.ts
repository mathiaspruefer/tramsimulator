import {
  DEFAULT_USER_SETTINGS,
  type SaveGameSnapshotV1,
  type UserSettingsV1,
  validateSaveGameSnapshot,
  validateUserSettings,
} from './saveGameSchema';

const DB_NAME = 'gera_tram_simulator_db';
const DB_VERSION = 1;
const STORE_SAVES = 'saves';
const STORE_SETTINGS = 'settings';
const SETTINGS_KEY = 'user_settings';
export const DEFAULT_SAVE_SLOT_ID = 'autosave_slot_1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SAVES)) {
        db.createObjectStore(STORE_SAVES, { keyPath: 'slotId' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });
}

/**
 * Account-free, backend-free local browser persistence via IndexedDB
 * (Master Brief §3.1 — Save games and user settings stored locally in browser).
 */
export class IndexedDbSaveStore {
  public async saveGame(snapshot: SaveGameSnapshotV1): Promise<void> {
    const validated = validateSaveGameSnapshot(snapshot);
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SAVES, 'readwrite');
        tx.objectStore(STORE_SAVES).put(validated);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB saveGame transaction failed.'));
      });
    } finally {
      db.close();
    }
  }

  public async loadGame(slotId: string = DEFAULT_SAVE_SLOT_ID): Promise<SaveGameSnapshotV1 | null> {
    const db = await openDatabase();
    try {
      const raw = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_SAVES, 'readonly');
        const req = tx.objectStore(STORE_SAVES).get(slotId);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB loadGame failed.'));
      });
      if (!raw) return null;
      return validateSaveGameSnapshot(raw);
    } finally {
      db.close();
    }
  }

  public async deleteSave(slotId: string = DEFAULT_SAVE_SLOT_ID): Promise<void> {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SAVES, 'readwrite');
        tx.objectStore(STORE_SAVES).delete(slotId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB deleteSave failed.'));
      });
    } finally {
      db.close();
    }
  }

  public async saveSettings(settings: UserSettingsV1): Promise<void> {
    const validated = validateUserSettings(settings);
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SETTINGS, 'readwrite');
        tx.objectStore(STORE_SETTINGS).put(validated, SETTINGS_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB saveSettings failed.'));
      });
    } finally {
      db.close();
    }
  }

  public async loadSettings(): Promise<UserSettingsV1> {
    try {
      const db = await openDatabase();
      try {
        const raw = await new Promise<unknown>((resolve, reject) => {
          const tx = db.transaction(STORE_SETTINGS, 'readonly');
          const req = tx.objectStore(STORE_SETTINGS).get(SETTINGS_KEY);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => reject(req.error ?? new Error('IndexedDB loadSettings failed.'));
        });
        return raw ? validateUserSettings(raw) : { ...DEFAULT_USER_SETTINGS };
      } finally {
        db.close();
      }
    } catch {
      return { ...DEFAULT_USER_SETTINGS };
    }
  }
}
