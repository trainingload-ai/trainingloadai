import { afterEach, describe, expect, it, vi } from "vitest";
import dayjs from "dayjs";
import { hydrate, QueryClient } from "@tanstack/react-query";
vi.mock("server-only", () => ({}));
import { prefetchCalendarServerState } from "./calendar-server";
import { calendarInitialFetchRangeYmd } from "@/app/[locale]/(main)/calendar/components/utils";
import {
  CALENDAR_ACTIVE_PLAN_META_KEY,
  CALENDAR_DAY_MARKER_QUERY_KEY,
  calendarWorkingDraftKey,
} from "@/app/[locale]/(main)/calendar/components/calendar-query-keys";
import { queryKeys } from "@/lib/query-keys";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify({ data: body }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("calendar-server prefetch (Item 231 B2)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes a tight initial window covering [-14d, +28d] and full month grid without 7-month overfetch", () => {
    const midMonth = calendarInitialFetchRangeYmd("2026-12-14");
    expect(midMonth.start).toBe("2026-11-25");
    expect(midMonth.end).toBe("2027-01-11");
    expect(dayjs(midMonth.end).diff(dayjs(midMonth.start), "day")).toBeLessThanOrEqual(
      65,
    );

    const startOfMonth = calendarInitialFetchRangeYmd("2026-12-01");
    expect(startOfMonth.start <= "2026-11-17").toBe(true);
    expect(startOfMonth.end >= "2027-01-06").toBe(true);
  });

  it("prefetches lightweight active-plan metadata, working draft, and tight window queries in parallel", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("/plans/active?from=1970-01-01&through=1970-01-01")) {
        return jsonResponse({
          plan: {
            id: "plan-primary",
            title: "Marathon Prep",
            status: "ACTIVE",
            planningMode: "ROLLING",
            periodWeeks: null,
            startDate: "2026-10-01",
            endDate: null,
            currentWeekIndex: 11,
            currentDayIndex: 1,
            workouts: [],
          },
        });
      }
      if (url.includes("/plans/plan-primary/calendar-working-draft")) {
        return jsonResponse(null);
      }
      if (url.includes("/plans/scheduled-workouts")) {
        return jsonResponse({
          inPlan: [{ id: "w-1", scheduledDate: "2026-12-14", name: "Tempo Run" }],
          independent: [],
        });
      }
      if (url.includes("/competition-events")) {
        return jsonResponse({ events: [{ id: "ev-1", title: "10K Race", startDate: "2026-12-20" }] });
      }
      if (url.includes("/pmc/data")) {
        return jsonResponse([{ date: "2026-12-14", value: 65 }]);
      }
      if (url.includes("/activities?")) {
        return jsonResponse({ activities: [{ id: 101, startTime: "2026-12-14T07:00:00Z" }], total: 1 });
      }
      if (url.includes("/plans/calendar/day-markers")) {
        return jsonResponse({ markers: [{ id: "mk-1", date: "2026-12-15", type: "REST", note: "Easy" }] });
      }
      return jsonResponse(null);
    });

    const headers = new Headers({
      cookie: "better-auth.session_token=test-session",
    });
    const result = await prefetchCalendarServerState(headers, {
      urlDateParam: "2026-12-14",
    });

    expect(result.anchorDate).toBe("2026-12-14");
    expect(result.initialWindow).toEqual({
      start: "2026-11-25",
      end: "2027-01-11",
    });

    // Must never fetch unscoped full /plans/active
    expect(
      requestedUrls.some((url) => /\/plans\/active(?:\?|$)/.test(url) && !url.includes("from=1970-01-01")),
    ).toBe(false);
    expect(
      requestedUrls.some((url) =>
        url.includes("/plans/plan-primary/calendar-working-draft"),
      ),
    ).toBe(true);

    const client = new QueryClient();
    hydrate(client, result.dehydratedState);

    expect(client.getQueryData(CALENDAR_ACTIVE_PLAN_META_KEY)).toMatchObject({
      plan: { id: "plan-primary" },
    });
    expect(
      client.getQueryData(calendarWorkingDraftKey("plan-primary")),
    ).toBeNull();
    expect(
      client.getQueryData(
        queryKeys.plans.scheduled("2026-11-25", "2027-01-11"),
      ),
    ).toMatchObject({ inPlan: [{ id: "w-1" }] });
    expect(
      client.getQueryData(
        queryKeys.competitionEvents.range(
          "2026-11-25",
          "2027-01-11",
          "ALL_WITH_CANCELLED",
        ),
      ),
    ).toHaveLength(1);
    expect(
      client.getQueryData(
        queryKeys.pmc.series({ startDate: "2026-11-25", endDate: "2027-01-11" }),
      ),
    ).toHaveLength(1);
    expect(
      client.getQueryData(
        queryKeys.activity.monthly(
          "2026-11-25",
          "2027-01-11",
          undefined,
          "startTime",
          "asc",
        ),
      ),
    ).toMatchObject({ total: 1 });
    expect(
      client.getQueryData([
        ...CALENDAR_DAY_MARKER_QUERY_KEY,
        "2026-11-25",
        "2027-01-11",
      ]),
    ).toHaveLength(1);
    client.clear();
  });

  it("skips upstream requests when no session cookie is present", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await prefetchCalendarServerState(new Headers(), {
      urlDateParam: "2026-12-14",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.anchorDate).toBe("2026-12-14");
    expect(result.dehydratedState.queries).toEqual([]);
  });

  it("forwards explicit locale as x-lang without mutating read-only request headers", async () => {
    const seenLangs: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const h = new Headers(init?.headers);
      seenLangs.push(h.get("x-lang") ?? "");
      return jsonResponse({ markers: [] });
    });
    const readOnlyHeaders = new Headers({
      cookie: "better-auth.session_token=test-session",
    });
    readOnlyHeaders.set = () => {
      throw new Error("Headers cannot be modified.");
    };

    await prefetchCalendarServerState(readOnlyHeaders, {
      urlDateParam: "2026-12-14",
      locale: "zh",
    });

    expect(seenLangs.length).toBeGreaterThan(0);
    expect(seenLangs.every((lang) => lang === "zh")).toBe(true);
  });
});
