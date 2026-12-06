import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PickTitleResult } from "../services/media-picker.service";
import { pickTitle } from "../services/media-picker.service";
import { pick } from "./pick.controller";

vi.mock("../services/media-picker.service", () => ({
  pickTitle: vi.fn(),
}));

const { mockLog } = vi.hoisted(() => ({
  mockLog: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../logging/api-logging", () => ({
  getRequestLogger: () => mockLog,
}));

const mockPickTitle = vi.mocked(pickTitle);

function result(overrides: Partial<PickTitleResult> = {}): PickTitleResult {
  return {
    kind: "movie",
    pick: { Id: "m1", Name: "Movie One", Kind: "movie", imageUrl: null },
    matchedCount: 1,
    totalMatched: 3,
    excludedCount: 2,
    groups: { byGenre: { Drama: 1 }, byDecade: {}, byRating: {} },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPickTitle.mockResolvedValue(result());
});

function req(body: unknown) {
  return new Request("http://localhost/api/jellyfin/pick", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("pick controller", () => {
  it("returns the service result on success", async () => {
    const res = await pick(req({ kind: "movie" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result());
    expect(mockPickTitle).toHaveBeenCalledWith("movie", {});
  });

  it("parses kind, the type alias, and defaults to movie", async () => {
    await pick(req({ kind: "series" }));
    expect(mockPickTitle).toHaveBeenLastCalledWith("series", expect.anything());

    await pick(req({ type: "show" }));
    expect(mockPickTitle).toHaveBeenLastCalledWith("series", expect.anything());

    await pick(req({}));
    expect(mockPickTitle).toHaveBeenLastCalledWith("movie", expect.anything());

    await pick(req({ kind: "nonsense" }));
    expect(mockPickTitle).toHaveBeenLastCalledWith("movie", expect.anything());
  });

  it("sanitizes genres, decade, and minRating", async () => {
    await pick(
      req({
        genres: ["Drama", 42, "", null, "Comedy"],
        decade: "1990s",
        minRating: 7.5,
      })
    );
    expect(mockPickTitle).toHaveBeenCalledWith("movie", {
      genres: ["Drama", "Comedy"],
      decade: "1990s",
      minRating: 7.5,
    });
  });

  it("drops empty decade, non-number minRating, and non-array genres", async () => {
    await pick(req({ genres: "Drama", decade: "", minRating: "8" }));
    expect(mockPickTitle).toHaveBeenCalledWith("movie", {});
  });

  it("sanitizes excludeIds: dedupes, drops non-strings/empty/overlong, caps at 2000", async () => {
    const longId = "x".repeat(129);
    const exactId = "y".repeat(128);
    await pick(
      req({ excludeIds: ["m1", "m1", 42, null, "", longId, exactId, "m2"] })
    );
    expect(mockPickTitle).toHaveBeenCalledWith("movie", {
      excludeIds: ["m1", exactId, "m2"],
    });

    const many = Array.from({ length: 2005 }, (_, i) => `id-${i}`);
    await pick(req({ excludeIds: many }));
    const [, filters] = mockPickTitle.mock.calls.at(-1) ?? [];
    expect(filters?.excludeIds).toHaveLength(2000);
    expect(filters?.excludeIds?.at(-1)).toBe("id-1999");
  });

  it("omits excludeIds when the sanitized list is empty", async () => {
    await pick(req({ excludeIds: "m1" }));
    expect(mockPickTitle).toHaveBeenCalledWith("movie", {});
    await pick(req({ excludeIds: [42, ""] }));
    expect(mockPickTitle).toHaveBeenLastCalledWith("movie", {});
  });

  it("tolerates a missing/invalid JSON body", async () => {
    const res = await pick(req("not json"));
    expect(res.status).toBe(200);
    expect(mockPickTitle).toHaveBeenCalledWith("movie", {});
  });

  it("explains when all matches are watched (series pluralization)", async () => {
    mockPickTitle.mockResolvedValue(
      result({
        kind: "series",
        pick: null,
        matchedCount: 0,
        totalMatched: 3,
        excludedCount: 3,
      })
    );
    const res = await pick(req({ kind: "series", excludeIds: ["s1"] }));
    const body = await res.json();
    expect(body.pick).toBeNull();
    expect(body.message).toBe(
      'All 3 matching shows are already in your watched list. Untick "Exclude watched" to include them again.'
    );
  });

  it("uses the generic message when nothing was excluded", async () => {
    mockPickTitle.mockResolvedValue(
      result({ pick: null, matchedCount: 0, totalMatched: 0, excludedCount: 0 })
    );
    const res = await pick(req({ kind: "movie" }));
    expect((await res.json()).message).toBe("No movies match your filters.");

    mockPickTitle.mockResolvedValue(
      result({ pick: null, matchedCount: 0, totalMatched: 2, excludedCount: 0 })
    );
    const res2 = await pick(req({ kind: "movie" }));
    expect((await res2.json()).message).toBe("No movies match your filters.");
  });

  it("maps service errors to 500 { error }", async () => {
    mockPickTitle.mockRejectedValue(new Error("jellyfin down"));
    const res = await pick(req({}));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "jellyfin down" });

    mockPickTitle.mockRejectedValue("boom");
    const res2 = await pick(req({}));
    expect(res2.status).toBe(500);
    expect(await res2.json()).toEqual({ error: "Unknown error" });
  });

  it("logs the pick outcome (without the excluded ids themselves)", async () => {
    await pick(req({ kind: "movie", genres: ["Drama"], excludeIds: ["m1", "s1"] }));

    expect(mockLog.debug).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "movie",
        filters: { genres: ["Drama"] },
        excludeCount: 2,
      }),
      "pick requested"
    );
    expect(mockLog.info).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "movie",
        pickId: "m1",
        pickName: "Movie One",
        totalMatched: 3,
        excludedCount: 2,
        durationMs: expect.any(Number),
      }),
      "pick completed"
    );
    // The picked id is logged on purpose; the excluded ids are not.
    expect(JSON.stringify(mockLog.info.mock.calls)).not.toContain('"s1"');
    expect(JSON.stringify(mockLog.debug.mock.calls)).not.toContain('"m1"');
    expect(JSON.stringify(mockLog.debug.mock.calls)).not.toContain('"s1"');
  });

  it("logs errors with the original error before mapping them to a 500", async () => {
    const failure = new Error("jellyfin down");
    mockPickTitle.mockRejectedValue(failure);
    await pick(req({}));

    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: failure,
        error: "jellyfin down",
        durationMs: expect.any(Number),
      }),
      "pick request failed"
    );
  });
});
