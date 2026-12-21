import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

import { GET, POST } from "./route";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("docs public API proxy", () => {
  const context = { params: Promise.resolve({ path: ["public", "convert"] }) };
  const url = "http://docs.local/api/proxy/public/convert";

  it("rejects an unreadable upload without forwarding or disclosing it", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const request = new NextRequest(url, {
      method: "POST",
      body: "x",
      headers: { "content-length": "1" },
    });
    vi.spyOn(request, "arrayBuffer").mockRejectedValue(new Error("private"));
    const response = await POST(request, context);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "DOCS_PROXY_INVALID_BODY" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not contact the upstream after the client disconnects during upload", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const client = new AbortController();
    const body = new ReadableStream({
      pull() {
        client.abort();
      },
    });
    const request = new NextRequest(url, {
      method: "POST",
      body,
      signal: client.signal,
    });
    expect((await POST(request, context)).status).toBe(499);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops a chunked upload as soon as the size limit is exceeded", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const chunk = new Uint8Array(1024 * 1024);
    const cancel = vi.fn();
    const body = new ReadableStream({
      pull(controller) {
        controller.enqueue(chunk);
      },
      cancel,
    });
    const response = await POST(
      new NextRequest(url, { method: "POST", body }),
      context,
    );
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["client", "timeout"])(
    "cancels upstream fetch on %s abort",
    async (cause) => {
      vi.useFakeTimers();
      const client = new AbortController();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_, init: RequestInit) => {
          if (cause === "client") client.abort();
          else vi.advanceTimersByTime(30_000);
          init.signal?.throwIfAborted();
          return new Response();
        }),
      );
      const response = await POST(
        new NextRequest(url, {
          method: "POST",
          body: "payload",
          signal: client.signal,
        }),
        context,
      );
      expect(vi.getTimerCount()).toBe(0);
      expect(response.status).toBe(cause === "client" ? 499 : 504);
    },
  );

  it("clears the header deadline but keeps client cancellation for a slow body", async () => {
    vi.useFakeTimers();
    // Native AbortSignal.timeout runs outside the fake clock.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const deadline = new AbortController();
      setTimeout(() => deadline.abort(), ms);
      return deadline.signal;
    });
    const client = new AbortController();
    let signal!: AbortSignal;
    vi.stubGlobal("fetch", async (_: URL, init: RequestInit) => {
      signal = init.signal!;
      return new Response(
        new ReadableStream({
          start(controller) {
            setTimeout(() => {
              if (signal.aborted) return controller.error(signal.reason);
              controller.enqueue(new TextEncoder().encode("converted"));
              controller.close();
            }, 31_000);
          },
        }),
      );
    });
    const response = await GET(
      new NextRequest(url, { signal: client.signal }),
      context,
    );
    vi.advanceTimersByTime(31_000);
    expect(await response.text()).toBe("converted");
    client.abort();
    expect(signal.aborted).toBe(true);
  });

  it.each([500, 502, 503, 504])(
    "discards private upstream HTTP %i errors",
    async (status) => {
      const cancel = vi.fn(async () => {
        throw new Error("private cancellation error");
      });
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("private stack trace"));
        },
        cancel,
      });
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(body, {
            status,
            statusText: "private",
            headers: { "x-internal": "private" },
          }),
      );
      const response = await GET(new NextRequest(url), context);
      expect(cancel).toHaveBeenCalledOnce();
      expect(response.status).toBe(status === 500 ? 502 : status);
      expect(response.statusText).not.toContain("private");
      expect(response.headers.has("x-internal")).toBe(false);
      expect(await response.json()).toEqual({
        error: "DOCS_PROXY_UPSTREAM_UNAVAILABLE",
      });
    },
  );

  it("does not expose upstream network errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private")));
    const response = await GET(new NextRequest(url), context);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "DOCS_PROXY_UPSTREAM_UNAVAILABLE",
    });
  });

  it("rejects every backend namespace except public", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(
      new NextRequest("http://docs.local/api/proxy/auth/session"),
      { params: Promise.resolve({ path: ["auth", "session"] }) },
    );

    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects dot segments before URL resolution", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(
      new NextRequest("http://docs.local/api/proxy/public/%2e%2e/auth/session"),
      {
        params: Promise.resolve({
          path: ["public", "..", "auth", "session"],
        }),
      },
    );

    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("proxies public requests to the runtime internal API", async () => {
    vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
    const fetchMock = vi.fn(
      async () =>
        new Response("converted", {
          status: 201,
          headers: {
            "content-type": "application/octet-stream",
            "content-disposition": 'attachment; filename="result.fit"',
            "set-cookie": "private=1",
          },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new NextRequest("http://docs.local/api/proxy/public/convert?format=fit", {
        method: "POST",
        body: "payload",
        headers: {
          "content-type": "text/plain",
          cookie: "must-not-forward=1",
          "x-client-trace-id": "trace-1",
          "x-lang": "fr",
        },
      }),
      { params: Promise.resolve({ path: ["public", "convert"] }) },
    );

    expect(response.status).toBe(201);
    expect(await response.text()).toBe("converted");
    expect(response.headers.get("content-disposition")).toContain("result.fit");
    expect(response.headers.get("set-cookie")).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.toString()).toBe("http://server:3001/public/convert?format=fit");
    const headers = new Headers(init.headers);
    expect(headers.get("x-client-trace-id")).toBe("trace-1");
    expect(headers.get("x-lang")).toBe("fr");
    expect(headers.get("cookie")).toBeNull();
  });

  it("rejects oversized requests before contacting the backend", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new NextRequest("http://docs.local/api/proxy/public/convert", {
        method: "POST",
        body: "x",
        headers: { "content-length": String(33 * 1024 * 1024) },
      }),
      { params: Promise.resolve({ path: ["public", "convert"] }) },
    );

    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
