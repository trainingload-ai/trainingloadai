import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DELETE, GET, OPTIONS, POST } from "./route";
import { GET as GET_SETUP_MD } from "./setup.md/route";

describe("/mcp and /mcp/setup.md BFF route handlers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("strips browser Cookie header, forwards Bearer & MCP protocol headers, and attaches Desktop internal credential", async () => {
    vi.stubEnv("CLIENT_INTERNAL_API_URL", "http://127.0.0.1:49999/api");
    vi.stubEnv("DESKTOP_INTERNAL_CREDENTIAL", "desktop-secret-123");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ jsonrpc: "2.0", result: { tools: [] }, id: 1 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "mcp-session-id": "sess-1",
          "set-cookie": "should-never-leak=1; Path=/",
          "access-control-allow-origin": "*",
        },
      }),
    );

    const request = new NextRequest("http://127.0.0.1:43211/mcp", {
      method: "POST",
      headers: {
        host: "127.0.0.1:43211",
        authorization: "Bearer tl_mcp_testtoken",
        cookie: "better-auth.session_token=secret-session",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        "mcp-session-id": "sess-1",
        "last-event-id": "evt-9",
        "x-trainingload-desktop-credential": "spoofed-value",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [upstreamUrl, init] = fetchSpy.mock.calls[0]!;
    expect(String(upstreamUrl)).toBe("http://127.0.0.1:49999/mcp");

    const forwardedHeaders = new Headers(init?.headers);
    expect(forwardedHeaders.has("cookie")).toBe(false);
    expect(forwardedHeaders.get("authorization")).toBe("Bearer tl_mcp_testtoken");
    expect(forwardedHeaders.get("mcp-protocol-version")).toBe("2025-06-18");
    expect(forwardedHeaders.get("mcp-session-id")).toBe("sess-1");
    expect(forwardedHeaders.get("last-event-id")).toBe("evt-9");
    expect(forwardedHeaders.get("x-trainingload-desktop-credential")).toBe(
      "desktop-secret-123",
    );

    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("mcp-session-id")).toBe("sess-1");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("blocks DNS Rebinding via disallowed Host header with 403 before touching upstream", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const request = new NextRequest("http://127.0.0.1:43211/mcp", {
      method: "POST",
      headers: {
        host: "evil.rebind.example:43211",
        authorization: "Bearer tl_mcp_testtoken",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      error: "forbidden_host",
    });
  });

  it("blocks cross-site browser Origin with 403 and allows configured self-host Origin", async () => {
    vi.stubEnv("SELF_HOST_SITE_ADDRESS", "https://training.example.com");
    vi.stubEnv("CLIENT_INTERNAL_API_URL", "http://server:3001");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const badOriginReq = new NextRequest("https://training.example.com/mcp", {
      method: "POST",
      headers: {
        host: "training.example.com",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: "{}",
    });
    const badRes = await POST(badOriginReq);
    expect(badRes.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();

    const goodOriginReq = new NextRequest("https://training.example.com/mcp", {
      method: "POST",
      headers: {
        host: "training.example.com",
        origin: "https://training.example.com",
        authorization: "Bearer tl_mcp_testtoken",
        "content-type": "application/json",
      },
      body: "{}",
    });
    const goodRes = await POST(goodOriginReq);
    expect(goodRes.status).toBe(200);
    expect(goodRes.headers.get("access-control-allow-origin")).toBe(
      "https://training.example.com",
    );
    expect(goodRes.headers.get("vary")).toContain("Origin");
  });

  it("handles OPTIONS preflight safely without wildcard CORS and rejects forbidden Origin", () => {
    const allowedReq = new NextRequest("http://127.0.0.1:43211/mcp", {
      method: "OPTIONS",
      headers: {
        host: "127.0.0.1:43211",
        origin: "http://localhost:43211",
      },
    });
    const allowedRes = OPTIONS(allowedReq);
    expect(allowedRes.status).toBe(204);
    expect(allowedRes.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:43211",
    );
    expect(allowedRes.headers.get("access-control-allow-headers")).toContain(
      "Authorization",
    );

    const blockedReq = new NextRequest("http://127.0.0.1:43211/mcp", {
      method: "OPTIONS",
      headers: {
        host: "127.0.0.1:43211",
        origin: "https://attacker.example",
      },
    });
    const blockedRes = OPTIONS(blockedReq);
    expect(blockedRes.status).toBe(403);
  });

  it("proxies GET and DELETE /mcp without cookies and streams SSE responses unbuffered", async () => {
    vi.stubEnv("CLIENT_INTERNAL_API_URL", "http://server:3001");

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("event: message\ndata: {}\n\n"));
        controller.close();
      },
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: -32000 } }), {
          status: 405,
          headers: { "content-type": "application/json", allow: "POST" },
        }),
      );

    const getRes = await GET(
      new NextRequest("http://127.0.0.1:43211/mcp", {
        method: "GET",
        headers: {
          host: "127.0.0.1:43211",
          authorization: "Bearer tl_mcp_stream",
          cookie: "session=should-strip",
        },
      }),
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("text/event-stream");
    expect(await getRes.text()).toContain("event: message");

    const delRes = await DELETE(
      new NextRequest("http://127.0.0.1:43211/mcp", {
        method: "DELETE",
        headers: {
          host: "127.0.0.1:43211",
          authorization: "Bearer tl_mcp_stream",
        },
      }),
    );
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get("allow")).toBe("POST");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("proxies GET /mcp/setup.md and preserves text/markdown response", async () => {
    vi.stubEnv("CLIENT_INTERNAL_API_URL", "http://127.0.0.1:49999/api");
    vi.stubEnv("DESKTOP_INTERNAL_CREDENTIAL", "desktop-secret-123");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("# TrainingLoad.ai Local MCP Setup Guide for AI Agents\n", {
        status: 200,
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          "cache-control": "public, max-age=300",
        },
      }),
    );

    const res = await GET_SETUP_MD(
      new NextRequest("http://127.0.0.1:43211/mcp/setup.md", {
        method: "GET",
        headers: {
          host: "127.0.0.1:43211",
          cookie: "session=strip-me",
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await res.text()).toContain("TrainingLoad.ai Local MCP Setup Guide");
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:49999/mcp/setup.md");
    const headers = new Headers(init?.headers);
    expect(headers.has("cookie")).toBe(false);
    expect(headers.get("x-trainingload-desktop-credential")).toBe(
      "desktop-secret-123",
    );
  });
});
