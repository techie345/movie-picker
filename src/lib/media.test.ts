import { describe, expect, it } from "vitest";
import { mediaKindLabels, parseMediaKind } from "./media";

describe("parseMediaKind", () => {
  it("defaults to movie for missing or unrecognized input", () => {
    expect(parseMediaKind(undefined)).toBe("movie");
    expect(parseMediaKind(null)).toBe("movie");
    expect(parseMediaKind("")).toBe("movie");
    expect(parseMediaKind("documentary")).toBe("movie");
    expect(parseMediaKind(42)).toBe("movie");
    expect(parseMediaKind(["series"])).toBe("movie");
  });

  it("parses movie aliases", () => {
    expect(parseMediaKind("movie")).toBe("movie");
    expect(parseMediaKind("movies")).toBe("movie");
    expect(parseMediaKind(" MOVIE ")).toBe("movie");
  });

  it("parses series aliases case/whitespace-insensitively", () => {
    expect(parseMediaKind("series")).toBe("series");
    expect(parseMediaKind("show")).toBe("series");
    expect(parseMediaKind("shows")).toBe("series");
    expect(parseMediaKind("tv")).toBe("series");
    expect(parseMediaKind(" TV ")).toBe("series");
    expect(parseMediaKind("Series")).toBe("series");
  });
});

describe("mediaKindLabels", () => {
  it("labels movies", () => {
    expect(mediaKindLabels("movie")).toEqual({
      singular: "movie",
      plural: "movies",
      title: "Movie",
    });
  });

  it("labels series as shows", () => {
    expect(mediaKindLabels("series")).toEqual({
      singular: "show",
      plural: "shows",
      title: "TV Show",
    });
  });
});
