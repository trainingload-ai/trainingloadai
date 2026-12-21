import React from "react";
import dayjs from "dayjs";
import { CalendarDayButton } from "./CalendarDayButton";
import { MobileActivityDetailSheetContent } from "./MobileActivityDetailSheetContent";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import type { Activity } from "@/api/activities";
import { queryKeys } from "@/lib/query-keys";
import { CalendarActivityInspector } from "./CalendarActivityInspector";

const mocks = vi.hoisted(() => ({
  demo: false,
  fetchActivity: vi.fn(),
  updateActivityTitle: vi.fn(),
  deleteActivity: vi.fn(),
  openWithPrompt: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/api/activities", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/api/activities")>();
  return {
    ...original,
    fetchActivity: mocks.fetchActivity,
    updateActivityTitle: (...args: unknown[]) =>
      mocks.updateActivityTitle(...args),
  };
});

vi.mock("@/api/activity", () => ({
  deleteActivity: (...args: unknown[]) => mocks.deleteActivity(...args),
  updateActivitySessionRpe: vi.fn(),
}));

vi.mock("@/api/useActivityLayer", () => ({
  useActivityLayer: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/api/sports", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/api/sports")>();
  return {
    ...original,
    useSportCatalog: () => ({ data: [] }),
    getSportDisplayName: () => "跑步",
  };
});

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: mocks.openWithPrompt }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: mocks.demo }),
}));

vi.mock("@/components/activities/map-thumbnail", () => ({
  MapThumbnail: () => <div data-testid="map-thumbnail" />,
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    error: (...args: unknown[]) => mocks.toastError(...args),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.demo = false;
});

afterEach(() => {
  cleanup();
});

describe("CalendarActivityInspector inline activity rename", () => {
  const run: Activity = {
    id: 901, hashId: "run", activityName: "Evening Run", titleSource: "AUTO",
    sportType: "RUN", startTime: "2026-12-20T19:00:00", timezone: "Asia/Shanghai",
  };

  it.each([
    { writable: true, demo: false, editable: true },
    { writable: false, demo: false, editable: false },
    { writable: true, demo: true, editable: false },
  ])("shows the localized subtitle and gates editing for %j", ({ writable, demo, editable }) => {
    mocks.demo = demo;
    mocks.fetchActivity.mockImplementation(() => new Promise(() => {}));
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <MobileActivityDetailSheetContent
            allowTitleEdit={writable}
            previewActivity={{
              ...run, linkedPlanWorkout: {
                planId: "p", workoutId: "w", sportType: "RUN", name: "Tempo", source: "MANUAL",
              },
            }}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Tempo" })).toBeVisible();
    expect(screen.getByTitle("晚间跑步")).toBeVisible();
    expect(Boolean(screen.queryByRole("button", { name: "重命名活动" }))).toBe(editable);
  });

  it("uses the first Escape for editing and the second for the day popover", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    client.setQueryData(queryKeys.activity.detail("run"), run);
    const { container } = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CalendarDayButton
            date={dayjs("2026-12-20")} isPast={false} isToday={false}
            isSelected={false} onSelect={vi.fn()} activities={[run]} planWorkouts={[]}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(container.querySelector('[data-calendar-activity="run"]')!);
    fireEvent.click(await screen.findByRole("button", { name: "重命名活动" }));
    const input = screen.getByLabelText("活动标题");
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByLabelText("活动标题")).not.toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "重命名活动" });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(mocks.updateActivityTitle).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: "Escape" });
    await waitFor(() => expect(trigger).not.toBeInTheDocument());
  });

  it("opens inline rename editor, saves custom title, updates header and Ask AI prompt immediately", async () => {
    const activity: Activity = {
      id: 901,
      hashId: "cal-act-901",
      activityName: "Evening Run",
      titleSource: "AUTO",
      originalTitle: null,
      sportType: "RUN",
      startTime: "2026-12-20T11:08:00.000Z",
      timezone: "Asia/Shanghai",
      duration: 1800,
      distance: 5000,
    };
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    });
    queryClient.setQueryData(queryKeys.activity.detail("cal-act-901"), activity);

    mocks.fetchActivity.mockResolvedValue({
      ...activity, activityName: "河滨慢跑 5K", titleSource: "USER_CUSTOM",
    });
    mocks.updateActivityTitle.mockResolvedValueOnce({
      hashId: "cal-act-901",
      activityId: 901,
      activityName: "河滨慢跑 5K",
      titleSource: "USER_CUSTOM",
      originalTitle: null,
    });

    const onAskCoach = vi.fn();

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CalendarActivityInspector
            activity={activity}
            onAskCoach={onAskCoach}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole("heading", { name: "晚间跑步" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "重命名活动" }));
    const input = screen.getByLabelText("活动标题") as HTMLInputElement;
    expect(input.value).toBe("晚间跑步");

    fireEvent.change(input, { target: { value: "河滨慢跑 5K" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mocks.updateActivityTitle).toHaveBeenCalledWith(
        "cal-act-901",
        "河滨慢跑 5K",
      );
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "河滨慢跑 5K" })).toBeVisible();
    });

    expect(screen.getByRole("button", { name: "重命名活动" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "问 Trainingload AI" }));
    expect(onAskCoach).toHaveBeenCalledWith(
      expect.stringContaining("「河滨慢跑 5K」"),
    );
  });
});
