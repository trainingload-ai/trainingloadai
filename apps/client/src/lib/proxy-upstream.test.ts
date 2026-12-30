import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Agent } from "undici";

const runtimeMocks = vi.hoisted(() => ({
  isPublicDemoRequestHeaders: vi.fn((_headers?: Pick<Headers, "get">) => false),
  serverApiBaseUrl: "http://server:3001",
}));

vi.mock("./server-api-base-url", () => ({
  getServerApiBaseUrl: () => runtimeMocks.serverApiBaseUrl,
}));
vi.mock("@/public-demo/public-demo-runtime", () => ({
  configuredPublicDemoHost: () => "demo.trainingload.ai",
  isPublicDemoBrowser: () => false,
  isPublicDemoRequestHeaders: (headers: Pick<Headers, "get">) =>
    runtimeMocks.isPublicDemoRequestHeaders(headers),
}));

import {
  getLoopbackProxyAgent,
  isLoopbackUpstreamUrl,
  proxyUpstream,
  proxyUpstreamTransport,
} from "./proxy-upstream";
import { resetServerPublicDemoSessionState } from "@/server/public-demo-session-server";

afterEach(() => {
  runtimeMocks.isPublicDemoRequestHeaders.mockReturnValue(false);
  runtimeMocks.serverApiBaseUrl = "http://server:3001";
  resetServerPublicDemoSessionState();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("same-origin upstream proxy", () => {
  it("buffers small JSON requests instead of forwarding a fragile request stream", async () => {
    const request = new NextRequest(
      "http://localhost:3002/api/proxy/auth/sign-in/email",
      {
        method: "POST",
        body: JSON.stringify({
          email: "athlete@example.com",
          password: "example-password",
        }),
        headers: { "content-type": "application/json" },
      },
    );
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: "INVALID_EMAIL_OR_PASSWORD" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetcher);

    const result = await proxyUpstream(request, ["auth", "sign-in", "email"]);
    const options = fetcher.mock.calls[0][1];

    expect(options.body).toBeInstanceOf(ArrayBuffer);
    expect(options.duplex).toBeUndefined();
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ code: "INVALID_EMAIL_OR_PASSWORD" });
  });

  it("rejects oversized buffered request bodies before contacting the API", async () => {
    const request = new NextRequest(
      "http://localhost:3002/api/proxy/auth/sign-in/email",
      {
        method: "POST",
        body: "{}",
        headers: {
          "content-type": "application/json",
          "content-length": String(2 * 1024 * 1024 + 1),
        },
      },
    );
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const result = await proxyUpstream(request, ["auth", "sign-in", "email"]);

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.status).toBe(413);
    expect(await result.json()).toEqual({
      error_code: "REQUEST_BODY_TOO_LARGE",
      message: "Request body is too large",
    });
  });

  it("streams the request and response and forwards disconnect cancellation", async () => {
    const request = new NextRequest(
      "http://localhost:43210/api/proxy/api/import?locale=zh",
      {
        method: "POST",
        body: "activity-file",
        headers: { "content-type": "application/octet-stream" },
      },
    );
    const response = new Response("event: progress\ndata: done\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
    const fetcher = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetcher);
    const result = await proxyUpstream(request, ["api", "import"]);
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toBe("http://server:3001/api/import?locale=zh");
    expect(options.body).toBe(request.body);
    expect(options.duplex).toBe("half");
    expect(options.signal).toBe(request.signal);
    expect(result.headers.get("content-type")).toBe("text/event-stream");
    expect(await result.text()).toContain("event: progress");
  });
  it("does not trust Client-IP headers in the direct self-host topology", async () => {
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "core-local");
    const request = new NextRequest("http://localhost:43210/api/health/ready", {
      headers: {
        "x-trainingload-ingress-client-ip": "198.51.100.1",
        "x-trainingload-client-ip": "198.51.100.2",
      },
    });
    const fetcher = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetcher);
    await proxyUpstream(request, ["api", "health", "ready"]);
    expect(
      fetcher.mock.calls[0][1].headers.has("x-trainingload-client-ip"),
    ).toBe(false);
    expect(
      fetcher.mock.calls[0][1].headers.has("x-trainingload-ingress-client-ip"),
    ).toBe(false);
  });
  it("returns a stable 502 when the API process is unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("private-internal-address")),
    );
    const result = await proxyUpstream(
      new NextRequest("http://localhost/api/health"),
      ["api", "health"],
    );
    expect(result.status).toBe(502);
    expect(await result.json()).toEqual({
      error_code: "UPSTREAM_UNAVAILABLE",
      message: "API server is unavailable",
    });
  });

  it("compresses large JSON responses with Brotli when client accepts br and sets Vary", async () => {
    const payload = {
      items: Array.from({ length: 60 }, (_, index) => ({
        id: `sport-${index}`,
        code: `RUN_${index}`,
        label: "Endurance threshold aerobic session",
      })),
    };
    const rawJson = JSON.stringify(payload);
    expect(Buffer.byteLength(rawJson)).toBeGreaterThan(1024);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(rawJson, {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            vary: "Origin",
          },
        }),
      ),
    );

    const request = new NextRequest(
      "http://localhost:3002/api/proxy/sports/catalog",
      {
        headers: { "accept-encoding": "gzip, deflate, br" },
      },
    );
    const result = await proxyUpstream(request, ["sports", "catalog"]);

    expect(result.status).toBe(200);
    expect(result.headers.get("content-encoding")).toBe("br");
    expect(result.headers.get("content-length")).toBeNull();
    expect(result.headers.get("vary")).toBe("Origin, Accept-Encoding");

    const compressedBytes = Buffer.from(await result.arrayBuffer());
    expect(compressedBytes.byteLength).toBeLessThan(Buffer.byteLength(rawJson));
    expect(JSON.parse(brotliDecompressSync(compressedBytes).toString("utf8"))).toEqual(
      payload,
    );
  });

  it("falls back to gzip compression when client only accepts gzip", async () => {
    const payload = {
      data: Array.from({ length: 40 }, (_, i) => `workout-summary-entry-${i}`),
    };
    const rawJson = JSON.stringify(payload);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(rawJson, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    const request = new NextRequest(
      "http://localhost:3002/api/proxy/plans/active",
      {
        headers: { "accept-encoding": "gzip, br;q=0" },
      },
    );
    const result = await proxyUpstream(request, ["plans", "active"]);

    expect(result.headers.get("content-encoding")).toBe("gzip");
    expect(result.headers.get("vary")).toBe("Accept-Encoding");
    const compressedBytes = Buffer.from(await result.arrayBuffer());
    expect(JSON.parse(gunzipSync(compressedBytes).toString("utf8"))).toEqual(
      payload,
    );
  });

  it("skips compression for small JSON responses (<1024 bytes)", async () => {
    const smallJson = JSON.stringify({ ok: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(smallJson, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    const request = new NextRequest(
      "http://localhost:3002/api/proxy/ai/data-consent",
      {
        headers: { "accept-encoding": "br, gzip" },
      },
    );
    const result = await proxyUpstream(request, ["ai", "data-consent"]);

    expect(result.headers.get("content-encoding")).toBeNull();
    expect(await result.json()).toEqual({ ok: true });
  });

  it("never buffers or compresses text/event-stream SSE responses even when Accept-Encoding includes br", async () => {
    const chunks = [
      "event: token\ndata: " + "a".repeat(1200) + "\n\n",
      "event: done\ndata: ok\n\n",
    ];
    let pullCount = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pullCount < chunks.length) {
          controller.enqueue(new TextEncoder().encode(chunks[pullCount++]));
        } else {
          controller.close();
        }
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream; charset=utf-8" },
        }),
      ),
    );

    const request = new NextRequest(
      "http://localhost:3002/api/proxy/ai/coach/chat",
      {
        headers: { "accept-encoding": "br, gzip" },
      },
    );
    const result = await proxyUpstream(request, ["ai", "coach", "chat"]);

    expect(result.headers.get("content-encoding")).toBeNull();
    expect(result.headers.get("content-type")).toBe(
      "text/event-stream; charset=utf-8",
    );
    // Stream was not eagerly drained during proxyUpstream()
    expect(pullCount).toBeLessThan(chunks.length);
    const fullText = await result.text();
    expect(fullText).toContain("event: done");
  });

  it("skips compression for attachment downloads and 204 responses", async () => {
    const largeCsv = "date,load\n" + "2026-12-14,75\n".repeat(200);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(largeCsv, {
          status: 200,
          headers: {
            "content-type": "text/csv",
            "content-disposition": 'attachment; filename="export.csv"',
          },
        }),
      ),
    );

    const downloadRes = await proxyUpstream(
      new NextRequest("http://localhost:3002/api/proxy/export", {
        headers: { "accept-encoding": "br, gzip" },
      }),
      ["export"],
    );
    expect(downloadRes.headers.get("content-encoding")).toBeNull();
    expect(await downloadRes.text()).toBe(largeCsv);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );
    const noContentRes = await proxyUpstream(
      new NextRequest("http://localhost:3002/api/proxy/ping", {
        headers: { "accept-encoding": "br, gzip" },
      }),
      ["ping"],
    );
    expect(noContentRes.status).toBe(204);
    expect(noContentRes.headers.get("content-encoding")).toBeNull();
  });

  it("returns 499 without throwing when the client aborts while reading a buffered request body", async () => {
    const controller = new AbortController();
    const request = new NextRequest(
      "http://localhost:3002/api/proxy/ai/today-suggestion",
      {
        method: "POST",
        body: JSON.stringify({ locale: "de" }),
        headers: { "content-type": "application/json" },
      },
    );
    Object.defineProperty(request, "signal", { value: controller.signal });
    const abortError = new Error("ResponseAborted");
    abortError.name = "ResponseAborted";
    vi.spyOn(request, "arrayBuffer").mockImplementation(async () => {
      controller.abort();
      throw abortError;
    });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const result = await proxyUpstream(request, ["ai", "today-suggestion"]);

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.status).toBe(499);
  });

  it("returns 499 and cancels the upstream stream without throwing when the client aborts during upstream fetch or response read", async () => {
    // 1. Abort during upstream fetch (UND_ERR_ABORTED cause)
    const fetchController = new AbortController();
    const undiciAbort = Object.assign(new TypeError("terminated"), {
      cause: Object.assign(new Error("aborted"), { code: "UND_ERR_ABORTED" }),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetchController.abort();
        throw undiciAbort;
      }),
    );

    const fetchReq = new NextRequest(
      "http://localhost:3002/api/proxy/ai/today-suggestion",
      {
        method: "POST",
        body: JSON.stringify({ locale: "en" }),
        headers: { "content-type": "application/json" },
      },
    );
    Object.defineProperty(fetchReq, "signal", { value: fetchController.signal });
    const fetchAborted = await proxyUpstream(fetchReq, ["ai", "today-suggestion"]);
    expect(fetchAborted.status).toBe(499);

    // 2. Abort during upstream arrayBuffer() compression read cancels upstream body
    const readController = new AbortController();
    const cancel = vi.fn(async () => undefined);
    const upstreamResponse = {
      status: 200,
      statusText: "OK",
      headers: new Headers({
        "content-type": "application/json; charset=utf-8",
      }),
      body: { cancel },
      arrayBuffer: vi.fn(async () => {
        readController.abort();
        const err = new Error("ResponseAborted");
        err.name = "ResponseAborted";
        throw err;
      }),
    } as unknown as Response;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstreamResponse));

    const readReq = new NextRequest(
      "http://localhost:3002/api/proxy/ai/plan-execution-advice",
      {
        method: "POST",
        body: JSON.stringify({ surface: "PLAN_SIDEBAR" }),
        headers: {
          "content-type": "application/json",
          "accept-encoding": "br, gzip",
        },
      },
    );
    Object.defineProperty(readReq, "signal", { value: readController.signal });
    const readAborted = await proxyUpstream(readReq, [
      "ai",
      "plan-execution-advice",
    ]);
    expect(readAborted.status).toBe(499);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("returns 502 for upstream ECONNABORTED when the client did not abort, while returning 499 for client-body ECONNABORTED or aborted client signal", async () => {
    // 1. Client still connected (signal.aborted === false), upstream fails with ECONNABORTED -> 502
    const upstreamConnAborted = Object.assign(new Error("read ECONNABORTED"), {
      code: "ECONNABORTED",
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(upstreamConnAborted));

    const upstreamErrRes = await proxyUpstream(
      new NextRequest("http://localhost:3002/api/proxy/plans/active", {
        method: "GET",
      }),
      ["plans", "active"],
    );
    expect(upstreamErrRes.status).toBe(502);
    expect(await upstreamErrRes.json()).toEqual({
      error_code: "UPSTREAM_UNAVAILABLE",
      message: "API server is unavailable",
    });

    // 2. Client still connected, upstream body read fails with nested cause ECONNABORTED -> 502
    const upstreamBodyErr = Object.assign(new TypeError("terminated"), {
      cause: Object.assign(new Error("socket hang up"), {
        code: "ECONNABORTED",
      }),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 200,
        statusText: "OK",
        headers: new Headers({
          "content-type": "application/json; charset=utf-8",
        }),
        body: { cancel: vi.fn(async () => undefined) },
        arrayBuffer: vi.fn().mockRejectedValue(upstreamBodyErr),
      } as unknown as Response),
    );
    const upstreamReadErrRes = await proxyUpstream(
      new NextRequest("http://localhost:3002/api/proxy/plans/active", {
        method: "GET",
        headers: { "accept-encoding": "br, gzip" },
      }),
      ["plans", "active"],
    );
    expect(upstreamReadErrRes.status).toBe(502);

    // 3. ECONNABORTED while reading the client's request body -> 499
    const bodyReadReq = new NextRequest(
      "http://localhost:3002/api/proxy/ai/today-suggestion",
      {
        method: "POST",
        body: JSON.stringify({ locale: "en" }),
        headers: { "content-type": "application/json" },
      },
    );
    vi.spyOn(bodyReadReq, "arrayBuffer").mockRejectedValue(
      Object.assign(new Error("request aborted"), { code: "ECONNABORTED" }),
    );
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const bodyReadAborted = await proxyUpstream(bodyReadReq, [
      "ai",
      "today-suggestion",
    ]);
    expect(fetcher).not.toHaveBeenCalled();
    expect(bodyReadAborted.status).toBe(499);

    // 4. Upstream ECONNABORTED when client signal IS aborted -> 499
    const abortController = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        abortController.abort();
        throw Object.assign(new Error("ECONNABORTED"), {
          code: "ECONNABORTED",
        });
      }),
    );
    const abortedReq = new NextRequest(
      "http://localhost:3002/api/proxy/plans/active",
      { method: "GET" },
    );
    Object.defineProperty(abortedReq, "signal", {
      value: abortController.signal,
    });
    const clientAbortedRes = await proxyUpstream(abortedReq, [
      "plans",
      "active",
    ]);
    expect(clientAbortedRes.status).toBe(499);
  });

  it("does not auto-renew Public Demo cookies or replay POST requests on 401, while GET still renews", async () => {
    runtimeMocks.isPublicDemoRequestHeaders.mockReturnValue(true);
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "http://server:3001/demo/session") {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              token: "fresh-demo-token",
              datasetVersion: "v2",
              expiresAt: "2030-01-01T00:00:00.000Z",
              readOnly: true,
              subject: "demo_guest",
              capabilities: ["profile:read"],
              user: { id: "demo_guest", name: "Demo", email: null, emailVerified: false },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      const cookie = new Headers(init?.headers).get("cookie") ?? "";
      if (!cookie.includes("fresh-demo-token")) {
        return new Response(JSON.stringify({ error_code: "UNAUTHORIZED" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    // POST /ai/today-suggestion must NOT mint a demo session or replay
    const postRes = await proxyUpstream(
      new NextRequest(
        "https://demo.trainingload.ai/api/proxy/ai/today-suggestion",
        {
          method: "POST",
          body: JSON.stringify({ locale: "de" }),
          headers: {
            host: "demo.trainingload.ai",
            "content-type": "application/json",
            "user-agent": "meta-externalagent/1.1",
          },
        },
      ),
      ["ai", "today-suggestion"],
    );
    expect(postRes.status).toBe(401);
    expect(
      fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname),
    ).toEqual(["/ai/today-suggestion"]);

    // GET /plans/active still renews and replays cleanly
    fetchMock.mockClear();
    const getRes = await proxyUpstream(
      new NextRequest("https://demo.trainingload.ai/api/proxy/plans/active", {
        method: "GET",
        headers: {
          host: "demo.trainingload.ai",
        },
      }),
      ["plans", "active"],
    );
    expect(getRes.status).toBe(200);
    expect(
      fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname),
    ).toEqual(["/plans/active", "/demo/session", "/plans/active"]);
  });

  it("identifies loopback upstream hosts and injects a reused direct undici Agent with unlimited headers/body timeout", async () => {
    expect(isLoopbackUpstreamUrl(new URL("http://127.0.0.1:3001/ai"))).toBe(true);
    expect(isLoopbackUpstreamUrl(new URL("http://localhost:3001/ai"))).toBe(true);
    expect(isLoopbackUpstreamUrl(new URL("http://[::1]:3001/ai"))).toBe(true);
    expect(isLoopbackUpstreamUrl(new URL("http://server:3001/ai"))).toBe(false);
    expect(isLoopbackUpstreamUrl(new URL("https://api.example.com/ai"))).toBe(false);

    const globalFetchSpy = vi.fn();
    vi.stubGlobal("fetch", globalFetchSpy);
    const loopbackFetchSpy = vi
      .spyOn(proxyUpstreamTransport, "loopbackFetch")
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }) as never,
      );

    const dispatchers: unknown[] = [];
    for (const baseUrl of [
      "http://127.0.0.1:3001",
      "http://localhost:3001",
      "http://[::1]:3001",
    ]) {
      runtimeMocks.serverApiBaseUrl = baseUrl;
      const res = await proxyUpstream(
        new NextRequest("http://127.0.0.1:3002/api/proxy/ai/today-suggestion", {
          method: "POST",
          body: JSON.stringify({ locale: "en" }),
          headers: { "content-type": "application/json" },
        }),
        ["ai", "today-suggestion"],
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      const lastCall = loopbackFetchSpy.mock.calls.at(-1);
      const init = lastCall?.[1] as { dispatcher?: unknown } | undefined;
      dispatchers.push(init?.dispatcher);
    }

    expect(globalFetchSpy).not.toHaveBeenCalled();
    expect(loopbackFetchSpy).toHaveBeenCalledTimes(3);
    const singletonAgent = getLoopbackProxyAgent();
    expect(singletonAgent).toBeInstanceOf(Agent);
    for (const dispatcher of dispatchers) {
      expect(dispatcher).toBe(singletonAgent);
    }

    // Verify non-loopback upstream keeps default global fetch without loopback dispatcher
    runtimeMocks.serverApiBaseUrl = "http://server:3001";
    globalFetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ remote: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const remoteRes = await proxyUpstream(
      new NextRequest("http://127.0.0.1:3002/api/proxy/plans/active", {
        method: "GET",
      }),
      ["plans", "active"],
    );
    expect(remoteRes.status).toBe(200);
    expect(globalFetchSpy).toHaveBeenCalledTimes(1);
    expect(
      (globalFetchSpy.mock.calls[0][1] as { dispatcher?: unknown } | undefined)
        ?.dispatcher,
    ).toBeUndefined();
    expect(loopbackFetchSpy).toHaveBeenCalledTimes(3);
  });

  it("proxies real loopback HTTP traffic through the direct undici Agent without external proxy interference", async () => {
    const server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ path: req.url, direct: true }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;

    try {
      runtimeMocks.serverApiBaseUrl = `http://127.0.0.1:${port}`;
      const res = await proxyUpstream(
        new NextRequest(
          `http://127.0.0.1:3002/api/proxy/ai/plan-execution-advice?surface=home`,
          { method: "GET" },
        ),
        ["ai", "plan-execution-advice"],
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        path: "/ai/plan-execution-advice?surface=home",
        direct: true,
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("retries idempotent GET and HEAD once on stale keep-alive socket errors and succeeds on second attempt", async () => {
    runtimeMocks.serverApiBaseUrl = "http://backend:3001";
    const staleSocketError = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("other side closed"), {
        code: "UND_ERR_SOCKET",
      }),
    });
    const connResetError = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("socket hang up"), {
        code: "ECONNRESET",
      }),
    });

    const getFetch = vi
      .fn()
      .mockRejectedValueOnce(staleSocketError)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", getFetch);

    const getRes = await proxyUpstream(
      new NextRequest(
        "http://localhost:3002/api/proxy/ai/coach/sessions/sid-1/messages",
        { method: "GET" },
      ),
      ["ai", "coach", "sessions", "sid-1", "messages"],
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ ok: true });
    expect(getFetch).toHaveBeenCalledTimes(2);

    const headFetch = vi
      .fn()
      .mockRejectedValueOnce(connResetError)
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", headFetch);

    const headRes = await proxyUpstream(
      new NextRequest("http://localhost:3002/api/proxy/health", {
        method: "HEAD",
      }),
      ["health"],
    );
    expect(headRes.status).toBe(200);
    expect(headFetch).toHaveBeenCalledTimes(2);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "never retries non-idempotent %s requests on ECONNRESET/UND_ERR_SOCKET",
    async (method) => {
      runtimeMocks.serverApiBaseUrl = "http://backend:3001";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const staleErr = Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("socket reset"), { code: "ECONNRESET" }),
      });
      const fetcher = vi.fn().mockRejectedValue(staleErr);
      vi.stubGlobal("fetch", fetcher);

      const res = await proxyUpstream(
        new NextRequest("http://localhost:3002/api/proxy/plans/active", {
          method,
          body: method === "DELETE" ? undefined : JSON.stringify({ a: 1 }),
          headers:
            method === "DELETE"
              ? undefined
              : { "content-type": "application/json" },
        }),
        ["plans", "active"],
      );

      expect(res.status).toBe(502);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(await res.json()).toEqual({
        error_code: "UPSTREAM_UNAVAILABLE",
        message: "API server is unavailable",
      });
      consoleErrorSpy.mockRestore();
    },
  );

  it("does not retry GET on ECONNREFUSED and emits sanitized diagnostic logs without secrets", async () => {
    runtimeMocks.serverApiBaseUrl = "http://backend:3001";
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const refusedErr = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("connect ECONNREFUSED"), {
        code: "ECONNREFUSED",
      }),
    });
    const fetcher = vi.fn().mockRejectedValue(refusedErr);
    vi.stubGlobal("fetch", fetcher);

    const res = await proxyUpstream(
      new NextRequest(
        "http://localhost:3002/api/proxy/ai/coach/sessions/sid-1/messages?token=secret-query-token",
        {
          method: "GET",
          headers: {
            "x-request-id": "req-502-diag-1",
            cookie: "better-auth.session_token=super-secret-cookie",
            authorization: "Bearer super-secret-bearer",
          },
        },
      ),
      ["ai", "coach", "sessions", "sid-1", "messages"],
    );

    expect(res.status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const rawBody = await res.text();
    expect(Buffer.byteLength(rawBody)).toBe(75);
    expect(JSON.parse(rawBody)).toEqual({
      error_code: "UPSTREAM_UNAVAILABLE",
      message: "API server is unavailable",
    });

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    const loggedText = String(consoleErrorSpy.mock.calls[0]?.[0] ?? "");
    const logged = JSON.parse(loggedText) as Record<string, unknown>;
    expect(logged).toMatchObject({
      event: "proxy_upstream_unavailable",
      requestId: "req-502-diag-1",
      method: "GET",
      pathname: "/ai/coach/sessions/sid-1/messages",
      causeCode: "ECONNREFUSED",
      retried: false,
    });
    expect(typeof logged.durationMs).toBe("number");
    expect(loggedText).not.toContain("super-secret-cookie");
    expect(loggedText).not.toContain("super-secret-bearer");
    expect(loggedText).not.toContain("secret-query-token");
    consoleErrorSpy.mockRestore();
  });
});
