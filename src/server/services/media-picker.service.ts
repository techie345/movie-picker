import type { MediaItem, MediaKind, MediaPickFilters } from "@/lib/media";
import { buildImageUrl, fetchItems } from "../jellyfin/jellyfin-client";

/**
 * Picker domain logic: grouping, filtering/exclusion and random picks,
 * plus the two library use-cases the controllers expose
 * (filter options and a pick). HTTP concerns live in the controllers.
 */

export type FilterOption = { name: string; count: number };

export type FilterOptions = {
  total: number;
  genres: FilterOption[];
  decades: FilterOption[];
  ratings: FilterOption[];
};

export type PickedItem = MediaItem & { imageUrl: string | null };

export type PickTitleResult = {
  kind: MediaKind;
  pick: PickedItem | null;
  /** Candidates left after filters AND exclusions. */
  matchedCount: number;
  /** Candidates after filters, before exclusions. */
  totalMatched: number;
  /** Titles removed by `excludeIds` (usually the locally watched list). */
  excludedCount: number;
  groups: {
    byGenre: Record<string, number>;
    byDecade: Record<string, number>;
    byRating: Record<string, number>;
  };
};

export function deriveDecade(year?: number): string | null {
  if (!year) return null;
  const d = Math.floor(year / 10) * 10;
  return `${d}s`;
}

export function ratingBucket(rating?: number): string {
  if (rating == null) return "Unrated";
  if (rating >= 8) return "8+";
  if (rating >= 7) return "7-7.9";
  if (rating >= 6) return "6-6.9";
  if (rating >= 5) return "5-5.9";
  return "Below 5";
}

export function groupItems(items: MediaItem[]) {
  const byGenre: Record<string, MediaItem[]> = {};
  const byDecade: Record<string, MediaItem[]> = {};
  const byRating: Record<string, MediaItem[]> = {};

  for (const m of items) {
    for (const g of m.Genres?.length ? m.Genres : ["Unknown"]) {
      (byGenre[g] ??= []).push(m);
    }
    const dec = deriveDecade(m.ProductionYear) ?? "Unknown";
    (byDecade[dec] ??= []).push(m);
    const rb = ratingBucket(m.CommunityRating);
    (byRating[rb] ??= []).push(m);
  }

  return { byGenre, byDecade, byRating };
}

function summarizeGroups(groups: ReturnType<typeof groupItems>) {
  const summarize = (g: Record<string, MediaItem[]>) =>
    Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length]));
  return {
    byGenre: summarize(groups.byGenre),
    byDecade: summarize(groups.byDecade),
    byRating: summarize(groups.byRating),
  };
}

/** Genre/decade/rating filters only; exclusions are applied separately. */
export function filterItems(
  items: MediaItem[],
  filters: MediaPickFilters
): MediaItem[] {
  return items.filter((m) => {
    if (filters.genres?.length) {
      const mg = new Set(m.Genres ?? []);
      if (!filters.genres.some((g) => mg.has(g))) return false;
    }
    if (filters.decade) {
      if (deriveDecade(m.ProductionYear) !== filters.decade) return false;
    }
    if (filters.minRating != null) {
      if ((m.CommunityRating ?? 0) < filters.minRating) return false;
    }
    return true;
  });
}

export function excludeItems(
  items: MediaItem[],
  excludeIds?: string[]
): MediaItem[] {
  if (!excludeIds?.length) return items;
  const excluded = new Set(excludeIds);
  return items.filter((m) => !excluded.has(m.Id));
}

export function pickRandomItem(items: MediaItem[]): MediaItem | null {
  if (!items.length) return null;
  return items[Math.floor(Math.random() * items.length)];
}

/** Build the genre/decade/rating options offered in the UI for a library. */
export function buildFilterOptions(items: MediaItem[]): FilterOptions {
  const groups = groupItems(items);
  const genres = Object.keys(groups.byGenre).sort((a, b) =>
    a.localeCompare(b)
  );
  const decades = Object.keys(groups.byDecade)
    .filter((d) => d !== "Unknown")
    .sort();
  if (groups.byDecade.Unknown) decades.push("Unknown");

  return {
    total: items.length,
    genres: genres.map((g) => ({ name: g, count: groups.byGenre[g].length })),
    decades: decades.map((d) => ({
      name: d,
      count: groups.byDecade[d].length,
    })),
    ratings: Object.entries(groups.byRating)
      .map(([name, list]) => ({ name, count: list.length }))
      .sort((a, b) => b.name.localeCompare(a.name)),
  };
}

export async function getFilterOptions(
  kind: MediaKind
): Promise<FilterOptions> {
  return buildFilterOptions(await fetchItems(kind));
}

export async function pickTitle(
  kind: MediaKind,
  filters: MediaPickFilters
): Promise<PickTitleResult> {
  const matched = filterItems(await fetchItems(kind), filters);
  const candidates = excludeItems(matched, filters.excludeIds);
  const picked = pickRandomItem(candidates);

  return {
    kind,
    pick: picked ? { ...picked, imageUrl: buildImageUrl(picked) } : null,
    matchedCount: candidates.length,
    totalMatched: matched.length,
    excludedCount: matched.length - candidates.length,
    groups: summarizeGroups(groupItems(candidates)),
  };
}
