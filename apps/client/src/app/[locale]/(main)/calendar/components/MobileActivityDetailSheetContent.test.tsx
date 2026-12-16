import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../../packages/messages/client-core/zh.json";
import type { Activity } from "@/api/activities";
import { queryKeys } from "@/lib/query-keys";
import { MobileActivitySkeleton } from "./MobileActivitySkeleton";
import { MobileActivityRpeSection } from "./MobileActivityDetailSheetContent";

const mocks = vi.hoisted(() => ({
  updateActivitySessionRpe: vi.fn(),
  invalidateActivityDerivedCaches: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/api/activity", () => ({
  updateActivitySessionRpe: (...args: unknown[]) =>
    mocks.updateActivitySessionRpe(...args),
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateActivityDerivedCaches: (...args: unknown[]) =>
    mocks.invalidateActivityDerivedCaches(...args),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    error: (...args: unknown[]) => mocks.toastError(...args),
  },
}));

function renderRpeSection(activity: Partial<Activity>, queryClient?: QueryClient) {
  const client =
    queryClient ??
    new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MobileActivityRpeSection
          activity={
            {
              id: 42,
              hashId: "act-rpe-1",
              activityName: "Evening Run",
              sportType: "RUN",
              sessionRpe: null,
              ...activity,
            } as Activity
          }
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, queryClient: client };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invalidateActivityDerivedCaches.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("MobileActivityRpeSection star rating control", () => {
  it("renders a 5-star RPE selector instead of a 10-box number grid and displays half-star for odd RPE", () => {
    renderRpeSection({ sessionRpe: 1 });

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(radios.map((el) => el.getAttribute("data-rpe-star-value"))).toEqual([
      "2",
      "4",
      "6",
      "8",
      "10",
    ]);
    expect(radios.map((el) => el.getAttribute("data-rpe-star-state"))).toEqual([
      "half",
      "empty",
      "empty",
      "empty",
      "empty",
    ]);
    expect(screen.getByText("1/10")).toBeVisible();
    expect(screen.queryByRole("radio", { name: /3$/ })).toBeNull();
  });

  it("submits selected star RPE value, updates cache, and supports clearing", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(queryKeys.activity.detail("act-rpe-1"), {
      id: 42,
      hashId: "act-rpe-1",
      sessionRpe: null,
    });
    mocks.updateActivitySessionRpe.mockResolvedValueOnce({
      hashId: "act-rpe-1",
      sessionRpe: 8,
    });

    const { rerender } = renderRpeSection({ sessionRpe: null }, queryClient);
    expect(screen.getByText("未填写")).toBeVisible();

    const fourStar = screen.getByRole("radio", { name: "主观强度 (RPE) 8/10" });
    fireEvent.click(fourStar);

    await waitFor(() => {
      expect(mocks.updateActivitySessionRpe).toHaveBeenCalledWith("act-rpe-1", 8);
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("已保存主观强度");
    expect(mocks.invalidateActivityDerivedCaches).toHaveBeenCalledWith(queryClient);
    expect(
      queryClient.getQueryData<Activity>(queryKeys.activity.detail("act-rpe-1")),
    ).toMatchObject({
      sessionRpe: 8,
      processingStatus: "ANALYZING",
    });

    mocks.updateActivitySessionRpe.mockResolvedValueOnce({
      hashId: "act-rpe-1",
      sessionRpe: null,
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <MobileActivityRpeSection
            activity={
              {
                id: 42,
                hashId: "act-rpe-1",
                activityName: "Evening Run",
                sportType: "RUN",
                sessionRpe: 8,
              } as Activity
            }
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const radios = screen.getAllByRole("radio");
    expect(radios.map((el) => el.getAttribute("data-rpe-star-state"))).toEqual([
      "full",
      "full",
      "full",
      "full",
      "empty",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "清除" }));
    await waitFor(() => {
      expect(mocks.updateActivitySessionRpe).toHaveBeenCalledWith(
        "act-rpe-1",
        null,
      );
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("已清除主观强度");
  });
});

it("reserves the hero, tab strip and first plot before activity analysis mounts", () => {
  const { container } = render(
    <NextIntlClientProvider locale="zh" messages={zh}>
      <MobileActivitySkeleton fullPage />
    </NextIntlClientProvider>,
  );
  expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
  expect(container.querySelectorAll(".h-11")).toHaveLength(4);
  const blocks = container.querySelectorAll('[data-slot="skeleton"]');
  expect(blocks[0]).toHaveClass("h-[clamp(360px,44dvh,410px)]");
  expect(blocks[blocks.length - 1]).toHaveClass("h-[232px]");
});
