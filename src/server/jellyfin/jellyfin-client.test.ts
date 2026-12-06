import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import type { MediaItem } from "@/lib/media";
import { buildImageUrl, fetchItems } from "./jellyfin-client";

const { mockGetItems } = vi.hoisted(() => ({ mockGetItems: vi.fn() }));

const { mockFetchLog, mockRequestLog } = vi.hoisted(() => {
  const fetchLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return {
    mockFetchLog: fetchLog,
    mockRequestLog: { child: vi.fn(() => fetchLog) },
  };
});

vi.mock("../logging/api-logging", () => ({
  getRequestLogger: () => mockRequestLog,
}));

vi.mock("@jellyfin/sdk", () => ({
  Jellyfin: class {
    createApi() {
      return {};
    }
  },
}));

vi.mock("@jellyfin/sdk/lib/utils/api", () => ({
  getLibraryApi: () => ({ getItems: mockGetItems }),
}));

const movieDto = {
  Id: "m1",
  Name: "Movie One",
  Overview: "A drama.",
  ProductionYear: 1999,
  Genres: ["Drama"],
  CommunityRating: 9,
  OfficialRating: "PG-13",
  RunTimeTicks: 72000000000,
  ChildCount: null,
  Status: null,
  ImageTags: { Primary: "tag-m1" },
};

const seriesDto = {
  Id: "s1",
  Name: "Show One",
  Overview: "A show.",
  ProductionYear: 2020,
  Genres: ["Drama"],
  CommunityRating: 8.5,
  OfficialRating: "TV-MA",
  RunTimeTicks: null,
  ChildCount: 3,
  Status: "Continuing",
  ImageTags: { Primary: "tag-s1" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("JELLYFIN_SERVER_URL", "http://jellyfin.example:8096");
  vi.stubEnv("JELLYFIN_API_KEY", "test-key");
  vi.stubEnv("JELLYFIN_USER_ID", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fetchItems", () => {
  it("throws when Jellyfin is not configured", async () => {
    vi.stubEnv("JELLYFIN_SERVER_URL", "");
    await expect(fetchItems("movie")).rejects.toThrow(/Missing Jellyfin configuration/);
    vi.stubEnv("JELLYFIN_SERVER_URL", "http://jellyfin.example:8096");
    vi.stubEnv("JELLYFIN_API_KEY", "");
    await expect(fetchItems("series")).rejects.toThrow(/Missing Jellyfin configuration/);
  });

  it("queries movies and maps DTO fields, dropping nulls to undefined", async () => {
    mockGetItems.mockResolvedValue({ data: { Items: [movieDto] } });
    const items = await fetchItems("movie");

    expect(mockGetItems).toHaveBeenCalledWith(
      expect.objectContaining({
        includeItemTypes: [BaseItemKind.Movie],
        recursive: true,
      })
    );
    expect(items).toEqual([
      {
        Id: "m1",
        Name: "Movie One",
        Kind: "movie",
        Overview: "A drama.",
        ProductionYear: 1999,
        Genres: ["Drama"],
        CommunityRating: 9,
        OfficialRating: "PG-13",
        RunTimeTicks: 72000000000,
        ChildCount: undefined,
        Status: undefined,
        ImageTags: { Primary: "tag-m1" },
      },
    ]);
  });

  it("queries series with the Series item type and keeps show fields", async () => {
    mockGetItems.mockResolvedValue({ data: { Items: [seriesDto] } });
    const items = await fetchItems("series");

    expect(mockGetItems).toHaveBeenCalledWith(
      expect.objectContaining({ includeItemTypes: [BaseItemKind.Series] })
    );
    expect(items[0]).toMatchObject({
      Id: "s1",
      Kind: "series",
      ChildCount: 3,
      Status: "Continuing",
      RunTimeTicks: undefined,
    });
  });

  it("passes the configured user id through, and omits it when unset", async () => {
    mockGetItems.mockResolvedValue({ data: { Items: [] } });
    await fetchItems("movie");
    expect(mockGetItems).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: undefined })
    );

    vi.stubEnv("JELLYFIN_USER_ID", "user-123");
    await fetchItems("movie");
    expect(mockGetItems).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: "user-123" })
    );
  });

  it("drops items without an id or name and tolerates a missing Items list", async () => {
    mockGetItems.mockResolvedValue({
      data: { Items: [{ Name: "No Id" }, { Id: "x" }, movieDto] },
    });
    expect((await fetchItems("movie")).map((i) => i.Id)).toEqual(["m1"]);

    mockGetItems.mockResolvedValue({ data: {} });
    expect(await fetchItems("movie")).toEqual([]);
  });

  it("logs library fetch timing and item count", async () => {
    mockGetItems.mockResolvedValue({ data: { Items: [movieDto] } });
    await fetchItems("movie");

    expect(mockRequestLog.child).toHaveBeenCalledWith({ component: "jellyfin" });
    expect(mockFetchLog.debug).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "movie",
        itemCount: 1,
        durationMs: expect.any(Number),
      }),
      "jellyfin library fetch completed"
    );
  });

  it("logs an upstream failure and rethrows it for the controller", async () => {
    const failure = new Error("jellyfin unreachable");
    mockGetItems.mockRejectedValue(failure);

    await expect(fetchItems("series")).rejects.toThrow("jellyfin unreachable");
    expect(mockFetchLog.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: failure,
        kind: "series",
        durationMs: expect.any(Number),
      }),
      "jellyfin library fetch failed"
    );
  });
});

describe("buildImageUrl", () => {
  const baseItem: MediaItem = { Id: "m1", Name: "Movie One", Kind: "movie" };

  it("builds a poster URL, stripping a trailing slash from the server URL", () => {
    vi.stubEnv("JELLYFIN_SERVER_URL", "http://jellyfin.example:8096/");
    expect(buildImageUrl({ ...baseItem, ImageTags: { Primary: "abc" } })).toBe(
      "http://jellyfin.example:8096/Items/m1/Images/Primary?maxHeight=450&tag=abc"
    );
  });

  it("returns null without a primary image tag or server URL", () => {
    expect(buildImageUrl(baseItem)).toBeNull();
    expect(buildImageUrl({ ...baseItem, ImageTags: {} })).toBeNull();
    vi.stubEnv("JELLYFIN_SERVER_URL", "");
    expect(buildImageUrl({ ...baseItem, ImageTags: { Primary: "abc" } })).toBeNull();
  });
});
