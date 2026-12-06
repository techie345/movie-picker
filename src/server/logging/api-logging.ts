import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type pino from "pino";
import { NextResponse } from "next/server";
import { logger } from "./logger";

/**
 * HTTP request logging for the API route handlers.
 *
 * `withApiLogging` wraps a route handler with:
 *  - a per-request child logger bound to { requestId, method, route },
 *    propagated to controllers/services/Jellyfin client via
 *    AsyncLocalStorage (`getRequestLogger()`), so every line for one
 *    request shares the same correlation id without threading a logger
 *    through every function signature;
 *  - a debug "request received" line and an info/warn/error
 *    "request completed" line with status + durationMs, chosen by
 *    status class (5xx -> error, 4xx -> warn, otherwise info);
 *  - an `x-request-id` response header (reusing an inbound one when
 *    present and sane) so browser/network tools can be correlated
 *    with server logs.
 *
 * Controllers also log domain outcomes (e.g. which title was picked)
 * and errors with stack traces via `getRequestLogger()`. Handlers that
 * throw instead of returning a 5xx response are logged and rethrown.
 */

const requestLoggerStorage = new AsyncLocalStorage<pino.Logger>();

/** Logger for the in-flight API request, or the base logger outside one. */
export function getRequestLogger(): pino.Logger {
  return requestLoggerStorage.getStore() ?? logger;
}

function requestRoute(req: Request): string {
  try {
    return new URL(req.url).pathname;
  } catch {
    return "unknown";
  }
}

function incomingRequestId(req: Request): string {
  const header = req.headers.get("x-request-id")?.trim();
  // Bound the length: this value is echoed into logs and a response header.
  return header && header.length <= 128 ? header : randomUUID();
}

type RouteHandlerResponse = NextResponse | Response;
type RouteHandler<TResponse extends RouteHandlerResponse> = (
  req: Request
) => Promise<TResponse>;

export function withApiLogging<TResponse extends RouteHandlerResponse>(
  handler: RouteHandler<TResponse>
): (req: Request) => Promise<TResponse> {
  return async (req: Request) => {
    const startedAt = Date.now();
    const requestLogger = logger.child({
      requestId: incomingRequestId(req),
      method: req.method,
      route: requestRoute(req),
    });

    return requestLoggerStorage.run(requestLogger, async () => {
      requestLogger.debug("api request received");
      try {
        const res = await handler(req);
        const durationMs = Date.now() - startedAt;
        const fields = { status: res.status, durationMs };
        if (res.status >= 500) {
          requestLogger.error(fields, "api request completed");
        } else if (res.status >= 400) {
          requestLogger.warn(fields, "api request completed");
        } else {
          requestLogger.info(fields, "api request completed");
        }
        // Echo/set the correlation id; header mutation keeps the same
        // response object controllers (and tests) already hold.
        try {
          res.headers.set("x-request-id", requestLogger.bindings().requestId);
        } catch {
          // Immutable/non-standard headers on a synthetic response: logging
          // still happened above, so never fail the request over this.
        }
        return res;
      } catch (err) {
        requestLogger.error(
          { err, durationMs: Date.now() - startedAt },
          "api request failed"
        );
        throw err;
      }
    });
  };
}
