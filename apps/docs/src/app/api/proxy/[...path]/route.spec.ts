import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

import { GET, POST } from "./route";

afterEach(() => {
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
      const client = new AbortController();
      const timeout = new AbortController();
      const deadline = vi
        .spyOn(AbortSignal, "timeout")
        .mockReturnValue(timeout.signal);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_, init: RequestInit) => {
          (cause === "client" ? client : timeout).abort();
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
      expect(deadline).toHaveBeenCalledWith(30_000);
      expect(response.status).toBe(cause === "client" ? 499 : 504);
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
