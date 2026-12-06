import { Jellyfin } from "@jellyfin/sdk";
import { getLibraryApi } from "@jellyfin/sdk/lib/utils/api";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { BaseItemKind } from "@jellyfin/sdk/lib/generated-client/models/base-item-kind";
import { ItemFields } from "@jellyfin/sdk/lib/generated-client/models/item-fields";
import { ItemSortBy } from "@jellyfin/sdk/lib/generated-client/models/item-sort-by";
import { SortOrder } from "@jellyfin/sdk/lib/generated-client/models/sort-order";
import type { MediaItem, MediaKind } from "@/lib/media";
import { getRequestLogger } from "../logging/api-logging";

/**
 * Low-level Jellyfin access: config, SDK setup, raw library fetch and
 * DTO -> MediaItem mapping. No filtering/picking policy lives here;
 * see services/media-picker.service.ts.
 */

function getConfig() {
  const baseUrl = process.env.JELLYFIN_SERVER_URL?.replace(/\/$/, "");
  const apiKey = process.env.JELLYFIN_API_KEY;
  const userId = process.env.JELLYFIN_USER_ID;

  if (!baseUrl || !apiKey) {
    throw new Error(
      "Missing Jellyfin configuration. Set JELLYFIN_SERVER_URL and JELLYFIN_API_KEY."
    );
  }

  return { baseUrl, apiKey, userId };
}

function createJellyfinApi() {
  const { baseUrl, apiKey } = getConfig();
  const jellyfin = new Jellyfin({
    clientInfo: { name: "Movie Picker", version: "0.1.0" },
    deviceInfo: { name: "Movie Picker Server", id: "movie-picker-server" },
  });
  return jellyfin.createApi(baseUrl, apiKey);
}

function toMediaItem(item: BaseItemDto, kind: MediaKind): MediaItem | null {
  if (!item.Id || !item.Name) return null;
  return {
    Id: item.Id,
    Name: item.Name,
    Kind: kind,
    Overview: item.Overview ?? undefined,
    ProductionYear: item.ProductionYear ?? undefined,
    Genres: item.Genres ?? undefined,
    CommunityRating: item.CommunityRating ?? undefined,
    OfficialRating: item.OfficialRating ?? undefined,
    RunTimeTicks: item.RunTimeTicks ?? undefined,
    ChildCount: item.ChildCount ?? undefined,
    Status: item.Status ?? undefined,
    ImageTags: item.ImageTags as { Primary?: string } | undefined,
  };
}

/** Fetch every movie ("movie") or TV show/series ("series") in the library. */
export async function fetchItems(kind: MediaKind): Promise<MediaItem[]> {
  const log = getRequestLogger().child({ component: "jellyfin" });
  const startedAt = Date.now();
  try {
    const { userId } = getConfig();
    const libraryApi = getLibraryApi(createJellyfinApi());

    log.debug({ kind }, "jellyfin library fetch started");
    const { data } = await libraryApi.getItems({
      userId: userId || undefined,
      includeItemTypes: [
        kind === "series" ? BaseItemKind.Series : BaseItemKind.Movie,
      ],
      recursive: true,
      fields: [ItemFields.Genres, ItemFields.Overview],
      sortBy: [ItemSortBy.SortName],
      sortOrder: [SortOrder.Ascending],
    });

    const items = (data.Items ?? [])
      .map((item) => toMediaItem(item, kind))
      .filter((item): item is MediaItem => item !== null);
    log.debug(
      { kind, itemCount: items.length, durationMs: Date.now() - startedAt },
      "jellyfin library fetch completed"
    );
    return items;
  } catch (err) {
    // Re-logged (not swallowed): callers/controllers turn this into a 500,
    // and this line pins the failure to the upstream Jellyfin call.
    log.error(
      { err, kind, durationMs: Date.now() - startedAt },
      "jellyfin library fetch failed"
    );
    throw err;
  }
}

export function buildImageUrl(item: MediaItem): string | null {
  const baseUrl = process.env.JELLYFIN_SERVER_URL?.replace(/\/$/, "");
  if (!baseUrl || !item.ImageTags?.Primary) return null;
  return `${baseUrl}/Items/${item.Id}/Images/Primary?maxHeight=450&tag=${item.ImageTags.Primary}`;
}
