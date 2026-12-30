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

  it("forwards x-public-review-admission header to upstream", async () => {
    vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new NextRequest("http://docs.local/api/proxy/public/ai-workout-reviews", {
        method: "POST",
        body: "payload",
        headers: {
          "x-public-review-admission": "token-body.token-sig",
          "x-lang": "en",
        },
      }),
      { params: Promise.resolve({ path: ["public", "ai-workout-reviews"] }) },
    );

    expect(response.status).toBe(200);
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("x-public-review-admission")).toBe(
      "token-body.token-sig",
    );
  });

  it.each(["ai-workout-review-admissions", "ai-workout-reviews"])(
    "forwards only __Host-tl_anon_v1 request cookie on /public/%s",
    async (segment) => {
      vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
      const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      const response = await POST(
        new NextRequest(`http://docs.local/api/proxy/public/${segment}`, {
          method: "POST",
          body: "{}",
          headers: {
            cookie:
              "better-auth.session_token=secret; __Host-tl_anon_v1=tok123; other=abc",
          },
        }),
        { params: Promise.resolve({ path: ["public", segment] }) },
      );

      expect(response.status).toBe(200);
      const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
      const headers = new Headers(init.headers);
      expect(headers.get("cookie")).toBe("__Host-tl_anon_v1=tok123");
    },
  );

  it.each([
    ["public", "convert"],
    ["public", "ai-workout-reviews", "extra"],
  ])("strips all request cookies on non-allowlisted path %j", async (...path) => {
    vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new NextRequest(`http://docs.local/api/proxy/${path.join("/")}`, {
        method: "POST",
        body: "payload",
        headers: {
          cookie:
            "better-auth.session_token=secret; __Host-tl_anon_v1=tok123; other=abc",
        },
      }),
      { params: Promise.resolve({ path }) },
    );

    expect(response.status).toBe(200);
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("cookie")).toBeNull();
  });

  it.each(["ai-workout-review-admissions", "ai-workout-reviews"])(
    "forwards only intact __Host-tl_anon_v1 Set-Cookie on /public/%s",
    async (segment) => {
      vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
      const reviewSetCookie =
        "__Host-tl_anon_v1=tok123; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=Thu, 31 Dec 2026 23:59:59 GMT";
      const upstreamHeaders = new Headers({
        "content-type": "application/json",
      });
      upstreamHeaders.append("set-cookie", reviewSetCookie);
      upstreamHeaders.append(
        "set-cookie",
        "better-auth.session_token=evil; Path=/; HttpOnly",
      );
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response("{}", { status: 201, headers: upstreamHeaders }),
        ),
      );

      const response = await POST(
        new NextRequest(`http://docs.local/api/proxy/public/${segment}`, {
          method: "POST",
          body: "{}",
        }),
        { params: Promise.resolve({ path: ["public", segment] }) },
      );

      expect(response.status).toBe(201);
      expect(response.headers.getSetCookie()).toEqual([reviewSetCookie]);
    },
  );

  it("drops __Host-tl_anon_v1 Set-Cookie on non-allowlisted paths", async () => {
    vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
    const upstreamHeaders = new Headers();
    upstreamHeaders.append(
      "set-cookie",
      "__Host-tl_anon_v1=tok123; Path=/; HttpOnly; Secure; SameSite=Lax",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("ok", { status: 200, headers: upstreamHeaders }),
      ),
    );

    const response = await POST(
      new NextRequest("http://docs.local/api/proxy/public/convert", {
        method: "POST",
        body: "payload",
      }),
      { params: Promise.resolve({ path: ["public", "convert"] }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("promotes trusted ingress client IP in managed mode and strips spoofed client IP", async () => {
    vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "");
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await POST(
      new NextRequest("http://docs.local/api/proxy/public/convert", {
        method: "POST",
        body: "payload",
        headers: {
          "x-trainingload-ingress-client-ip": " 203.0.113.42 ",
          "x-trainingload-client-ip": "198.51.100.99",
        },
      }),
      { params: Promise.resolve({ path: ["public", "convert"] }) },
    );

    const [, firstInit] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    const firstHeaders = new Headers(firstInit.headers);
    expect(firstHeaders.get("x-trainingload-client-ip")).toBe("203.0.113.42");
    expect(firstHeaders.get("x-trainingload-ingress-client-ip")).toBeNull();

    // Browser-spoofed x-trainingload-client-ip without trusted ingress header must be dropped.
    await POST(
      new NextRequest("http://docs.local/api/proxy/public/convert", {
        method: "POST",
        body: "payload",
        headers: {
          "x-trainingload-client-ip": "198.51.100.99",
        },
      }),
      { params: Promise.resolve({ path: ["public", "convert"] }) },
    );

    const [, secondInit] = fetchMock.mock.calls[1] as unknown as [
      URL,
      RequestInit,
    ];
    const secondHeaders = new Headers(secondInit.headers);
    expect(secondHeaders.get("x-trainingload-client-ip")).toBeNull();
  });

  it.each(["true", "core-local"])(
    "does not promote ingress client IP when NEXT_PUBLIC_SELF_HOST_MODE=%s",
    async (mode) => {
      vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
      vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", mode);
      const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      await POST(
        new NextRequest("http://docs.local/api/proxy/public/convert", {
          method: "POST",
          body: "payload",
          headers: {
            "x-trainingload-ingress-client-ip": "203.0.113.42",
            "x-trainingload-client-ip": "198.51.100.99",
          },
        }),
        { params: Promise.resolve({ path: ["public", "convert"] }) },
      );

      const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
      const headers = new Headers(init.headers);
      expect(headers.get("x-trainingload-client-ip")).toBeNull();
      expect(headers.get("x-trainingload-ingress-client-ip")).toBeNull();
    },
  );

  it.each(["false", "FALSE", "0", "off", "no", "invalid"])(
    "still promotes trusted ingress client IP when NEXT_PUBLIC_SELF_HOST_MODE=%s",
    async (mode) => {
      vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
      vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", mode);
      const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      await POST(
        new NextRequest("http://docs.local/api/proxy/public/convert", {
          method: "POST",
          body: "payload",
          headers: {
            "x-trainingload-ingress-client-ip": "203.0.113.42",
          },
        }),
        { params: Promise.resolve({ path: ["public", "convert"] }) },
      );

      const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
      const headers = new Headers(init.headers);
      expect(headers.get("x-trainingload-client-ip")).toBe("203.0.113.42");
    },
  );

  it("preserves no-transform in Cache-Control only when upstream requests it", async () => {
    vi.stubEnv("DOCS_INTERNAL_API_URL", "http://server:3001");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response("stream", {
            status: 200,
            headers: { "cache-control": "no-cache, no-transform" },
          }),
        )
        .mockResolvedValueOnce(
          new Response("json", {
            status: 200,
            headers: { "cache-control": "private, max-age=60" },
          }),
        ),
    );

    const withNoTransform = await POST(
      new NextRequest("http://docs.local/api/proxy/public/ai-workout-reviews", {
        method: "POST",
        body: "payload",
      }),
      { params: Promise.resolve({ path: ["public", "ai-workout-reviews"] }) },
    );
    expect(withNoTransform.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );

    const withoutNoTransform = await POST(
      new NextRequest("http://docs.local/api/proxy/public/convert", {
        method: "POST",
        body: "payload",
      }),
      { params: Promise.resolve({ path: ["public", "convert"] }) },
    );
    expect(withoutNoTransform.headers.get("cache-control")).toBe("no-store");
  });
});
