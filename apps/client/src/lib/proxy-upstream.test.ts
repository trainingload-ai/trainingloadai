import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxyUpstream } from "./proxy-upstream";

vi.mock("./server-api-base-url", () => ({
  getServerApiBaseUrl: () => "http://server:3001",
}));
afterEach(() => {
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
});
