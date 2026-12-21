import React from "react";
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
    fetchActivity: vi.fn(),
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
  usePublicDemo: () => ({ active: false }),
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
});

afterEach(() => {
  cleanup();
});

describe("CalendarActivityInspector inline activity rename", () => {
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

    fireEvent.click(screen.getByRole("button", { name: "问 Trainingload AI" }));
    expect(onAskCoach).toHaveBeenCalledWith(
      expect.stringContaining("「河滨慢跑 5K」"),
    );
  });
});
