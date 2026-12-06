import { NextResponse } from "next/server";
import { parseMediaKind } from "@/lib/media";
import { getFilterOptions } from "../services/media-picker.service";

/**
 * GET /api/jellyfin/filters?type=movie|series
 * (also accepts ?kind=…). Thin HTTP layer over the picker service.
 */
export async function getFilters(req: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(req.url);
    const kind = parseMediaKind(searchParams.get("type") ?? searchParams.get("kind"));
    return NextResponse.json(await getFilterOptions(kind));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
