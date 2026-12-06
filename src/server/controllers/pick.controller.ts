import { NextResponse } from "next/server";
import { mediaKindLabels, parseMediaKind, type MediaPickFilters } from "@/lib/media";
import { getRequestLogger } from "../logging/api-logging";
import { pickTitle } from "../services/media-picker.service";

/**
 * POST /api/jellyfin/pick
 * Body: { kind?, genres?, decade?, minRating?, excludeIds? }
 * (`type` is accepted as an alias for `kind`.) All input is validated
 * here; the service assumes sane filters.
 */

const MAX_EXCLUDED_IDS = 2000;
const MAX_ID_LENGTH = 128;

function sanitizeExcludeIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || entry.length === 0 || entry.length > MAX_ID_LENGTH) {
      continue;
    }
    if (seen.has(entry)) continue;
    seen.add(entry);
    ids.push(entry);
    if (ids.length >= MAX_EXCLUDED_IDS) break;
  }
  return ids.length ? ids : undefined;
}

function sanitizeFilters(body: Record<string, unknown>): MediaPickFilters {
  const filters: MediaPickFilters = {};

  if (Array.isArray(body.genres)) {
    const genres = body.genres.filter(
      (g): g is string => typeof g === "string" && g.length > 0
    );
    if (genres.length) filters.genres = genres;
  }
  if (typeof body.decade === "string" && body.decade) {
    filters.decade = body.decade;
  }
  if (typeof body.minRating === "number" && Number.isFinite(body.minRating)) {
    filters.minRating = body.minRating;
  }

  const excludeIds = sanitizeExcludeIds(body.excludeIds);
  if (excludeIds) filters.excludeIds = excludeIds;

  return filters;
}

export async function pick(req: Request): Promise<NextResponse> {
  const log = getRequestLogger();
  const startedAt = Date.now();
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const kind = parseMediaKind(body.kind ?? body.type);
    const filters = sanitizeFilters(body);
    // Log the filters and how many ids were excluded, never the ids themselves.
    const { excludeIds, ...publicFilters } = filters;
    const excludeCount = excludeIds?.length ?? 0;
    log.debug({ kind, filters: publicFilters, excludeCount }, "pick requested");

    const result = await pickTitle(kind, filters);
    const durationMs = Date.now() - startedAt;

    if (!result.pick) {
      log.info(
        {
          kind,
          filters: publicFilters,
          excludeCount,
          totalMatched: result.totalMatched,
          excludedCount: result.excludedCount,
          matchedCount: result.matchedCount,
          pick: null,
          durationMs,
        },
        "pick completed without a match"
      );
      const { plural } = mediaKindLabels(kind);
      const message =
        result.totalMatched > 0 && result.excludedCount > 0
          ? `All ${result.totalMatched} matching ${plural} are already in your watched list. Untick "Exclude watched" to include them again.`
          : `No ${plural} match your filters.`;
      return NextResponse.json({ ...result, message });
    }

    log.info(
      {
        kind,
        filters: publicFilters,
        excludeCount,
        totalMatched: result.totalMatched,
        excludedCount: result.excludedCount,
        matchedCount: result.matchedCount,
        pickId: result.pick.Id,
        pickName: result.pick.Name,
        durationMs,
      },
      "pick completed"
    );
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    log.error(
      { err, durationMs: Date.now() - startedAt, error: message },
      "pick request failed"
    );
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
