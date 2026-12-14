import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtimeMocks = vi.hoisted(() => ({
  isPublicDemoBrowser: vi.fn(() => true),
}));

vi.mock("@/public-demo/public-demo-runtime", () => ({
  configuredPublicDemoHost: () => "demo.trainingload.ai",
  isPublicDemoBrowser: () => runtimeMocks.isPublicDemoBrowser(),
  isPublicDemoRequestHeaders: () => false,
}));

import { apiFetch } from "./api";
import {
  getPublicDemoSessionGeneration,
  renewPublicDemoSession,
  requestPublicDemoSession,
  resetPublicDemoSessionState,
} from "./public-demo-session";
import { getV2Home } from "@/api/v2-home";
import {
  clearActivityFeedCaches,
  getActivityTimeline,
  getV2ActivitiesFeed,
} from "@/api/v2-activities";

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("public demo browser single-flight session renewal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    runtimeMocks.isPublicDemoBrowser.mockReturnValue(true);
    resetPublicDemoSessionState();
    clearActivityFeedCaches();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetPublicDemoSessionState();
    clearActivityFeedCaches();
  });

  it("coalesces 15 concurrent 401 apiFetch calls plus provider refresh into a single POST /api/public-demo/session", async () => {
    let tokenRenewed = false;
    let sessionPosts = 0;
    let resolveSessionPost!: (response: Response) => void;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/public-demo/session") {
        sessionPosts += 1;
        return await new Promise<Response>((resolve) => {
          resolveSessionPost = resolve;
        });
      }
      if (!tokenRenewed) {
        return jsonResponse(
          { error_code: "PUBLIC_DEMO_TOKEN_INVALID", message: "Invalid token" },
          401,
        );
      }
      return jsonResponse({ code: 0, data: { endpoint: url, ok: true } }, 200);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Provider mount refresh races with 15 concurrent API calls that all return 401.
    const providerPromise = requestPublicDemoSession({ bypassCooldown: true });
    const apiPromises = Array.from({ length: 15 }, (_, index) =>
      apiFetch<{ endpoint: string; ok: boolean }>(`/demo-endpoint-${index}`),
    );

    await vi.waitFor(() => {
      expect(sessionPosts).toBe(1);
    });

    tokenRenewed = true;
    resolveSessionPost(
      jsonResponse({
        datasetVersion: "v2-1.4.0-20261214",
        capabilities: ["profile:read"],
        user: {
          id: "demo_guest",
          name: "Demo",
          email: null,
          emailVerified: false,
        },
      }),
    );

    const [providerResult, ...apiResults] = await Promise.all([
      providerPromise,
      ...apiPromises,
    ]);

    expect(sessionPosts).toBe(1);
    expect(providerResult).toMatchObject({
      ok: true,
      session: { datasetVersion: "v2-1.4.0-20261214" },
    });
    expect(apiResults).toHaveLength(15);
    for (let i = 0; i < 15; i += 1) {
      expect(apiResults[i]).toEqual({
        endpoint: expect.stringContaining(`/demo-endpoint-${i}`),
        ok: true,
      });
    }
  });

  it("retries staggered 401s without issuing a second session request after generation advances", async () => {
    let sessionPosts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/public-demo/session") {
        sessionPosts += 1;
        return jsonResponse({
          datasetVersion: "v2-fresh",
          capabilities: ["profile:read"],
          user: { id: "demo_guest", name: null, email: null, emailVerified: false },
        });
      }
      return jsonResponse({ code: 0, data: { ok: true } }, 200);
    });
    vi.stubGlobal("fetch", fetchMock);

    const startedGeneration = getPublicDemoSessionGeneration();
    const first = await renewPublicDemoSession({
      failedGeneration: startedGeneration,
    });
    expect(first).toBe(true);
    expect(sessionPosts).toBe(1);

    // Late 401 from a request that started before the renewal completed.
    const lateRetry = await renewPublicDemoSession({
      failedGeneration: startedGeneration,
    });
    expect(lateRetry).toBe(true);
    expect(sessionPosts).toBe(1);
  });

  it("backs off and caps automatic retries after failures while allowing manual retry", async () => {
    let sessionPosts = 0;
    const fetchMock = vi.fn(async () => {
      sessionPosts += 1;
      if (sessionPosts <= 3) {
        return jsonResponse(
          { message: "Too Many Requests" },
          429,
          { "retry-after": "2" },
        );
      }
      return jsonResponse({
        datasetVersion: "v2-recovered",
        capabilities: ["profile:read"],
        user: { id: "demo_guest", name: null, email: null, emailVerified: false },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1st automatic failure sets a 2s cooldown.
    expect(await renewPublicDemoSession()).toBe(false);
    expect(sessionPosts).toBe(1);

    // Immediate retry within cooldown is skipped without calling fetch.
    expect(await renewPublicDemoSession()).toBe(false);
    expect(sessionPosts).toBe(1);

    // 2nd and 3rd failures after cooldowns exhaust automatic retries.
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await renewPublicDemoSession()).toBe(false);
    expect(sessionPosts).toBe(2);

    await vi.advanceTimersByTimeAsync(2_100);
    expect(await renewPublicDemoSession()).toBe(false);
    expect(sessionPosts).toBe(3);

    // Even after a long wait, automatic retries stay capped at 3 (no infinite loop).
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await renewPublicDemoSession()).toBe(false);
    expect(sessionPosts).toBe(3);

    // Explicit manual retry resets backoff and succeeds.
    const manual = await requestPublicDemoSession({ bypassCooldown: true });
    expect(manual).toMatchObject({
      ok: true,
      session: { datasetVersion: "v2-recovered" },
    });
    expect(sessionPosts).toBe(4);
  });

  it("does not abort the shared in-flight request when a single caller aborts", async () => {
    let resolveSession!: (response: Response) => void;
    let sessionPosts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        sessionPosts += 1;
        return new Promise<Response>((resolve) => {
          resolveSession = resolve;
        });
      }),
    );

    const controllerA = new AbortController();
    const callerA = requestPublicDemoSession({
      bypassCooldown: true,
      signal: controllerA.signal,
    });
    const callerB = requestPublicDemoSession({ bypassCooldown: true });

    controllerA.abort();
    await expect(callerA).rejects.toMatchObject({ name: "AbortError" });

    resolveSession(
      jsonResponse({
        datasetVersion: "v2-still-alive",
        capabilities: ["profile:read"],
        user: { id: "demo_guest", name: null, email: null, emailVerified: false },
      }),
    );
    await expect(callerB).resolves.toMatchObject({
      ok: true,
      session: { datasetVersion: "v2-still-alive" },
    });
    expect(sessionPosts).toBe(1);
  });

  it("shares single-flight demo renewal across getV2Home, getV2ActivitiesFeed, and getActivityTimeline", async () => {
    let renewed = false;
    let sessionPosts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/public-demo/session") {
          sessionPosts += 1;
          renewed = true;
          return jsonResponse({
            datasetVersion: "v2-demo",
            capabilities: ["profile:read"],
            user: { id: "demo_guest", name: null, email: null, emailVerified: false },
          });
        }
        if (!renewed) {
          return jsonResponse({ message: "Unauthorized" }, 401);
        }
        if (url.startsWith("/api/v2/home")) {
          return jsonResponse({
            activePlan: null,
            recentActivity: null,
            fitnessStatus: null,
            pmcExtremes: null,
            profile: null,
            weather: {
              status: "unavailable",
              summary: null,
              temperatureC: null,
              feelsLikeC: null,
              precipitationProbability: null,
              windKph: null,
              airQuality: null,
            },
            aiTodaySuggestion: null,
            aiDataConsent: null,
          });
        }
        if (url.startsWith("/api/v2/activities/feed")) {
          return jsonResponse({
            items: [],
            externalActivityMirrors: [],
            nextPage: null,
            summary: { count: 0, totalDistance: 0, totalLoad: null },
          });
        }
        return jsonResponse({ items: [], nextCursor: null, totalActivities: 0 });
      }),
    );

    const [home, feed, timeline] = await Promise.all([
      getV2Home("zh"),
      getV2ActivitiesFeed({ page: 1 }),
      getActivityTimeline({ limit: 5 }),
    ]);

    expect(sessionPosts).toBe(1);
    expect(home.activePlan).toBeNull();
    expect(feed.items).toEqual([]);
    expect(timeline.items).toEqual([]);
  });
});
