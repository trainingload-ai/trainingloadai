import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import dayjs from "dayjs";

const { mockApiFetch, mockUpdatePlanWorkout, mockToastSuccess, mockToastError } =
  vi.hoisted(() => ({
    mockApiFetch: vi.fn(),
    mockUpdatePlanWorkout: vi.fn(),
    mockToastSuccess: vi.fn(),
    mockToastError: vi.fn(),
  }));

vi.mock("@/lib/api", () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
  ApiFetchError: class ApiFetchError extends Error {
    errorCode?: string;
    data?: unknown;
  },
}));

vi.mock("@/api/plans", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plans")>();
  return {
    ...actual,
    updatePlanWorkout: (...args: unknown[]) => mockUpdatePlanWorkout(...args),
  };
});

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn().mockResolvedValue(undefined),
}));

import { getCompetitionEvents } from "@/api/competition-events";
import { resolveEditableMarkerRange } from "@/components/calendar/calendar-schedule-model";
import { useCalendarEditing } from "./components/calendar-editing";
import { formatStandaloneCalendarActivitySummary } from "./components/CalendarDayButton";
import { useCalendarWeekScroll } from "./components/use-calendar-week-scroll";

describe("Calendar Web Batch 2B (Spec:S06, C02, C06A, C07, C08, C09, C10, CB03, WC01A, WC02)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Spec:S06 (Web): narrow drag reschedule sends expectedRevision + rescheduleOnly without stale prescription", () => {
    it("sends narrow reschedule request and rejects drops before plan anchor", async () => {
      const queryClient = new QueryClient();
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      mockUpdatePlanWorkout.mockResolvedValue({ id: "w-swim" });

      const { result } = renderHook(() => useCalendarEditing(), { wrapper });
      await act(async () => {
        await result.current.moveWorkout(
          {
            id: "w-swim",
            planId: "plan-1",
            scheduledDate: "2026-12-16",
            dayOffset: 2,
            revision: 7,
            sportType: "SWIM",
            name: "Swim 25yd",
            text: "easy 1000m",
            notes: "stale note",
          } as any,
          "2026-12-18",
        );
      });

      expect(mockUpdatePlanWorkout).toHaveBeenCalledWith("plan-1", "w-swim", {
        weekIndex: 1,
        dayIndex: 5,
        expectedRevision: 7,
        rescheduleOnly: true,
      });

      // Target before plan start (dayOffset < 0) is rejected cleanly without API call
      mockUpdatePlanWorkout.mockClear();
      await act(async () => {
        await result.current.moveWorkout(
          {
            id: "w-swim",
            planId: "plan-1",
            scheduledDate: "2026-12-16",
            dayOffset: 0,
            revision: 7,
            sportType: "SWIM",
          } as any,
          "2026-12-15",
        );
      });
      expect(mockUpdatePlanWorkout).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalledTimes(1);
    });
  });

  describe("C07 + B1 (Web): competition-events >400d queries are chunked and deduplicated", () => {
    it("splits a 3-year range into <=390-day chunks and keeps highest event version", async () => {
      mockApiFetch.mockImplementation(async (url: string) => {
        if (url.includes("startDate=2026-12-13")) {
          return {
            events: [
              { id: "ev-1", title: "Spring 10K", startDate: "2027-04-01", version: 1 },
              { id: "ev-boundary", title: "Boundary", startDate: "2028-01-07", version: 1 },
            ],
          };
        }
        return {
          events: [
            { id: "ev-boundary", title: "Boundary Updated", startDate: "2028-01-07", version: 2 },
            { id: "ev-2", title: "Future Marathon", startDate: "2029-10-15", version: 1 },
          ],
        };
      });

      const events = await getCompetitionEvents("2026-12-13", "2029-12-13", "PLANNED");
      expect(mockApiFetch.mock.calls.length).toBeGreaterThanOrEqual(3);
      for (const [url] of mockApiFetch.mock.calls) {
        const parsed = new URL(String(url), "http://localhost");
        const s = parsed.searchParams.get("startDate")!;
        const e = parsed.searchParams.get("endDate")!;
        expect(dayjs(e).diff(dayjs(s), "day")).toBeLessThanOrEqual(390);
      }
      expect(events.map((e) => `${e.id}:v${e.version}`)).toEqual([
        "ev-1:v1",
        "ev-boundary:v2",
        "ev-2:v1",
      ]);
    });
  });

  describe("C09: standalone activity card uses Activity.load, distinguishes walking, rounds minutes before hour split", () => {
    it("formats unnamed walking activity with load 43 and 7199s as Walk, load 43, 2h", () => {
      const zhSummary = formatStandaloneCalendarActivitySummary(
        {
          activityName: "",
          sportType: "RUN",
          sportDefinitionCode: "WALKING",
          timerTime: 7199,
          load: 43,
        },
        "zh",
      );
      expect(zhSummary.displayTitle).toBe("步行");
      expect(zhSummary.durText).toBe("2h");
      expect(zhSummary.loadText).toContain("43");

      const enSummary = formatStandaloneCalendarActivitySummary(
        {
          activityName: null,
          sportType: "WALKING",
          timerTime: 7199,
          load: 0,
        },
        "en",
      );
      expect(enSummary.displayTitle).toBe("Walk");
      expect(enSummary.durText).toBe("2h");
      expect(enSummary.loadText).toBeNull();
    });

    it("localizes generated and Apple Health default activity titles while preserving custom names", () => {
      const zhMap: Record<string, string> = {
        untitled: "未命名活动",
        "periods.morning": "上午{sport}",
        "periods.noon": "中午{sport}",
        "periods.afternoon": "下午{sport}",
        "periods.evening": "晚间{sport}",
        "periods.night": "夜间{sport}",
        "sports.run": "跑步",
        "sports.treadmillRun": "跑步机跑",
      };
      const tActivityTitle = (
        key: string,
        values?: Record<string, string | number>,
      ) =>
        (zhMap[key] ?? key).replace("{sport}", String(values?.sport ?? ""));

      expect(
        formatStandaloneCalendarActivitySummary(
          { activityName: "Evening Run", sportType: "RUN" },
          "zh",
          tActivityTitle,
        ).displayTitle,
      ).toBe("晚间跑步");

      expect(
        formatStandaloneCalendarActivitySummary(
          { activityName: "Lunch Run", sportType: "RUN" },
          "zh",
          tActivityTitle,
        ).displayTitle,
      ).toBe("中午跑步");

      expect(
        formatStandaloneCalendarActivitySummary(
          {
            activityName: "Treadmill Run",
            sportType: "RUN",
            startTime: "2026-12-20T12:00:00.000Z",
            timezone: "Asia/Shanghai",
          },
          "zh",
          tActivityTitle,
        ).displayTitle,
      ).toBe("晚间跑步机跑");

      expect(
        formatStandaloneCalendarActivitySummary(
          { activityName: "Morning Run with Alex", sportType: "RUN" },
          "zh",
          tActivityTitle,
        ).displayTitle,
      ).toBe("Morning Run with Alex");
    });
  });

  describe("C10: marker spans >60 days segment around clicked date", () => {
    it("clicking day 62 in a 62-day span edits [day 61..62] including clicked day", () => {
      const seg = resolveEditableMarkerRange("2027-01-01", "2027-03-03", "2027-03-03", 60);
      expect(seg).toEqual(["2027-03-02", "2027-03-03"]);
      expect(seg).toContain("2027-03-03");

      const firstSeg = resolveEditableMarkerRange("2027-01-01", "2027-03-03", "2027-01-15", 60);
      expect(firstSeg).toHaveLength(60);
      expect(firstSeg[0]).toBe("2027-01-01");
      expect(firstSeg[59]).toBe("2027-03-01");

      const exact60 = resolveEditableMarkerRange("2027-01-01", "2027-03-01", "2027-03-01", 60);
      expect(exact60).toHaveLength(60);
    });
  });

  describe("WC01A: displayedMonth stays locked to selected month until first manual user scroll", () => {
    it("does not switch month to adjacent visible-ratio month on initial tall-viewport alignment", () => {
      const prevResizeObserver = globalThis.ResizeObserver;
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      try {
        const onVisibleMonth = vi.fn();
        const navigate = vi.fn();
        const syncWeek = vi.fn();

        function Harness() {
          const scroll = useCalendarWeekScroll(
            "2026-11-16",
            "2026-11",
            navigate,
            syncWeek,
            onVisibleMonth,
            false,
            0,
          );
          return (
            <div ref={scroll.viewport} style={{ height: 960, overflow: "auto" }}>
              <div data-calendar-week="2026-11-16" data-calendar-week-end="2026-11-22" />
              <div data-calendar-week="2026-11-23" data-calendar-week-end="2026-11-29" />
              <div data-calendar-week="2026-11-30" data-calendar-week-end="2026-12-06" />
              <div data-calendar-week="2026-12-07" data-calendar-week-end="2026-12-13" />
              <div data-calendar-week="2026-12-14" data-calendar-week-end="2026-12-20" />
              <div data-calendar-week="2026-12-21" data-calendar-week-end="2026-12-27" />
            </div>
          );
        }

        const { container } = render(<Harness />);
        const scroller = container.firstElementChild as HTMLElement;
        Object.defineProperty(scroller, "clientHeight", { value: 960, configurable: true });
        Object.defineProperty(scroller, "scrollHeight", { value: 1600, configurable: true });
        scroller.scrollTo = vi.fn();

        expect(onVisibleMonth).not.toHaveBeenCalledWith("2026-12");
      } finally {
        globalThis.ResizeObserver = prevResizeObserver;
      }
    });
  });

  describe("C06A + C08 + WC02: retired manual adjustment dialog, shared mobile markers/projection, persistent selected ring", () => {
    const clientRoot = process.cwd();

    it("C06A: Web calendar/CalendarPageClient.tsx retired CalendarAdjustmentDialog and openAdjustment", () => {
      const clientSrc = readFileSync(
        path.join(clientRoot, "src/app/[locale]/(main)/calendar/CalendarPageClient.tsx"),
        "utf8",
      );
      expect(clientSrc).not.toContain("CalendarAdjustmentDialog");
      expect(clientSrc).not.toContain("openAdjustment");
      expect(clientSrc).not.toContain("onAdjustSchedule");
    });

    it("C02: calendar-schedule-item-dialog.tsx replaces marker ranges atomically in one request", () => {
      const dialogSrc = readFileSync(
        path.join(
          clientRoot,
          "src/components/calendar/calendar-schedule-item-dialog.tsx",
        ),
        "utf8",
      );
      expect(dialogSrc).toContain("useReplaceCalendarDayMarkersRange");
      expect(dialogSrc).toContain("replaceRangeMutation.mutateAsync");
    });

    it("C08: Web calendar/CalendarPageClient.tsx passes projected workoutsByDate + workoutChangeMarks to MobileCalendarMonthPanel, markersByDate to MobileCalendarTimeline, and conditionally mounts PlanTemplateLibraryDialog", () => {
      const pageSrc = readFileSync(
        path.join(clientRoot, "src/app/[locale]/(main)/calendar/page.tsx"),
        "utf8",
      );
      const clientSrc = readFileSync(
        path.join(clientRoot, "src/app/[locale]/(main)/calendar/CalendarPageClient.tsx"),
        "utf8",
      );
      expect(pageSrc).toContain("HydrationBoundary");
      expect(pageSrc).toContain("prefetchCalendarServerState");
      expect(clientSrc).toContain("workoutChangeMarks={projection?.marks}");
      expect(clientSrc).toContain("markersByDate={mobileMarkersByDate}");
      expect(clientSrc).toMatch(/\{templatesOpen\s*\?\s*\(\s*<PlanTemplateLibraryDialog/);
    });

    it("WC02: CalendarDayButton renders persistent selected state styling and data-calendar-selected attribute", () => {
      const dayBtnSrc = readFileSync(
        path.join(
          clientRoot,
          "src/app/[locale]/(main)/calendar/components/CalendarDayButton.tsx",
        ),
        "utf8",
      );
      expect(dayBtnSrc).toContain('data-calendar-selected={isSelected ? "true" : undefined}');
      expect(dayBtnSrc).toContain("ring-2 ring-inset ring-brand/70");
    });
  });
});
