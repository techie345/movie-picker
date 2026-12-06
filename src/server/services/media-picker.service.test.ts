import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@/lib/media";
import { buildImageUrl, fetchItems } from "../jellyfin/jellyfin-client";
import {
  buildFilterOptions,
  deriveDecade,
  excludeItems,
  filterItems,
  getFilterOptions,
  groupItems,
  pickRandomItem,
  pickTitle,
  ratingBucket,
} from "./media-picker.service";

vi.mock("../jellyfin/jellyfin-client", () => ({
  fetchItems: vi.fn(),
  buildImageUrl: vi.fn(),
}));

const mockFetchItems = vi.mocked(fetchItems);
const mockBuildImageUrl = vi.mocked(buildImageUrl);

const item = (overrides: Partial<MediaItem> & { Id: string }): MediaItem => ({
  Name: `Title ${overrides.Id}`,
  Kind: "movie",
  ...overrides,
});

const movies: MediaItem[] = [
  item({ Id: "m1", Name: "Drama One", Genres: ["Drama"], ProductionYear: 1999, CommunityRating: 9 }),
  item({ Id: "m2", Name: "Comedy One", Genres: ["Comedy"], ProductionYear: 2010, CommunityRating: 6 }),
  item({ Id: "m3", Name: "Drama Two", Genres: ["Drama", "Romance"], ProductionYear: 1995, CommunityRating: 7.5 }),
];

const shows: MediaItem[] = [
  item({ Id: "s1", Name: "Show One", Kind: "series", Genres: ["Drama"], ProductionYear: 2020, CommunityRating: 8, ChildCount: 3, Status: "Continuing" }),
  item({ Id: "s2", Name: "Show Two", Kind: "series", Genres: ["Sci-Fi"], ProductionYear: 2023, CommunityRating: 9, ChildCount: 2, Status: "Ended" }),
];

beforeEach(() => {
  vi.clearAllMocks();
  mockBuildImageUrl.mockImplementation((i) => `http://jellyfin/Items/${i.Id}/Images/Primary`);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deriveDecade / ratingBucket", () => {
  it("derives decades and handles missing years", () => {
    expect(deriveDecade(1999)).toBe("1990s");
    expect(deriveDecade(1990)).toBe("1990s");
    expect(deriveDecade(2000)).toBe("2000s");
    expect(deriveDecade(undefined)).toBeNull();
    expect(deriveDecade(0)).toBeNull();
  });

  it("buckets ratings at the boundaries", () => {
    expect(ratingBucket(undefined)).toBe("Unrated");
    expect(ratingBucket(10)).toBe("8+");
    expect(ratingBucket(8)).toBe("8+");
    expect(ratingBucket(7.9)).toBe("7-7.9");
    expect(ratingBucket(7)).toBe("7-7.9");
    expect(ratingBucket(6.9)).toBe("6-6.9");
    expect(ratingBucket(5)).toBe("5-5.9");
    expect(ratingBucket(4.9)).toBe("Below 5");
    expect(ratingBucket(0)).toBe("Below 5");
  });
});

describe("filterItems", () => {
  it("returns everything with no filters", () => {
    expect(filterItems(movies, {})).toHaveLength(3);
    expect(filterItems(movies, { genres: [] })).toHaveLength(3);
  });

  it("matches ANY selected genre", () => {
    expect(filterItems(movies, { genres: ["Drama"] }).map((m) => m.Id)).toEqual(["m1", "m3"]);
    expect(filterItems(movies, { genres: ["Comedy", "Romance"] }).map((m) => m.Id)).toEqual(["m2", "m3"]);
    expect(filterItems(movies, { genres: ["Horror"] })).toEqual([]);
  });

  it("filters by decade", () => {
    expect(filterItems(movies, { decade: "1990s" }).map((m) => m.Id)).toEqual(["m1", "m3"]);
    expect(filterItems(movies, { decade: "2010s" }).map((m) => m.Id)).toEqual(["m2"]);
  });

  it("filters by minimum rating, treating missing ratings as 0", () => {
    expect(filterItems(movies, { minRating: 8 }).map((m) => m.Id)).toEqual(["m1"]);
    const unrated = [item({ Id: "u1" })];
    expect(filterItems(unrated, { minRating: 1 })).toEqual([]);
    expect(filterItems(unrated, {})).toHaveLength(1);
  });

  it("combines filters", () => {
    expect(
      filterItems(movies, { genres: ["Drama"], decade: "1990s", minRating: 8 }).map((m) => m.Id)
    ).toEqual(["m1"]);
  });
});

describe("excludeItems", () => {
  it("is a pass-through without ids", () => {
    expect(excludeItems(movies)).toBe(movies);
    expect(excludeItems(movies, [])).toBe(movies);
  });

  it("removes watched ids and ignores unknown ones", () => {
    expect(excludeItems(movies, ["m1", "nope"]).map((m) => m.Id)).toEqual(["m2", "m3"]);
    expect(excludeItems(movies, ["m1", "m2", "m3"])).toEqual([]);
  });
});

describe("pickRandomItem", () => {
  it("returns null for an empty list", () => {
    expect(pickRandomItem([])).toBeNull();
  });

  it("picks by Math.random index", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(pickRandomItem(movies)?.Id).toBe("m1");
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    expect(pickRandomItem(movies)?.Id).toBe("m3");
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    expect(pickRandomItem([movies[0]])?.Id).toBe("m1");
  });
});

describe("groupItems / buildFilterOptions", () => {
  it("groups with Unknown fallbacks for genre and decade", () => {
    const groups = groupItems([item({ Id: "x1" }), ...movies]);
    expect(groups.byGenre.Unknown).toHaveLength(1);
    expect(groups.byDecade.Unknown).toHaveLength(1);
    expect(groups.byGenre.Drama).toHaveLength(2);
    expect(groups.byRating.Unrated).toHaveLength(1);
  });

  it("builds sorted filter options with Unknown decade last", () => {
    const options = buildFilterOptions([
      ...movies,
      item({ Id: "x1", CommunityRating: 4 }),
      item({ Id: "x2", CommunityRating: 5.5, ProductionYear: 2001 }),
    ]);
    expect(options.total).toBe(5);
    expect(options.genres.map((g) => g.name)).toEqual(["Comedy", "Drama", "Romance", "Unknown"]);
    expect(options.decades.map((d) => d.name)).toEqual(["1990s", "2000s", "2010s", "Unknown"]);
    // Ratings are sorted by bucket name descending (existing behaviour);
    // this fixture has ratings 9, 6, 7.5, 4, 5.5 across the movies above.
    expect(options.ratings.map((r) => r.name)).toEqual([
      "Below 5",
      "8+",
      "7-7.9",
      "6-6.9",
      "5-5.9",
    ]);
    expect(options.genres.find((g) => g.name === "Drama")?.count).toBe(2);
  });

  it("buildFilterOptions handles an empty library", () => {
    expect(buildFilterOptions([])).toEqual({ total: 0, genres: [], decades: [], ratings: [] });
  });
});

describe("getFilterOptions (service use-case)", () => {
  it("fetches the requested kind and builds its options", async () => {
    mockFetchItems.mockResolvedValue(shows);
    const options = await getFilterOptions("series");
    expect(mockFetchItems).toHaveBeenCalledWith("series");
    expect(options.total).toBe(2);
    expect(options.genres.map((g) => g.name)).toEqual(["Drama", "Sci-Fi"]);
    expect(options.decades).toEqual([{ name: "2020s", count: 2 }]);
  });
});

describe("pickTitle (service use-case)", () => {
  it("picks a movie and attaches its image URL", async () => {
    mockFetchItems.mockResolvedValue(movies);
    vi.spyOn(Math, "random").mockReturnValue(0);
    const result = await pickTitle("movie", {});
    expect(mockFetchItems).toHaveBeenCalledWith("movie");
    expect(result.kind).toBe("movie");
    expect(result.pick?.Id).toBe("m1");
    expect(result.pick?.imageUrl).toBe("http://jellyfin/Items/m1/Images/Primary");
    expect(result.matchedCount).toBe(3);
    expect(result.totalMatched).toBe(3);
    expect(result.excludedCount).toBe(0);
    expect(result.groups.byGenre).toEqual({ Drama: 2, Comedy: 1, Romance: 1 });
  });

  it("excludes watched ids (matchedCount is post-exclusion, groups follow)", async () => {
    mockFetchItems.mockResolvedValue(shows);
    const result = await pickTitle("series", { excludeIds: ["s1"] });
    expect(result.pick?.Id).toBe("s2");
    expect(result.pick?.Kind).toBe("series");
    expect(result.pick?.ChildCount).toBe(2);
    expect(result.matchedCount).toBe(1);
    expect(result.totalMatched).toBe(2);
    expect(result.excludedCount).toBe(1);
    expect(result.groups.byGenre).toEqual({ "Sci-Fi": 1 });
  });

  it("applies filters before exclusion when counting", async () => {
    mockFetchItems.mockResolvedValue(movies);
    // Drama matches m1+m3; m1 watched -> 1 candidate, 1 excluded of 2 matched.
    const result = await pickTitle("movie", { genres: ["Drama"], excludeIds: ["m1"] });
    expect(result.pick?.Id).toBe("m3");
    expect(result.totalMatched).toBe(2);
    expect(result.excludedCount).toBe(1);
    expect(result.matchedCount).toBe(1);
  });

  it("returns a null pick when everything matching is excluded", async () => {
    mockFetchItems.mockResolvedValue(movies);
    const result = await pickTitle("movie", { excludeIds: ["m1", "m2", "m3"] });
    expect(result.pick).toBeNull();
    expect(result.matchedCount).toBe(0);
    expect(result.totalMatched).toBe(3);
    expect(result.excludedCount).toBe(3);
    expect(result.groups).toEqual({ byGenre: {}, byDecade: {}, byRating: {} });
  });

  it("returns a null pick when no titles match the filters", async () => {
    mockFetchItems.mockResolvedValue(movies);
    const result = await pickTitle("movie", { genres: ["Horror"] });
    expect(result.pick).toBeNull();
    expect(result.totalMatched).toBe(0);
    expect(result.excludedCount).toBe(0);
  });
});
