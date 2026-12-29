import type { CategoryItem, Credentials, StreamItem, ThemeId } from '../types';

const DB_NAME = 'welington_iptv_web_db';
const DB_VERSION = 1;
const STORE_META = 'meta';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCatalogCache(
  accountId: string,
  categories: CategoryItem[],
  streams: StreamItem[]
): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    store.put({ categories, streams, updatedAt: Date.now() }, `catalog_${accountId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadCatalogCache(
  accountId: string
): Promise<{ categories: CategoryItem[]; streams: StreamItem[]; updatedAt: number } | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(`catalog_${accountId}`);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export function normalizeSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const KEY_CREDS = 'welington_iptv_active_creds';
const KEY_PROFILES = 'welington_iptv_profiles';
const KEY_FAVS = 'welington_iptv_favorites';
const KEY_THEME = 'welington_iptv_theme';
const KEY_USE_PROXY = 'welington_iptv_video_proxy';

export function getActiveCreds(): Credentials | null {
  try {
    const raw = localStorage.getItem(KEY_CREDS);
    return raw ? (JSON.parse(raw) as Credentials) : null;
  } catch {
    return null;
  }
}

export function setActiveCreds(creds: Credentials | null): void {
  if (!creds) {
    localStorage.removeItem(KEY_CREDS);
    return;
  }
  localStorage.setItem(KEY_CREDS, JSON.stringify(creds));
  const list = getSavedProfiles().filter((p) => p.id !== creds.id);
  list.unshift(creds);
  localStorage.setItem(KEY_PROFILES, JSON.stringify(list.slice(0, 8)));
}

export function getSavedProfiles(): Credentials[] {
  try {
    const raw = localStorage.getItem(KEY_PROFILES);
    return raw ? (JSON.parse(raw) as Credentials[]) : [];
  } catch {
    return [];
  }
}

export function deleteSavedProfile(id: string): Credentials[] {
  const next = getSavedProfiles().filter((p) => p.id !== id);
  localStorage.setItem(KEY_PROFILES, JSON.stringify(next));
  return next;
}

export function getFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY_FAVS);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveFavorites(favs: Set<string>): void {
  localStorage.setItem(KEY_FAVS, JSON.stringify(Array.from(favs)));
}

export function getTheme(): ThemeId {
  const val = localStorage.getItem(KEY_THEME);
  if (val === 'amoled' || val === 'cinema' || val === 'sky') return val;
  return 'sky';
}

export function setTheme(theme: ThemeId): void {
  localStorage.setItem(KEY_THEME, theme);
}

export function getUseVideoProxy(): boolean {
  return localStorage.getItem(KEY_USE_PROXY) === '1';
}

export function setUseVideoProxy(enabled: boolean): void {
  localStorage.setItem(KEY_USE_PROXY, enabled ? '1' : '0');
}
