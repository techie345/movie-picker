import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pick } from "@/server/controllers/pick.controller";
import { POST } from "./route";

vi.mock("@/server/controllers/pick.controller", () => ({
  pick: vi.fn(),
}));

const mockPick = vi.mocked(pick);

beforeEach(() => vi.clearAllMocks());

describe("POST /api/jellyfin/pick route", () => {
  it("delegates to the pick controller with the request", async () => {
    const sentinel = NextResponse.json({ ok: true });
    mockPick.mockResolvedValue(sentinel);
    const req = new Request("http://localhost/api/jellyfin/pick", { method: "POST" });

    const res = await POST(req);

    expect(mockPick).toHaveBeenCalledWith(req);
    expect(res).toBe(sentinel);
  });
});
