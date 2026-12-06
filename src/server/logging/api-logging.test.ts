import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRequestLogger, withApiLogging } from "./api-logging";

const mocks = vi.hoisted(() => {
  const childLogger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    bindings: vi.fn<(bindings?: Record<string, unknown>) => Record<string, unknown>>(
      () => ({})
    ),
  };
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  return { childLogger, logger };
});

vi.mock("./logger", () => ({ logger: mocks.logger }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.logger.child.mockImplementation(
    (bindings: Record<string, unknown>) => {
      mocks.childLogger.bindings.mockReturnValue(bindings);
      return mocks.childLogger;
    }
  );
});

function req(path = "/api/jellyfin/pick", headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, { method: "POST", headers });
}

describe("withApiLogging", () => {
  it("binds requestId/method/route, exposes the logger downstream, logs completion, and sets x-request-id", async () => {
    const sentinel = NextResponse.json({ ok: true });
    let loggerSeenByHandler: unknown;
    const handler = withApiLogging(async (request: Request) => {
      loggerSeenByHandler = getRequestLogger();
      expect(request.method).toBe("POST");
      return sentinel;
    });

    const res = await handler(req());

    expect(loggerSeenByHandler).toBe(mocks.childLogger);
    const childBindings = mocks.logger.child.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(childBindings).toMatchObject({
      method: "POST",
      route: "/api/jellyfin/pick",
    });
    expect(childBindings.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );

    expect(mocks.childLogger.debug).toHaveBeenCalledWith("api request received");
    expect(mocks.childLogger.info).toHaveBeenCalledWith(
      { status: 200, durationMs: expect.any(Number) },
      "api request completed"
    );
    expect(res).toBe(sentinel);
    expect(res.headers.get("x-request-id")).toBe(childBindings.requestId);
  });

  it("reuses a sane inbound x-request-id instead of generating one", async () => {
    const handler = withApiLogging(async () => NextResponse.json({ ok: true }));
    const res = await handler(req("/api/jellyfin/filters", { "x-request-id": "abc-123" }));

    expect(mocks.logger.child).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "abc-123", route: "/api/jellyfin/filters" })
    );
    expect(res.headers.get("x-request-id")).toBe("abc-123");
  });

  it("logs 4xx completions at warn and 5xx completions at error", async () => {
    const warnHandler = withApiLogging(async () =>
      NextResponse.json({ error: "nope" }, { status: 404 })
    );
    await warnHandler(req());
    expect(mocks.childLogger.warn).toHaveBeenCalledWith(
      { status: 404, durationMs: expect.any(Number) },
      "api request completed"
    );

    vi.clearAllMocks();
    const errorHandler = withApiLogging(async () =>
      NextResponse.json({ error: "boom" }, { status: 500 })
    );
    await errorHandler(req());
    expect(mocks.childLogger.error).toHaveBeenCalledWith(
      { status: 500, durationMs: expect.any(Number) },
      "api request completed"
    );
    expect(mocks.childLogger.info).not.toHaveBeenCalled();
  });

  it("logs and rethrows errors thrown by the handler", async () => {
    const failure = new Error("kaboom");
    const handler = withApiLogging(async () => {
      throw failure;
    });

    await expect(handler(req())).rejects.toThrow("kaboom");
    expect(mocks.childLogger.error).toHaveBeenCalledWith(
      { err: failure, durationMs: expect.any(Number) },
      "api request failed"
    );
  });
});

describe("getRequestLogger", () => {
  it("falls back to the base logger outside a request context", () => {
    expect(getRequestLogger()).toBe(mocks.logger);
  });
});
