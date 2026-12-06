/**
 * Shared, client-safe media types. No server/SDK imports here, so client
 * components can import these types and helpers directly.
 */

export type MediaKind = "movie" | "series";

/** A movie or TV show (Series in Jellyfin) as returned to the browser. */
export type MediaItem = {
  Id: string;
  Name: string;
  Kind: MediaKind;
  Overview?: string;
  ProductionYear?: number;
  Genres?: string[];
  CommunityRating?: number;
  OfficialRating?: string;
  /** Movies only; series usually have no single runtime. */
  RunTimeTicks?: number;
  /** Series only: number of seasons (immediate children in Jellyfin). */
  ChildCount?: number;
  /** Series only: "Continuing", "Ended", … */
  Status?: string;
  ImageTags?: { Primary?: string };
};

export type MediaPickFilters = {
  genres?: string[];
  decade?: string; // e.g. "1990s", "2000s"
  minRating?: number;
  /** Jellyfin ids to leave out of the pick (e.g. locally watched titles). */
  excludeIds?: string[];
};

/** Accept "movie(s)" / "series" / "show(s)" / "tv"; default to movies. */
export function parseMediaKind(value: unknown): MediaKind {
  if (typeof value !== "string") return "movie";
  switch (value.trim().toLowerCase()) {
    case "series":
    case "show":
    case "shows":
    case "tv":
      return "series";
    default:
      return "movie";
  }
}

/** Labels for a kind, e.g. { singular: "movie", plural: "movies" }. */
export function mediaKindLabels(kind: MediaKind): {
  singular: string;
  plural: string;
  title: string;
} {
  return kind === "series"
    ? { singular: "show", plural: "shows", title: "TV Show" }
    : { singular: "movie", plural: "movies", title: "Movie" };
}
