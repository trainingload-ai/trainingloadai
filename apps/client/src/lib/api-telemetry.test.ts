import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const trackApiFailureMock = vi.hoisted(() => vi.fn());
vi.mock("@deployment/analytics", async () => {
  const actual = await vi.importActual<typeof import("@deployment/analytics")>(
    "@deployment/analytics",
  );
  return {
    ...actual,
    trackApiFailure: trackApiFailureMock,
  };
});

import { ApiFetchError, sanitizeApiEndpoint } from "./api-error";
import { apiDownloadFetch, apiFetch } from "./api";
import {
  clearLastApiRequestIdForTest,
  extractErrorRequestId,
  getLastApiRequestId,
  setLastApiRequestId,
} from "./request-id";

describe("api telemetry & requestId handling", () => {
  beforeEach(() => {
    trackApiFailureMock.mockReset();
    clearLastApiRequestIdForTest();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sanitizes query strings, hashes, and dynamic IDs from endpoints", () => {
    expect(
      sanitizeApiEndpoint(
        "/activities/123456/streams/550e8400-e29b-41d4-a716-446655440000?token=secret#frag",
      ),
    ).toBe("/activities/:id/streams/:id");
    expect(sanitizeApiEndpoint("/users/cm4x9a1b2c3d4e5f6g7h8i9j?email=a@b.c")).toBe(
      "/users/:id",
    );
  });

  it("captures x-request-id on ApiFetchError and tracks 5xx without leaking query/body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 500,
          error_code: "INTERNAL_FAILURE",
          message: "Internal error",
        }),
        {
          status: 500,
          headers: {
            "content-type": "application/json",
            "x-request-id": "srv-err-trace-77",
          },
        },
      ),
    );

    let caught: unknown;
    try {
      await apiFetch("/plans/98765?token=secret", {
        method: "POST",
        body: JSON.stringify({ privateNote: "do not send" }),
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiFetchError);
    expect((caught as ApiFetchError).requestId).toBe("srv-err-trace-77");
    expect(getLastApiRequestId()).toBe("srv-err-trace-77");
    expect(trackApiFailureMock).toHaveBeenCalledTimes(1);
    expect(trackApiFailureMock).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/plans/:id",
        method: "POST",
        status: 500,
        requestId: "srv-err-trace-77",
        errorCode: "INTERNAL_FAILURE",
      }),
    );
    const serialized = JSON.stringify(trackApiFailureMock.mock.calls);
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("do not send");
  });

  it("reports network errors and critical 4xx (413/429/403) but skips AbortError and 404", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Not found" }), { status: 404 }),
    );
    await expect(apiFetch("/activities/1")).rejects.toThrow();
    expect(trackApiFailureMock).not.toHaveBeenCalled();

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      Object.assign(new Error("aborted"), { name: "AbortError" }),
    );
    await expect(apiFetch("/activities/2")).rejects.toThrow();
    expect(trackApiFailureMock).not.toHaveBeenCalled();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error_code: "RATE_LIMITED", message: "slow" }), {
        status: 429,
        headers: { "x-request-id": "srv-429-trace-01" },
      }),
    );
    await expect(apiFetch("/mcp/tokens", { method: "POST" })).rejects.toThrow();
    expect(trackApiFailureMock).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/mcp/tokens",
        method: "POST",
        status: 429,
        requestId: "srv-429-trace-01",
      }),
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("offline"));
    await expect(apiFetch("/dashboard")).rejects.toThrow();
    expect(trackApiFailureMock).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/dashboard",
        status: 0,
        errorCode: "NETWORK_ERROR",
      }),
    );
  });

  it("records lastApiRequestId only on failures, expires after TTL, and reports 502/download failures", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 200, data: { ok: true } }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-request-id": "srv-ok-ignore-01",
        },
      }),
    );
    await apiFetch("/dashboard");
    expect(getLastApiRequestId()).toBeUndefined();

    // TTL expiry check
    setLastApiRequestId("srv-ttl-trace-01", 1_000);
    expect(getLastApiRequestId(25_000)).toBe("srv-ttl-trace-01");
    expect(extractErrorRequestId(new Error("boom"), 32_000)).toBeUndefined();

    // 502 invalid envelope on 200 response
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("not-json", {
        status: 200,
        headers: { "x-request-id": "srv-502-trace-02" },
      }),
    );
    let caught502: unknown;
    try {
      await apiFetch("/plans/123");
    } catch (error) {
      caught502 = error;
    }
    expect((caught502 as ApiFetchError).status).toBe(502);
    expect((caught502 as ApiFetchError).requestId).toBe("srv-502-trace-02");
    expect(trackApiFailureMock).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/plans/:id",
        status: 502,
        requestId: "srv-502-trace-02",
        errorCode: "INVALID_RESPONSE",
      }),
    );

    // apiDownloadFetch failure carries requestId and reports telemetry
    trackApiFailureMock.mockReset();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error_code: "EXPORT_FAILED", message: "boom" }),
        {
          status: 500,
          headers: { "x-request-id": "srv-dl-trace-03" },
        },
      ),
    );
    let caughtDl: unknown;
    try {
      await apiDownloadFetch("/activities/42/export");
    } catch (error) {
      caughtDl = error;
    }
    expect((caughtDl as ApiFetchError).requestId).toBe("srv-dl-trace-03");
    expect(getLastApiRequestId()).toBe("srv-dl-trace-03");
    expect(trackApiFailureMock).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/activities/:id/export",
        status: 500,
        requestId: "srv-dl-trace-03",
        errorCode: "EXPORT_FAILED",
      }),
    );
  });
});
