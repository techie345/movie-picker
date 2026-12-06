import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFilterOptions } from "../services/media-picker.service";
import { getFilters } from "./filters.controller";

vi.mock("../services/media-picker.service", () => ({
  getFilterOptions: vi.fn(),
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

const mockGetFilterOptions = vi.mocked(getFilterOptions);

const options = {
  total: 2,
  genres: [{ name: "Drama", count: 2 }],
  decades: [{ name: "2020s", count: 2 }],
  ratings: [{ name: "8+", count: 2 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetFilterOptions.mockResolvedValue(options);
});

function req(path: string) {
  return new Request(`http://localhost${path}`);
}

describe("getFilters controller", () => {
  it("defaults to movies", async () => {
    const res = await getFilters(req("/api/jellyfin/filters"));
    expect(mockGetFilterOptions).toHaveBeenCalledWith("movie");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(options);
  });

  it("selects series via ?type= and the ?kind= alias (incl. show/tv)", async () => {
    await getFilters(req("/api/jellyfin/filters?type=series"));
    expect(mockGetFilterOptions).toHaveBeenLastCalledWith("series");
    await getFilters(req("/api/jellyfin/filters?kind=show"));
    expect(mockGetFilterOptions).toHaveBeenLastCalledWith("series");
    await getFilters(req("/api/jellyfin/filters?type=tv"));
    expect(mockGetFilterOptions).toHaveBeenLastCalledWith("series");
    await getFilters(req("/api/jellyfin/filters?type=movie"));
    expect(mockGetFilterOptions).toHaveBeenLastCalledWith("movie");
  });

  it("prefers ?type= over ?kind= when both are present", async () => {
    await getFilters(req("/api/jellyfin/filters?type=movie&kind=series"));
    expect(mockGetFilterOptions).toHaveBeenCalledWith("movie");
  });

  it("maps service errors to 500 { error }", async () => {
    mockGetFilterOptions.mockRejectedValue(new Error("jellyfin down"));
    const res = await getFilters(req("/api/jellyfin/filters"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "jellyfin down" });
  });

  it("falls back to 'Unknown error' for non-Error throws", async () => {
    mockGetFilterOptions.mockRejectedValue("boom");
    const res = await getFilters(req("/api/jellyfin/filters"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Unknown error" });
  });

  it("logs the loaded filter total on success", async () => {
    await getFilters(req("/api/jellyfin/filters?type=series"));
    expect(mockLog.info).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "series",
        total: 2,
        durationMs: expect.any(Number),
      }),
      "filters loaded"
    );
  });

  it("logs the original error on failure", async () => {
    const failure = new Error("jellyfin down");
    mockGetFilterOptions.mockRejectedValue(failure);
    await getFilters(req("/api/jellyfin/filters"));
    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: failure,
        error: "jellyfin down",
        durationMs: expect.any(Number),
      }),
      "filters request failed"
    );
  });
});
