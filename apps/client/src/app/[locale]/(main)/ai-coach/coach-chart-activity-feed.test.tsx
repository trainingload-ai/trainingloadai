import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getActivityTimeline,
  type V2ActivityListItem,
} from "@/api/v2-activities";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachChartActivityFeed } from "./coach-chart-activity-feed";
import { CoachActivityPreviewContext } from "./coach-preview-panel";
import { trainingChartFixture } from "./__fixtures__/coach-data";

vi.mock("@/api/v2-activities", () => ({ getActivityTimeline: vi.fn() }));
const activity = (hashId: string, sportType = "RUN") =>
  ({
    hashId,
    title: hashId,
    sportType,
    startTime: "2026-11-25T00:00:00Z",
    duration: 1800,
    distance: 5000,
    load: 32,
    note: null,
  }) as V2ActivityListItem;
const page = (
  hashId: string,
  nextCursor: string | null = null,
  sportType = "RUN",
) => ({
  items: [{ kind: "activity" as const, activity: activity(hashId, sportType) }],
  nextCursor,
  totalActivities: 2,
});
function mount() {
  const open = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <NextIntlClientProvider
        locale="zh"
        messages={zh}
        timeZone="Asia/Shanghai"
      >
        <CoachActivityPreviewContext.Provider value={open}>
          <CoachChartActivityFeed
            scope={{ ...trainingChartFixture.provenance, sportTypes: ["RUN", "SWIM"] }}
          />
        </CoachActivityPreviewContext.Provider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return open;
}
beforeEach(() => vi.clearAllMocks());
describe("chart activity feed", () => {
  it("keeps date/timezone/sport scope, pages in server order, and opens the chosen activity", async () => {
    vi.mocked(getActivityTimeline)
      .mockResolvedValueOnce(page("run-first", "next"))
      .mockResolvedValueOnce({
        ...page("swim-second", null, "SWIM"),
        items: [
          { kind: "activity", activity: activity("hidden-cycle", "CYCLING") },
          { kind: "activity", activity: activity("swim-second", "SWIM") },
        ],
      });
    const open = mount();
    fireEvent.click(await screen.findByRole("button", { name: "run-first" }));
    expect(open).toHaveBeenCalledWith(
      { kind: "activity_detail", hashId: "run-first", section: "overview" },
      "run-first",
    );
    expect(getActivityTimeline).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: trainingChartFixture.provenance.from,
        endDate: trainingChartFixture.provenance.to,
        timeZone: "Asia/Shanghai",
      }),
      { forceRefresh: true },
    );
    fireEvent.click(screen.getByRole("button", { name: "加载更多活动" }));
    await screen.findByRole("button", { name: "swim-second" });
    expect(screen.queryByText("hidden-cycle")).toBeNull();
    expect(
      screen.getAllByRole("article").map((node) => node.textContent),
    ).toEqual([
      expect.stringContaining("run-first"),
      expect.stringContaining("swim-second"),
    ]);
    expect(getActivityTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "next" }),
      { forceRefresh: true },
    );
  });
  it("retains loaded activities when loading the next page fails and retries that page", async () => {
    vi.mocked(getActivityTimeline)
      .mockResolvedValueOnce(page("first", "next"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(page("second"));
    mount();
    await screen.findByRole("button", { name: "first" });
    fireEvent.click(screen.getByRole("button", { name: "加载更多活动" }));
    const retry = await screen.findByRole("button", { name: /重试/ });
    expect(screen.getByRole("button", { name: "first" })).toBeVisible();
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "second" })).toBeVisible(),
    );
  });
});
