import { NextResponse } from "next/server";
import { parseMediaKind } from "@/lib/media";
import { getRequestLogger } from "../logging/api-logging";
import { getFilterOptions } from "../services/media-picker.service";

/**
 * GET /api/jellyfin/filters?type=movie|series
 * (also accepts ?kind=…). Thin HTTP layer over the picker service.
 */
export async function getFilters(req: Request): Promise<NextResponse> {
  const log = getRequestLogger();
  const startedAt = Date.now();
  try {
    const { searchParams } = new URL(req.url);
    const kind = parseMediaKind(searchParams.get("type") ?? searchParams.get("kind"));
    log.debug({ kind }, "filters requested");
    const filters = await getFilterOptions(kind);
    log.info(
      { kind, total: filters.total, durationMs: Date.now() - startedAt },
      "filters loaded"
    );
    return NextResponse.json(filters);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    log.error(
      { err, durationMs: Date.now() - startedAt, error: message },
      "filters request failed"
    );
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
