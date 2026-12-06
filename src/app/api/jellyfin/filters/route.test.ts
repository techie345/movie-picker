import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFilters } from "@/server/controllers/filters.controller";
import { GET } from "./route";

vi.mock("@/server/controllers/filters.controller", () => ({
  getFilters: vi.fn(),
}));

const mockGetFilters = vi.mocked(getFilters);

beforeEach(() => vi.clearAllMocks());

describe("GET /api/jellyfin/filters route", () => {
  it("delegates to the filters controller with the request", async () => {
    const sentinel = NextResponse.json({ ok: true });
    mockGetFilters.mockResolvedValue(sentinel);
    const req = new Request("http://localhost/api/jellyfin/filters?type=series");

    const res = await GET(req);

    expect(mockGetFilters).toHaveBeenCalledWith(req);
    expect(res).toBe(sentinel);
  });
});
