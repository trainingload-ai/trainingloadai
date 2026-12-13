import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fetchV2HomeDirect } from "./v2-home-server";

vi.mock("./activities-server", () => ({
  fetchActivitiesFeedDirect: vi.fn(async () => ({ items: [] })),
}));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify({ data: body }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("v2-home-server HP01 / HP02 / HP03", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("HP01: distinguishes /plans/active 503 failure (activePlanStatus='error') from confirmed empty plan and preserves scheduled.inPlan workouts", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/plans/active")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (url.includes("/plans/scheduled-workouts")) {
        return jsonResponse({
          inPlan: [
            {
              id: "wk-in-plan-1",
              planId: "plan-1",
              title: "Threshold Run",
              scheduledDate: "2026-12-09",
              sport: "RUN",
              status: "PLANNED",
            },
          ],
          independent: [
            {
              id: "wk-indep-1",
              title: "Core Mobility",
              scheduledDate: "2026-12-09",
              sport: "STRENGTH",
              status: "PLANNED",
            },
          ],
        });
      }
      if (url.includes("/users/profile")) {
        return jsonResponse({
          id: "u1",
          timezone: "Asia/Shanghai",
          preferredSports: ["RUN"],
          ftp: 260,
        });
      }
      if (url.includes("/users/settings")) {
        return jsonResponse({ UNIT_SYSTEM: "metric" });
      }
      if (url.includes("/ai/data-consent")) {
        return jsonResponse({ granted: false, status: "DECLINED" });
      }
      if (url.includes("/pmc/status")) {
        return jsonResponse({ ctl: 55, atl: 60, tsb: -5 });
      }
      if (url.includes("/pmc/extremes")) {
        return jsonResponse({ ctl: { max: 70 }, atl: { max: 80 } });
      }
      return jsonResponse(null);
    });

    const headers = new Headers({
      cookie: "better-auth.session_token=test-token",
    });
    const res = await fetchV2HomeDirect(headers, "zh");

    expect(fetchMock).toHaveBeenCalled();
    expect(res.activePlan).toBeNull();
    expect(res.activePlanStatus).toBe("error");
    expect(res.sectionErrors?.activePlan).toBe(true);
    expect((res.todayWorkouts ?? []).map((w) => w.id)).toEqual(
      expect.arrayContaining(["wk-in-plan-1", "wk-indep-1"]),
    );
    // HP03: SSR payload carries full userSettings & sportProfiles for immediate client cache hydration
    expect(res.userSettings).toEqual({ UNIT_SYSTEM: "metric" });
    expect(res.sportProfiles?.RUN?.ftp).toBe(260);
  });

  it("HP02: slow /pmc/extremes does not block /plans/scheduled-workouts from starting or completing within non-critical timeout", async () => {
    const timestamps: Record<string, number> = {};
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const now = Date.now();
      if (url.includes("/pmc/extremes")) {
        timestamps.extremesStart = now;
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            timestamps.extremesAborted = Date.now();
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      if (url.includes("/plans/scheduled-workouts")) {
        timestamps.scheduledStart = now;
        return jsonResponse({ inPlan: [], independent: [] });
      }
      if (url.includes("/plans/active")) {
        return jsonResponse(null);
      }
      if (url.includes("/users/profile")) {
        return jsonResponse({ id: "u1", timezone: "UTC", preferredSports: ["RUN"] });
      }
      if (url.includes("/users/settings")) {
        return jsonResponse({ UNIT_SYSTEM: "metric" });
      }
      if (url.includes("/ai/data-consent")) {
        return jsonResponse({ granted: false, status: "DECLINED" });
      }
      if (url.includes("/pmc/status")) {
        return jsonResponse({ ctl: 40, atl: 40, tsb: 0 });
      }
      return jsonResponse(null);
    });

    const headers = new Headers({
      cookie: "better-auth.session_token=test-token",
    });
    const res = await fetchV2HomeDirect(headers, "en", {
      criticalTimeoutMs: 2_000,
      nonCriticalTimeoutMs: 60,
    });

    expect(res.activePlanStatus).toBe("empty");
    expect(timestamps.scheduledStart).toBeDefined();
    expect(timestamps.extremesAborted).toBeDefined();
    // /plans/scheduled-workouts started immediately off profile, BEFORE /pmc/extremes timed out
    expect(timestamps.scheduledStart).toBeLessThanOrEqual(
      timestamps.extremesAborted,
    );
    expect(res.pmcExtremes).toBeNull();
  });
});
