import pino from "pino";

/**
 * Structured application logging (server-side only).
 *
 * One JSON object per line on stdout, so logs are directly visible in
 * `docker logs` / the Unraid Docker tab and are easy to grep or ship to
 * a log aggregator. All levels go to stdout to keep container log
 * handling uniform — see `api-logging.ts` for the per-request HTTP
 * logging built on top of this.
 *
 * Level is controlled with `LOG_LEVEL` (trace|debug|info|warn|error|
 * fatal|silent). Defaults to `debug` in development, `info` in
 * production (so API request logs are visible on Unraid out of the
 * box), and `silent` under test to keep test output clean.
 */

export type LogLevel =
  | "trace"
  | "debug"
  | "info"
  | "warn"
  | "error"
  | "fatal"
  | "silent";

const LOG_LEVELS: readonly LogLevel[] = [
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
  "silent",
];

/** Normalize a raw `LOG_LEVEL` value; falls back based on `NODE_ENV`. */
export function normalizeLogLevel(
  value: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV
): LogLevel {
  const normalized = value?.trim().toLowerCase();
  if (normalized && (LOG_LEVELS as readonly string[]).includes(normalized)) {
    return normalized as LogLevel;
  }
  if (nodeEnv === "production") return "info";
  if (nodeEnv === "test") return "silent";
  return "debug";
}

type LoggerDestination = Parameters<typeof pino>[1];

/**
 * Allowlist error serializer. Pino's default serializes every enumerable
 * property of an `Error`, which for Jellyfin SDK (Axios) failures means
 * dumping `config.headers.Authorization` — the header carrying the
 * Jellyfin API key token — plus the raw request object. Only type,
 * message, stack, and safe code/status fields are kept.
 */
function serializeError(value: unknown): Record<string, unknown> {
  if (value instanceof Error) {
    const serialized: Record<string, unknown> = {
      type: value.name,
      message: value.message,
      stack: value.stack,
    };
    const { code, response, status } = value as Error & {
      code?: unknown;
      status?: unknown;
      response?: { status?: unknown };
    };
    if (typeof code === "string" || typeof code === "number") {
      serialized.code = code;
    }
    const httpStatus =
      typeof response?.status === "number"
        ? response.status
        : typeof status === "number"
          ? status
          : undefined;
    if (httpStatus !== undefined) serialized.status = httpStatus;
    return serialized;
  }
  if (typeof value === "string") return { type: "Error", message: value };
  return {
    type: value === null ? "null" : typeof value,
    message: String(value),
  };
}

/**
 * Create a logger. Exposed (rather than only exporting a singleton) so
 * tests can capture output with an in-memory destination and explicit
 * levels instead of depending on process env/stdout at import time.
 */
export function createLogger(options: {
  level?: string;
  destination?: LoggerDestination;
} = {}): pino.Logger {
  return pino(
    {
      level: normalizeLogLevel(options.level ?? process.env.LOG_LEVEL),
      base: { service: "movie-picker" },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        // Human-readable level ("info") instead of pino's default number (30).
        level: (label) => ({ level: label }),
      },
      serializers: {
        err: serializeError,
      },
      redact: {
        paths: [
          "apiKey",
          "*.apiKey",
          "authorization",
          "*.authorization",
          "headers.authorization",
          "headers.cookie",
          "req.headers.authorization",
          "req.headers.cookie",
          // Defense in depth on top of the allowlist `err` serializer above.
          "err.config.headers.Authorization",
          "err.config.headers.authorization",
        ],
        censor: "[redacted]",
      },
    },
    options.destination ?? pino.destination({ sync: true })
  );
}

export const logger = createLogger();
