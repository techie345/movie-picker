import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, normalizeLogLevel } from "./logger";

/** In-memory destination: collects everything pino writes, one JSON/line. */
function capture() {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  const lines = () =>
    chunks
      .join("")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { destination, lines };
}

describe("normalizeLogLevel", () => {
  it("accepts valid levels case-insensitively and trims whitespace", () => {
    expect(normalizeLogLevel("DEBUG", "production")).toBe("debug");
    expect(normalizeLogLevel(" warn ", "development")).toBe("warn");
    expect(normalizeLogLevel("silent", "test")).toBe("silent");
  });

  it("defaults by environment: production=info, development=debug, test=silent", () => {
    expect(normalizeLogLevel(undefined, "production")).toBe("info");
    expect(normalizeLogLevel(undefined, "development")).toBe("debug");
    expect(normalizeLogLevel(undefined, "test")).toBe("silent");
  });

  it("falls back to the environment default for invalid values", () => {
    expect(normalizeLogLevel("nonsense", "production")).toBe("info");
    expect(normalizeLogLevel("", "development")).toBe("debug");
  });
});

describe("createLogger", () => {
  it("writes structured JSON with a readable level, service, and timestamp", () => {
    const { destination, lines } = capture();
    const log = createLogger({ level: "info", destination });
    log.info({ kind: "movie", durationMs: 42 }, "pick completed");

    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatchObject({
      level: "info",
      service: "movie-picker",
      kind: "movie",
      durationMs: 42,
      msg: "pick completed",
    });
    expect(typeof lines()[0].time).toBe("string");
  });

  it("suppresses messages below the configured level", () => {
    const { destination, lines } = capture();
    const log = createLogger({ level: "warn", destination });
    log.info("hidden");
    log.warn("shown");

    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatchObject({ level: "warn", msg: "shown" });
  });

  it("serializes Error objects with their message and stack", () => {
    const { destination, lines } = capture();
    const log = createLogger({ level: "error", destination });
    log.error({ err: new Error("jellyfin down") }, "request failed");

    expect(lines()[0]).toMatchObject({
      level: "error",
      msg: "request failed",
      err: { type: "Error", message: "jellyfin down" },
    });
    const err = lines()[0].err as { stack?: unknown };
    expect(String(err.stack)).toContain("jellyfin down");
  });

  it("does not leak Axios/Jellyfin request details (incl. the API key token) from errors", () => {
    const { destination, lines } = capture();
    const log = createLogger({ level: "error", destination });

    // Shape of the errors the Jellyfin SDK (Axios) throws: enumerable
    // `config`/`request` props carrying the Authorization header/token.
    const failure = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9"), {
      code: "ECONNREFUSED",
      config: {
        url: "http://jellyfin.example:8096/Items",
        headers: {
          Authorization:
            'MediaBrowser Client="Movie Picker", Token="super-secret-token"',
        },
      },
      request: { _header: "Authorization: MediaBrowser Token=\"super-secret-token\"" },
    });
    log.error({ err: failure }, "jellyfin library fetch failed");

    const line = lines()[0] as Record<string, unknown>;
    expect(line.err).toMatchObject({
      type: "Error",
      message: "connect ECONNREFUSED 127.0.0.1:9",
      code: "ECONNREFUSED",
    });
    expect(Object.keys(line.err as Record<string, unknown>).sort()).toEqual([
      "code",
      "message",
      "stack",
      "type",
    ]);
    const serialized = JSON.stringify(line);
    expect(serialized).not.toContain("super-secret-token");
    expect(serialized).not.toContain("config");
    expect(serialized).not.toContain("_header");
  });

  it("redacts secrets such as API keys and auth headers", () => {
    const { destination, lines } = capture();
    const log = createLogger({ level: "info", destination });
    log.info(
      {
        apiKey: "super-secret",
        headers: { authorization: "Bearer token", cookie: "session=abc" },
      },
      "with secrets"
    );

    const line = lines()[0] as Record<string, unknown>;
    expect(line.apiKey).toBe("[redacted]");
    expect(line.headers).toEqual({
      authorization: "[redacted]",
      cookie: "[redacted]",
    });
    expect(JSON.stringify(line)).not.toContain("super-secret");
    expect(JSON.stringify(line)).not.toContain("Bearer token");
  });
});
