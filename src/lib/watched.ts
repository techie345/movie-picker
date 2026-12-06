import type { MediaKind } from "./media";

// Watched titles are kept only in this browser (localStorage), keyed by
// Jellyfin item id + kind. The pick API receives the ids to exclude them.

export const WATCHED_STORAGE_KEY = "movie-picker:watched:v1";
const MAX_WATCHED_ENTRIES = 2000;

export type WatchedEntry = {
  id: string;
  name: string;
  kind: MediaKind;
  year?: number;
  imageUrl?: string | null;
  watchedAt: string; // ISO timestamp
};

export function watchedKey(kind: MediaKind, id: string): string {
  return `${kind}:${id}`;
}

function isWatchedEntry(value: unknown): value is WatchedEntry {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    e.id.length > 0 &&
    typeof e.name === "string" &&
    (e.kind === "movie" || e.kind === "series") &&
    typeof e.watchedAt === "string"
  );
}

export function parseWatched(raw: string | null): WatchedEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const entries: WatchedEntry[] = [];
    for (const item of parsed) {
      if (!isWatchedEntry(item)) continue;
      const key = watchedKey(item.kind, item.id);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(item);
    }
    return entries.slice(0, MAX_WATCHED_ENTRIES);
  } catch {
    return [];
  }
}

export function loadWatched(): WatchedEntry[] {
  if (typeof window === "undefined") return [];
  try {
    return parseWatched(window.localStorage.getItem(WATCHED_STORAGE_KEY));
  } catch {
    return [];
  }
}

/**
 * Persist to localStorage and notify subscribers (see the React store
 * helpers below). Returns false when storage is unavailable/full; the
 * in-memory cache is still updated so the UI stays consistent.
 */
export function saveWatched(entries: WatchedEntry[]): boolean {
  if (typeof window === "undefined") return false;
  const next = entries.slice(0, MAX_WATCHED_ENTRIES);
  const raw = JSON.stringify(next);
  cachedWatched = next;
  cachedRaw = raw;
  let saved = true;
  try {
    window.localStorage.setItem(WATCHED_STORAGE_KEY, raw);
    cacheIsOverride = false;
  } catch {
    // Storage full/unavailable: keep the in-memory cache authoritative
    // for this session instead of reverting to the stale stored value.
    saved = false;
    cacheIsOverride = true;
  }
  window.dispatchEvent(new Event(WATCHED_CHANGED_EVENT));
  return saved;
}

// --- React store (useSyncExternalStore) backed by localStorage ---

export const WATCHED_CHANGED_EVENT = "movie-picker:watched-changed";

const EMPTY_WATCHED: WatchedEntry[] = [];
let cachedWatched: WatchedEntry[] | null = null;
let cachedRaw: string | null = null;
let cacheIsOverride = false;

/**
 * Snapshot for useSyncExternalStore; stable reference between changes.
 * Re-reads storage when it was changed behind our back (e.g. cleared
 * in devtools or by another script in the same tab).
 */
export function getWatchedSnapshot(): WatchedEntry[] {
  if (typeof window === "undefined") return EMPTY_WATCHED;
  if (cacheIsOverride && cachedWatched !== null) return cachedWatched;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(WATCHED_STORAGE_KEY);
  } catch {
    return cachedWatched ?? EMPTY_WATCHED;
  }
  if (cachedWatched === null || raw !== cachedRaw) {
    cachedWatched = parseWatched(raw);
    cachedRaw = raw;
  }
  return cachedWatched;
}

/** Server snapshot: no localStorage during SSR/hydration. */
export function getServerWatchedSnapshot(): WatchedEntry[] {
  return EMPTY_WATCHED;
}

export function subscribeWatched(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key !== WATCHED_STORAGE_KEY) return;
    cachedWatched = parseWatched(e.newValue);
    cachedRaw = e.newValue;
    cacheIsOverride = false;
    onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(WATCHED_CHANGED_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(WATCHED_CHANGED_EVENT, onStoreChange);
  };
}

export function addWatched(
  entries: WatchedEntry[],
  entry: WatchedEntry
): WatchedEntry[] {
  const key = watchedKey(entry.kind, entry.id);
  const rest = entries.filter((e) => watchedKey(e.kind, e.id) !== key);
  // Newest first, so the history list reads most-recent watched on top.
  return [entry, ...rest].slice(0, MAX_WATCHED_ENTRIES);
}

export function removeWatched(
  entries: WatchedEntry[],
  kind: MediaKind,
  id: string
): WatchedEntry[] {
  const key = watchedKey(kind, id);
  return entries.filter((e) => watchedKey(e.kind, e.id) !== key);
}

export function isWatched(
  entries: WatchedEntry[],
  kind: MediaKind,
  id: string
): boolean {
  const key = watchedKey(kind, id);
  return entries.some((e) => watchedKey(e.kind, e.id) === key);
}

export function watchedIdsForKind(
  entries: WatchedEntry[],
  kind: MediaKind
): string[] {
  return entries.filter((e) => e.kind === kind).map((e) => e.id);
}
