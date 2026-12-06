import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanWorkoutActivityLinkControl } from "./plan-workout-activity-link-control";
import { MobileViewWorkoutDialog } from "./mobile-view-workout-dialog";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { getV2ActivitiesFeed } from "@/api/v2-activities";
import { replaceActivityPlanLink } from "@/api/activity-plan-link";
import type { PlanWorkout } from "@/api/plans";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/hooks/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-mobile")>()),
  useMobileOnlyOpen: (open: boolean) => open,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@/api/activity-plan-link", () => ({
  removeActivityPlanLink: vi.fn(),
  replaceActivityPlanLink: vi.fn(),
}));

vi.mock("@/api/v2-activities", () => ({
  getV2ActivitiesFeed: vi.fn(),
}));

describe("PlanWorkoutActivityLinkControl", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  const mobileWorkout = {
    id: "workout-one",
    planId: "plan-one",
    name: "Easy run",
    sportType: "RUN",
    scheduledDate: "2026-12-05",
    status: "PLANNED",
    links: [],
    structure: { kind: "ENDURANCE", version: 1, blocks: [] },
    summary: { kind: "ENDURANCE", durationSeconds: 1800, stepCount: 0 },
  } as unknown as PlanWorkout;

  function renderMobilePicker() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MobileViewWorkoutDialog
          open
          loading={false}
          pending={false}
          workout={mobileWorkout}
          onOpenChange={vi.fn()}
          onPostpone={vi.fn()}
          onSkip={vi.fn()}
        />
      </QueryClientProvider>,
    );
  }

  it("centers the mobile action icon and label as one group", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <PlanWorkoutActivityLinkControl
          workoutId="workout-one"
          sportType="RUN"
          scheduledDateKey="2026-08-11"
          links={[]}
          mobileAction
        />
      </QueryClientProvider>,
    );

    const label = screen.getByText("linkActivityAction");
    expect(label).toHaveClass("text-center");
    expect(label).not.toHaveClass("flex-1", "text-left");
    expect(label.parentElement).toHaveClass("justify-center");
  });

  it("switches to the activity page inside the same mobile drawer and returns from the empty state", async () => {
    vi.mocked(getV2ActivitiesFeed).mockResolvedValue({
      items: [],
    } as unknown as Awaited<ReturnType<typeof getV2ActivitiesFeed>>);
    renderMobilePicker();
    fireEvent.click(screen.getByRole("button", { name: "linkShort" }));
    expect(await screen.findByText("page.emptyTitle")).toBeVisible();
    expect(screen.getByRole("heading", { name: "page.title" })).toHaveFocus();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "page.title" })).toBeVisible();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(getV2ActivitiesFeed).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: "2026-12-05",
        endDate: "2026-12-05",
        sportType: "RUN",
      }),
      { forceRefresh: true },
    );
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(screen.getByRole("button", { name: "linkShort" })).toHaveFocus();
    expect(screen.queryByText("page.emptyTitle")).not.toBeInTheDocument();
  });

  it("uses the same activity page for capsule actions in an embedded plan or calendar sheet", async () => {
    vi.mocked(getV2ActivitiesFeed).mockResolvedValue({
      items: [],
    } as unknown as Awaited<ReturnType<typeof getV2ActivitiesFeed>>);
    const queryClient = new QueryClient();
    const onOpenChange = vi.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <MobileSheet
          open
          fullScreen
          title="Workout details"
          onOpenChange={onOpenChange}
        >
          <PlanWorkoutActivityLinkControl
            workoutId="workout-one"
            sportType="RUN"
            scheduledDateKey="2026-12-05"
            links={[]}
            capsule
          />
        </MobileSheet>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "linkShort" }));
    expect(await screen.findByText("page.emptyTitle")).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "page.title" })).toHaveFocus();
    expect(
      screen.queryByRole("heading", { name: "Workout details" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(screen.getByRole("button", { name: "linkShort" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "linkShort" }));
    expect(await screen.findByText("page.emptyTitle")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("retries a failed activity load and confirms replacing an occupied activity before returning", async () => {
    vi.mocked(getV2ActivitiesFeed)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({
        items: [
          {
            hashId: "activity-one",
            title: "River loop",
            sportType: "RUN",
            duration: 1800,
            linkedPlanWorkout: {
              workoutId: "other-workout",
              name: "Other run",
            },
          },
        ],
      } as unknown as Awaited<ReturnType<typeof getV2ActivitiesFeed>>);
    vi.mocked(replaceActivityPlanLink).mockResolvedValue(
      undefined as unknown as Awaited<
        ReturnType<typeof replaceActivityPlanLink>
      >,
    );
    renderMobilePicker();
    fireEvent.click(screen.getByRole("button", { name: "linkShort" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "page.loadFailed",
    );
    expect(screen.queryByText("page.emptyTitle")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "page.retry" }));
    fireEvent.click(await screen.findByRole("button", { name: /River loop/ }));
    expect(screen.getByText("confirm.replaceTitle")).toBeVisible();
    expect(replaceActivityPlanLink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "confirm.confirm" }));
    await waitFor(() =>
      expect(replaceActivityPlanLink).toHaveBeenCalledWith(
        "activity-one",
        "workout-one",
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "linkShort" })).toBeVisible(),
    );
  });
});
