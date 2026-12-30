import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isMcpBffHostAllowed,
  isMcpBffOriginAllowed,
  MAX_MCP_REQUEST_BYTES,
  proxyMcpRequest,
} from "./mcp-bff-proxy";
import { isLoopbackOriginUrl } from "@/components/mcp/mcp-setup-prompt";

vi.mock("./server-api-base-url", () => ({
  getServerApiBaseUrl: () => "http://127.0.0.1:3001",
}));

describe("mcp-bff-proxy security and streaming limits (P1-4, P2-4, P2-7)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("strictly validates Host and Origin headers against DNS rebinding and malformed values", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      SELF_HOST_SITE_ADDRESS: "https://coach.home.example",
    };
    expect(isMcpBffHostAllowed("127.0.0.1:43211", env)).toBe(true);
    expect(isMcpBffHostAllowed("localhost:43211", env)).toBe(true);
    expect(isMcpBffHostAllowed("[::1]:43211", env)).toBe(true);
    expect(isMcpBffHostAllowed("coach.home.example", env)).toBe(true);
    expect(isMcpBffHostAllowed("[::1].evil.com", env)).toBe(false);
    expect(isMcpBffHostAllowed("127.0.0.1:43211/evil", env)).toBe(false);
    expect(isMcpBffHostAllowed(" 127.0.0.1:43211", env)).toBe(false);
    expect(isMcpBffHostAllowed(null, env)).toBe(false);

    expect(isMcpBffOriginAllowed(null, env)).toBe(true);
    expect(isMcpBffOriginAllowed("http://127.0.0.1:43211", env)).toBe(true);
    expect(isMcpBffOriginAllowed("http://[::1]:43211", env)).toBe(true);
    expect(isMcpBffOriginAllowed("https://coach.home.example", env)).toBe(true);
    expect(isMcpBffOriginAllowed("http://127.0.0.1:43211/path", env)).toBe(
      false,
    );
    expect(isMcpBffOriginAllowed(" http://127.0.0.1:43211", env)).toBe(false);
    expect(isMcpBffOriginAllowed("", env)).toBe(false);
    expect(isMcpBffOriginAllowed("https://evil.example.test", env)).toBe(false);

    expect(isLoopbackOriginUrl("http://[::1]:43211/mcp")).toBe(true);
    expect(isLoopbackOriginUrl("http://127.0.0.1:43211/mcp")).toBe(true);
  });

  it("cancels chunked POST /mcp streams exceeding 1 MiB and returns 413 without buffering all bytes (P1-4)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    let chunksPulled = 0;
    let cancelled = false;
    const chunk = new Uint8Array(256 * 1024);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled <= 10) {
          controller.enqueue(chunk);
        } else {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    });

    const req = new NextRequest("http://127.0.0.1:43212/mcp", {
      method: "POST",
      headers: {
        host: "127.0.0.1:43212",
        "content-type": "application/json",
        authorization: "Bearer tl_mcp_test",
      },
      body: stream,
      duplex: "half",
    } satisfies NonNullable<ConstructorParameters<typeof NextRequest>[1]> & { duplex: "half" });

    const res = await proxyMcpRequest(req, "/mcp", { NODE_ENV: "test" });
    expect(res.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(
      Math.ceil(MAX_MCP_REQUEST_BYTES / chunk.byteLength) + 1,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects non-JSON POST /mcp early with 415 without forwarding upstream (P1-4)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const req = new NextRequest("http://127.0.0.1:43212/mcp", {
      method: "POST",
      headers: {
        host: "127.0.0.1:43212",
        "content-type": "text/plain",
      },
      body: "not-json",
    });

    const res = await proxyMcpRequest(req, "/mcp", { NODE_ENV: "test" });
    expect(res.status).toBe(415);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("strips upstream access-control-* headers and issues credential-less normalized CORS (P2-4)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "access-control-allow-origin": "https://spoofed.example",
          "access-control-allow-credentials": "true",
          "set-cookie": "session=leaked",
        },
      }),
    );

    const req = new NextRequest("http://127.0.0.1:43212/mcp", {
      method: "POST",
      headers: {
        host: "127.0.0.1:43212",
        origin: "http://127.0.0.1:43212",
        "content-type": "application/json",
        cookie: "better-auth.session=secret",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });

    const res = await proxyMcpRequest(req, "/mcp", { NODE_ENV: "test" });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "http://127.0.0.1:43212",
    );
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("forwards validated x-request-id to upstream and echoes upstream x-request-id back", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-request-id": "upstream-mcp-req-99",
        },
      }),
    );

    const req = new NextRequest("http://127.0.0.1:43212/mcp", {
      method: "POST",
      headers: {
        host: "127.0.0.1:43212",
        origin: "http://127.0.0.1:43212",
        "content-type": "application/json",
        "x-request-id": "client-mcp-req-01",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });

    const res = await proxyMcpRequest(req, "/mcp", { NODE_ENV: "test" });
    const forwardedHeaders = fetchSpy.mock.calls[0]?.[1]?.headers as Headers;
    expect(forwardedHeaders.get("x-request-id")).toBe("client-mcp-req-01");
    expect(res.headers.get("x-request-id")).toBe("upstream-mcp-req-99");
    expect(res.headers.get("access-control-expose-headers")).toContain(
      "X-Request-Id",
    );
  });

  it("echoes x-request-id and CORS headers on BFF-generated 413, 415, 502, and x-request-id on 499", async () => {
    const res415 = await proxyMcpRequest(
      new NextRequest("http://127.0.0.1:43212/mcp", {
        method: "POST",
        headers: {
          host: "127.0.0.1:43212",
          origin: "http://127.0.0.1:43212",
          "content-type": "text/plain",
          "x-request-id": "mcp-415-trace-01",
        },
        body: "plain",
      }),
      "/mcp",
      { NODE_ENV: "test" },
    );
    expect(res415.status).toBe(415);
    expect(res415.headers.get("x-request-id")).toBe("mcp-415-trace-01");
    expect(res415.headers.get("access-control-allow-origin")).toBe(
      "http://127.0.0.1:43212",
    );

    const res413 = await proxyMcpRequest(
      new NextRequest("http://127.0.0.1:43212/mcp", {
        method: "POST",
        headers: {
          host: "127.0.0.1:43212",
          origin: "http://127.0.0.1:43212",
          "content-type": "application/json",
          "content-length": String(MAX_MCP_REQUEST_BYTES + 10),
          "x-request-id": "mcp-413-trace-02",
        },
        body: "{}",
      }),
      "/mcp",
      { NODE_ENV: "test" },
    );
    expect(res413.status).toBe(413);
    expect(res413.headers.get("x-request-id")).toBe("mcp-413-trace-02");
    expect(res413.headers.get("access-control-allow-origin")).toBe(
      "http://127.0.0.1:43212",
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("down"));
    const res502 = await proxyMcpRequest(
      new NextRequest("http://127.0.0.1:43212/mcp", {
        method: "POST",
        headers: {
          host: "127.0.0.1:43212",
          origin: "http://127.0.0.1:43212",
          "content-type": "application/json",
          "x-request-id": "mcp-502-trace-03",
        },
        body: "{}",
      }),
      "/mcp",
      { NODE_ENV: "test" },
    );
    expect(res502.status).toBe(502);
    expect(res502.headers.get("x-request-id")).toBe("mcp-502-trace-03");
    expect(res502.headers.get("access-control-allow-origin")).toBe(
      "http://127.0.0.1:43212",
    );

    const controller = new AbortController();
    controller.abort();
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      Object.assign(new Error("aborted"), { name: "AbortError" }),
    );
    const req499 = {
      method: "POST",
      url: "http://127.0.0.1:43212/mcp",
      nextUrl: new URL("http://127.0.0.1:43212/mcp"),
      headers: new Headers({
        host: "127.0.0.1:43212",
        origin: "http://127.0.0.1:43212",
        "content-type": "application/json",
        "x-request-id": "mcp-499-trace-04",
      }),
      body: null,
      signal: controller.signal,
    } as unknown as NextRequest;
    const res499 = await proxyMcpRequest(
      req499,
      "/mcp",
      { NODE_ENV: "test" },
    );
    expect(res499.status).toBe(499);
    expect(res499.headers.get("x-request-id")).toBe("mcp-499-trace-04");
  });
});
