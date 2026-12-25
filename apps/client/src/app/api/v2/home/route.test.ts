import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

vi.mock("@/lib/server-api-base-url", () => ({
  getServerApiBaseUrl: () => "http://api.test",
}));
vi.mock("@/lib/bff-upstream-headers", () => ({
  buildBffServiceHeaders: () => new Headers(),
  buildBffInternalHeaders: () => new Headers(),
}));

const independent = {
  id: "independent",
  planId: null,
  name: "Ordinary run",
  text: "Run",
  notes: null,
  sportType: "RUN",
  status: "PLANNED",
  scheduledDate: "2026-07-06",
  sessionIndex: 1,
  dayOffset: 0,
  weekIndex: 1,
  dayIndex: 1,
  links: [],
  structure: {
    kind: "FREEFORM",
    version: 1,
    text: "Run",
    durationSeconds: 1800,
  },
  summary: { kind: "FREEFORM", durationSeconds: 1800, hardSession: null },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("home scheduled workout contract", () => {
  it.each([false, true])(
    "shows independent courses with active plan=%s using the athlete-local day",
    async (hasPlan) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-07-05T23:30:00Z"));
      const owned = {
        ...independent,
        id: "plan-workout",
        planId: "plan",
        name: "Plan run",
      };
      const fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname === "/plans/active")
          return Response.json({
            data: {
              plan: hasPlan
                ? {
                    id: "plan",
                    title: "Current plan",
                    workouts: [owned],
                    startDate: "2026-07-06",
                    currentWeekIndex: 1,
                  }
                : null,
            },
          });
        if (url.pathname === "/plans/scheduled-workouts") {
          expect(url.searchParams.get("start")).toBe("2026-07-06");
          expect(url.searchParams.get("end")).toBe("2026-07-06");
          return Response.json({
            data: {
              inPlan: hasPlan ? [owned] : [],
              independent: [independent],
            },
          });
        }
        if (url.pathname === "/users/profile")
          return Response.json({
            data: { timezone: "Asia/Shanghai", preferredSports: ["STRENGTH"] },
          });
        if (url.pathname === "/api/v2/activities/feed")
          return Response.json({ items: [] });
        return Response.json({ data: null });
      });
      vi.stubGlobal("fetch", fetch);
      const response = await GET(
        new NextRequest("http://client.test/api/v2/home", {
          headers: { cookie: "better-auth.session_token=synthetic" },
        }),
      );
      const home = await response.json();
      expect(home.todayDate).toBe("2026-07-06");
      expect(home.profile?.preferredSports).toEqual(["STRENGTH"]);
      expect(home.todayWorkouts).toHaveLength(hasPlan ? 2 : 1);
      expect(home.todayWorkouts).toContainEqual(
        expect.objectContaining({
          id: "independent",
          planId: null,
          title: "Ordinary run",
          durationSeconds: 1800,
        }),
      );
      expect(home.activePlan?.id ?? null).toBe(hasPlan ? "plan" : null);
    },
  );

  it.each([
    { today: "2026-11-27", currentWeekIds: [] },
    { today: "2026-12-01", currentWeekIds: ["first", "legacy", "sunday"] },
  ])("uses the calendar week for a fixed plan on $today", async ({ today, currentWeekIds }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${today}T01:00:00Z`));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/plans/active") {
        return Response.json({ data: { plan: {
          id: "plan",
          title: "Fixed plan",
          planningMode: "FIXED",
          startDate: "2026-11-30",
          currentWeekIndex: 1,
          workouts: [
            { ...independent, id: "next-monday", scheduledDate: "2026-12-07" },
            { ...independent, id: "sunday", scheduledDate: "2026-12-06", weekIndex: 2 },
            { ...independent, id: "legacy", scheduledDate: null, dayOffset: 2 },
            { ...independent, id: "first", scheduledDate: "2026-12-01" },
          ],
        } } });
      }
      if (pathname === "/users/profile") {
        return Response.json({ data: { timezone: "Asia/Shanghai" } });
      }
      return Response.json({ data: null });
    }));

    const response = await GET(new NextRequest("http://client.test/api/v2/home", {
      headers: { cookie: "better-auth.session_token=synthetic" },
    }));
    const home = await response.json();
    expect(home.activePlan.currentWeekIndex).toBe(1);
    expect(home.activePlan.currentWeekWorkouts.map((workout: { id: string }) => workout.id))
      .toEqual(currentWeekIds);
    expect(home.activePlan.nextWorkout.scheduledDate).toBe("2026-12-01");
  });

  it("prefetches cached today suggestion and AI consent in parallel and tolerates non-401 failures", async () => {
    const cachedSuggestion = {
      version: 2,
      suggestionId: "cached-1",
      headline: "Keep it aerobic",
      summary: "Spin easy for 40 minutes.",
      source: "cache",
      tags: ["Recovery"],
      shouldRefresh: false,
      generatedAt: "2026-12-11T05:20:20.000Z",
    };
    const consent = {
      state: "GRANTED",
      granted: true,
      promptRequired: false,
      required: true,
      version: "v1",
      provider: "deepseek",
      recipient: "DeepSeek",
      decidedAt: "2026-12-10T00:00:00.000Z",
    };
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        requestedUrls.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);
        if (url.pathname === "/ai/today-suggestion") {
          expect(init?.method).toBe("POST");
          expect(JSON.parse(String(init?.body ?? "{}"))).toEqual({
            locale: "zh",
            timezone: "Asia/Shanghai",
            cachedOnly: true,
            contractVersion: 3,
          });
          return Response.json({ data: cachedSuggestion });
        }
        if (url.pathname === "/ai/data-consent") {
          return Response.json({ data: consent });
        }
        if (url.pathname === "/users/profile") {
          return Response.json({ data: { timezone: "Asia/Shanghai" } });
        }
        return Response.json({ data: null });
      }),
    );

    const response = await GET(
      new NextRequest("http://client.test/api/v2/home?locale=zh", {
        headers: { cookie: "better-auth.session_token=synthetic" },
      }),
    );
    expect(response.status).toBe(200);
    const home = await response.json();
    expect(home.aiTodaySuggestion).toEqual(cachedSuggestion);
    expect(home.aiDataConsent).toEqual(consent);
    expect(requestedUrls).toContain("POST /ai/today-suggestion");
    expect(requestedUrls).toContain("GET /ai/data-consent");

    // Non-401 upstream errors on today-suggestion or consent must degrade to null without failing /api/v2/home.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (
          url.pathname === "/ai/today-suggestion" ||
          url.pathname === "/ai/data-consent"
        ) {
          return new Response("upstream error", { status: 503 });
        }
        if (url.pathname === "/users/profile") {
          return Response.json({ data: { timezone: "Asia/Shanghai" } });
        }
        return Response.json({ data: null });
      }),
    );
    const degraded = await GET(
      new NextRequest("http://client.test/api/v2/home?locale=zh", {
        headers: { cookie: "better-auth.session_token=synthetic" },
      }),
    );
    expect(degraded.status).toBe(200);
    const degradedBody = await degraded.json();
    expect(degradedBody.aiTodaySuggestion).toBeNull();
    expect(degradedBody.aiDataConsent).toBeNull();
  });
});
