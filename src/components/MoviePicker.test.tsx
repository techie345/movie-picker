// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MoviePicker from "./MoviePicker";
import { WATCHED_STORAGE_KEY, type WatchedEntry } from "@/lib/watched";

const movieFilters = {
  total: 2,
  genres: [
    { name: "Comedy", count: 1 },
    { name: "Drama", count: 2 },
  ],
  decades: [{ name: "1990s", count: 2 }],
  ratings: [{ name: "8+", count: 1 }],
};

const seriesFilters = {
  total: 2,
  genres: [
    { name: "Drama", count: 1 },
    { name: "Sci-Fi", count: 1 },
  ],
  decades: [{ name: "2020s", count: 2 }],
  ratings: [{ name: "8+", count: 2 }],
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status < 400,
    status,
    json: async () => body,
  } as Response;
}

const moviePick = {
  kind: "movie",
  pick: {
    Id: "m1",
    Name: "Movie One",
    Kind: "movie",
    ProductionYear: 1999,
    Genres: ["Drama"],
    CommunityRating: 9,
    OfficialRating: "PG-13",
    RunTimeTicks: 72000000000,
    imageUrl: null,
  },
  matchedCount: 2,
  totalMatched: 2,
  excludedCount: 0,
  groups: { byGenre: { Drama: 2 }, byDecade: { "1990s": 2 }, byRating: { "8+": 1 } },
};

const moviePick2 = {
  ...moviePick,
  pick: { ...moviePick.pick, Id: "m2", Name: "Movie Two", ProductionYear: 2010 },
};

const seriesPick = {
  kind: "series",
  pick: {
    Id: "s1",
    Name: "Show One",
    Kind: "series",
    ProductionYear: 2020,
    Genres: ["Drama"],
    CommunityRating: 8,
    OfficialRating: "TV-MA",
    ChildCount: 3,
    Status: "Continuing",
    imageUrl: null,
  },
  matchedCount: 2,
  totalMatched: 2,
  excludedCount: 0,
  groups: { byGenre: { Drama: 1 }, byDecade: { "2020s": 2 }, byRating: { "8+": 2 } },
};

let pickResponses: unknown[] = [];
let filtersShouldFail = false;

const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("/api/jellyfin/filters")) {
    if (filtersShouldFail) return jsonResponse({ error: "jellyfin down" }, 500);
    return jsonResponse(url.includes("type=series") ? seriesFilters : movieFilters);
  }
  if (url.includes("/api/jellyfin/pick")) {
    const body = pickResponses.length ? pickResponses.shift() : moviePick;
    if (
      body !== null &&
      typeof body === "object" &&
      "__status" in body &&
      "__body" in body
    ) {
      const b = body as { __status: number; __body: unknown };
      return jsonResponse(b.__body, b.__status);
    }
    return jsonResponse(body);
  }
  throw new Error(`Unexpected fetch: ${url} ${init?.method ?? "GET"}`);
});

function lastPickBody(): Record<string, unknown> {
  const pickCalls = fetchMock.mock.calls.filter(([url]) =>
    String(url).includes("/api/jellyfin/pick")
  );
  const [, init] = pickCalls.at(-1) ?? [];
  return JSON.parse(String(init?.body)) as Record<string, unknown>;
}

function storedWatched(): WatchedEntry[] {
  const raw = window.localStorage.getItem(WATCHED_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as WatchedEntry[]) : [];
}

function seedWatched(entries: WatchedEntry[]) {
  window.localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(entries));
}

const seededMovie: WatchedEntry = {
  id: "m9",
  name: "Seeded Movie",
  kind: "movie",
  year: 1990,
  watchedAt: "2026-01-01T00:00:00.000Z",
};

async function renderAndLoad() {
  render(<MoviePicker />);
  await screen.findByRole("button", { name: /pick a movie/i });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  pickResponses = [];
  filtersShouldFail = false;
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MoviePicker", () => {
  it("loads movie filters and renders the picker controls", async () => {
    await renderAndLoad();

    expect(
      screen.getByText((content) => content.includes("2 movies found"))
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/jellyfin/filters?type=movie",
      expect.objectContaining({ cache: "no-store" })
    );
    expect(screen.getByRole("button", { name: /drama/i })).toBeTruthy();
    expect(screen.getByText("Watched (0)")).toBeTruthy();
    expect(
      screen.getByText(/nothing watched yet/i)
    ).toBeTruthy();
  });

  it("shows a connection error when filters fail to load", async () => {
    filtersShouldFail = true;
    render(<MoviePicker />);

    expect(await screen.findByText("Could not connect to Jellyfin")).toBeTruthy();
    expect(screen.getByText("jellyfin down")).toBeTruthy();
  });

  it("picks a movie, marks it watched (persisted), and excludes it next pick", async () => {
    pickResponses = [moviePick, moviePick2];
    await renderAndLoad();

    fireEvent.click(screen.getByRole("button", { name: /pick a movie/i }));
    expect(await screen.findByText("Movie One")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /mark as watched/i }));

    const stored = storedWatched();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: "m1", kind: "movie", name: "Movie One" });
    expect(
      screen.getByRole("button", { name: /watched — click to undo/i })
    ).toBeTruthy();
    expect(screen.getByText("Watched (1)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /pick another movie/i }));
    expect(await screen.findByText("Movie Two")).toBeTruthy();
    expect(lastPickBody().kind).toBe("movie");
    expect(lastPickBody().excludeIds).toEqual(["m1"]);
  });

  it("undoes watched from the pick card", async () => {
    pickResponses = [moviePick];
    await renderAndLoad();
    fireEvent.click(screen.getByRole("button", { name: /pick a movie/i }));
    await screen.findByText("Movie One");

    fireEvent.click(screen.getByRole("button", { name: /mark as watched/i }));
    expect(storedWatched()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /watched — click to undo/i }));
    expect(storedWatched()).toEqual([]);
    expect(screen.getByText("Watched (0)")).toBeTruthy();
  });

  it("sends selected genres/decade/rating and honours the exclude-watched toggle", async () => {
    seedWatched([seededMovie]);
    await renderAndLoad();

    expect(
      screen.getByText((content) => content.includes("1 watched will be excluded"))
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /drama/i }));
    const [decadeSelect, ratingSelect] = screen.getAllByRole("combobox");
    fireEvent.change(decadeSelect, { target: { value: "1990s" } });
    fireEvent.change(ratingSelect, { target: { value: "8" } });

    pickResponses = [moviePick];
    fireEvent.click(screen.getByRole("button", { name: /pick a movie/i }));
    await screen.findByText("Movie One");
    expect(lastPickBody()).toMatchObject({
      kind: "movie",
      genres: ["Drama"],
      decade: "1990s",
      minRating: 8,
      excludeIds: ["m9"],
    });

    // Untick "Exclude watched" -> no exclusions are sent.
    fireEvent.click(screen.getByRole("checkbox"));
    pickResponses = [moviePick2];
    fireEvent.click(screen.getByRole("button", { name: /pick another movie/i }));
    await screen.findByText("Movie Two");
    expect(lastPickBody().excludeIds).toBeUndefined();
  });

  it("switches to TV shows, shows seasons/status, and marks shows watched", async () => {
    await renderAndLoad();

    fireEvent.click(screen.getByRole("button", { name: "TV Shows" }));
    expect(
      await screen.findByText((content) => content.includes("2 shows found"))
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/jellyfin/filters?type=series",
      expect.objectContaining({ cache: "no-store" })
    );

    pickResponses = [seriesPick];
    fireEvent.click(screen.getByRole("button", { name: /pick a show/i }));
    expect(await screen.findByText("Show One")).toBeTruthy();
    expect(screen.getByText("3 seasons")).toBeTruthy();
    expect(screen.getByText("Continuing")).toBeTruthy();
    expect(screen.getByText("TV Show", { exact: true })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /mark as watched/i }));
    expect(storedWatched()[0]).toMatchObject({ id: "s1", kind: "series" });

    // Switching back clears the current pick (the show stays in the
    // watched panel, which lists both media types).
    fireEvent.click(screen.getByRole("button", { name: "Movies" }));
    await screen.findByRole("button", { name: /pick a movie/i });
    expect(screen.queryByRole("heading", { name: /show one/i })).toBeNull();
    expect(screen.getByText("Show One")).toBeTruthy();
  });

  it("removes watched entries from the panel", async () => {
    seedWatched([seededMovie]);
    await renderAndLoad();

    expect(screen.getByText("Watched (1)")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /remove seeded movie from watched/i })
    );

    expect(storedWatched()).toEqual([]);
    expect(screen.getByText("Watched (0)")).toBeTruthy();
    expect(screen.queryByText("Seeded Movie")).toBeNull();
  });

  it("clears all watched only after confirmation", async () => {
    seedWatched([
      seededMovie,
      { ...seededMovie, id: "s9", name: "Seeded Show", kind: "series" },
    ]);
    await renderAndLoad();
    expect(screen.getByText("Watched (2)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(storedWatched()).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(storedWatched()).toEqual([]);
    expect(screen.getByText("Watched (0)")).toBeTruthy();
  });

  it("displays the server message when nothing can be picked", async () => {
    pickResponses = [
      {
        kind: "series",
        pick: null,
        matchedCount: 0,
        totalMatched: 2,
        excludedCount: 2,
        message:
          'All 2 matching shows are already in your watched list. Untick "Exclude watched" to include them again.',
        groups: { byGenre: {}, byDecade: {}, byRating: {} },
      },
    ];
    await renderAndLoad();
    fireEvent.click(screen.getByRole("button", { name: "TV Shows" }));
    await screen.findByRole("button", { name: /pick a show/i });

    fireEvent.click(screen.getByRole("button", { name: /pick a show/i }));
    expect(await screen.findByText(/already in your watched list/i)).toBeTruthy();
  });

  it("shows pick errors inline without losing the filters", async () => {
    pickResponses = [{ __status: 500, __body: { error: "pick failed" } }];
    await renderAndLoad();

    fireEvent.click(screen.getByRole("button", { name: /pick a movie/i }));
    expect(await screen.findByText("pick failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: /drama/i })).toBeTruthy();
  });
});
