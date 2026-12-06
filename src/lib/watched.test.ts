// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addWatched,
  getServerWatchedSnapshot,
  getWatchedSnapshot,
  isWatched,
  loadWatched,
  parseWatched,
  removeWatched,
  saveWatched,
  subscribeWatched,
  watchedIdsForKind,
  watchedKey,
  WATCHED_STORAGE_KEY,
  type WatchedEntry,
} from "./watched";

const movie = (overrides: Partial<WatchedEntry> = {}): WatchedEntry => ({
  id: "m1",
  name: "Movie One",
  kind: "movie",
  year: 1999,
  watchedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const show = (overrides: Partial<WatchedEntry> = {}): WatchedEntry => ({
  id: "s1",
  name: "Show One",
  kind: "series",
  year: 2020,
  watchedAt: "2026-01-02T00:00:00.000Z",
  ...overrides,
});

beforeEach(() => {
  window.localStorage.clear();
});

describe("watchedKey", () => {
  it("scopes ids by kind", () => {
    expect(watchedKey("movie", "x")).toBe("movie:x");
    expect(watchedKey("series", "x")).not.toBe(watchedKey("movie", "x"));
  });
});

describe("parseWatched", () => {
  it("returns [] for null, invalid JSON, and non-arrays", () => {
    expect(parseWatched(null)).toEqual([]);
    expect(parseWatched("")).toEqual([]);
    expect(parseWatched("not json")).toEqual([]);
    expect(parseWatched('{"id":"m1"}')).toEqual([]);
    expect(parseWatched("42")).toEqual([]);
  });

  it("drops malformed entries and keeps valid ones", () => {
    const raw = JSON.stringify([
      movie(),
      null,
      "nope",
      { id: 1, name: "Numeric id", kind: "movie", watchedAt: "t" },
      { id: "", name: "Empty id", kind: "movie", watchedAt: "t" },
      { id: "x", name: "Bad kind", kind: "book", watchedAt: "t" },
      { id: "y", name: "No timestamp", kind: "movie" },
      show(),
    ]);
    const parsed = parseWatched(raw);
    expect(parsed.map((e) => e.id)).toEqual(["m1", "s1"]);
  });

  it("dedupes by kind+id but keeps the same id across kinds", () => {
    const parsed = parseWatched(
      JSON.stringify([
        movie(),
        movie({ watchedAt: "2026-03-01T00:00:00.000Z" }),
        movie({ id: "m1", kind: "series" }),
      ])
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].watchedAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("caps the number of entries", () => {
    const many = Array.from({ length: 2005 }, (_, i) =>
      movie({ id: `m${i}`, watchedAt: "2026-01-01T00:00:00.000Z" })
    );
    expect(parseWatched(JSON.stringify(many))).toHaveLength(2000);
  });
});

describe("addWatched / removeWatched / isWatched / watchedIdsForKind", () => {
  it("adds newest first", () => {
    const list = addWatched(addWatched([], movie()), show());
    expect(list.map((e) => e.id)).toEqual(["s1", "m1"]);
  });

  it("re-adding the same kind+id replaces instead of duplicating", () => {
    const list = addWatched(
      [movie()],
      movie({ name: "Renamed", watchedAt: "2026-05-01T00:00:00.000Z" })
    );
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("Renamed");
  });

  it("keeps the same id watched as both a movie and a show", () => {
    const list = addWatched([movie({ id: "x" })], show({ id: "x" }));
    expect(list).toHaveLength(2);
    expect(isWatched(list, "movie", "x")).toBe(true);
    expect(isWatched(list, "series", "x")).toBe(true);
    expect(isWatched(list, "movie", "missing")).toBe(false);
  });

  it("removes only the matching kind+id", () => {
    const list = [movie({ id: "x" }), show({ id: "x" })];
    expect(removeWatched(list, "movie", "x")).toEqual([show({ id: "x" })]);
    expect(removeWatched(list, "series", "missing")).toEqual(list);
  });

  it("returns ids for one kind only", () => {
    const list = [movie(), show(), movie({ id: "m2" })];
    expect(watchedIdsForKind(list, "movie")).toEqual(["m1", "m2"]);
    expect(watchedIdsForKind(list, "series")).toEqual(["s1"]);
    expect(watchedIdsForKind([], "movie")).toEqual([]);
  });

  it("does not mutate the input list", () => {
    const list = [movie()];
    addWatched(list, show());
    removeWatched(list, "movie", "m1");
    expect(list).toEqual([movie()]);
  });
});

describe("localStorage persistence + React store", () => {
  it("saves and loads entries round-trip", () => {
    expect(saveWatched([show(), movie()])).toBe(true);
    expect(loadWatched().map((e) => e.id)).toEqual(["s1", "m1"]);
    expect(window.localStorage.getItem(WATCHED_STORAGE_KEY)).toContain("Movie One");
  });

  it("loadWatched tolerates corrupt stored data", () => {
    window.localStorage.setItem(WATCHED_STORAGE_KEY, "{broken");
    expect(loadWatched()).toEqual([]);
  });

  it("getWatchedSnapshot is referentially stable and reflects saves", () => {
    const first = getWatchedSnapshot();
    expect(getWatchedSnapshot()).toBe(first);
    saveWatched([movie()]);
    const after = getWatchedSnapshot();
    expect(after.map((e) => e.id)).toEqual(["m1"]);
    expect(getWatchedSnapshot()).toBe(after);
  });

  it("getWatchedSnapshot notices storage cleared behind its back", () => {
    saveWatched([movie()]);
    expect(getWatchedSnapshot()).toHaveLength(1);
    window.localStorage.clear();
    expect(getWatchedSnapshot()).toEqual([]);
  });

  it("getServerWatchedSnapshot is always the empty stable snapshot", () => {
    saveWatched([movie()]);
    expect(getServerWatchedSnapshot()).toEqual([]);
    expect(getServerWatchedSnapshot()).toBe(getServerWatchedSnapshot());
  });

  it("subscribeWatched notifies on saveWatched and unsubscribes cleanly", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeWatched(onChange);
    saveWatched([movie()]);
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
    saveWatched([]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("subscribeWatched picks up cross-tab storage events", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeWatched(onChange);
    const raw = JSON.stringify([show()]);
    window.localStorage.setItem(WATCHED_STORAGE_KEY, raw);
    window.dispatchEvent(
      new StorageEvent("storage", { key: WATCHED_STORAGE_KEY, newValue: raw })
    );
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(getWatchedSnapshot().map((e) => e.id)).toEqual(["s1"]);
    // Events for other keys are ignored.
    window.dispatchEvent(
      new StorageEvent("storage", { key: "unrelated", newValue: "[]" })
    );
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("saveWatched keeps the in-memory cache when setItem throws", () => {
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("quota");
      });
    try {
      expect(saveWatched([movie()])).toBe(false);
      expect(getWatchedSnapshot().map((e) => e.id)).toEqual(["m1"]);
    } finally {
      setItem.mockRestore();
    }
  });
});
