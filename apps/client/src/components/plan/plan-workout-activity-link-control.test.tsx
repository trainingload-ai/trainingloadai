import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanWorkoutActivityLinkControl, isWorkoutActivityCandidate } from "./plan-workout-activity-link-control";
import { MobileViewWorkoutDialog } from "./mobile-view-workout-dialog";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { getV2ActivitiesFeed, clearActivityFeedCaches } from "@/api/v2-activities";
import { replaceActivityPlanLink, removeActivityPlanLink } from "@/api/activity-plan-link";
import type { PlanWorkout } from "@/api/plans";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "zh",
}));

vi.mock("@/hooks/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-mobile")>()),
  useMobileOnlyOpen: (open: boolean) => open,
}));

vi.mock("@/api/sports", () => ({
  useSportCatalog: () => ({ data: [] }),
  getSportDisplayName: (_catalog: unknown, activity: { sportType: string }) => activity.sportType,
}));
vi.mock("@/hooks/useUserProfile", () => ({ useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }) }));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@/api/activity-plan-link", () => ({
  removeActivityPlanLink: vi.fn(),
  replaceActivityPlanLink: vi.fn(),
}));

vi.mock("@/api/v2-activities", () => ({
  getV2ActivitiesFeed: vi.fn(),
  clearActivityFeedCaches: vi.fn(),
}));

describe("PlanWorkoutActivityLinkControl", () => {
  it("matches fitness subtypes while excluding occupied and unrelated activities", () => {
    const strength = { sportType: "UNKNOWN", subSportType: "STRENGTH_TRAINING" } as Parameters<typeof isWorkoutActivityCandidate>[0];
    const stretching = { sportType: "UNKNOWN", subSportType: "STRETCHING" } as Parameters<typeof isWorkoutActivityCandidate>[0];
    expect(isWorkoutActivityCandidate(strength, "STRENGTH")).toBe(true);
    expect(isWorkoutActivityCandidate(stretching, "STRETCHING")).toBe(true);
    expect(isWorkoutActivityCandidate(stretching, "STRENGTH")).toBe(false);
    expect(isWorkoutActivityCandidate(strength, "STRETCHING")).toBe(false);
    expect(isWorkoutActivityCandidate({ ...strength, sportType: "CYCLING", subSportType: null }, "STRENGTH")).toBe(false);
    expect(isWorkoutActivityCandidate({ ...strength, linkedPlanWorkout: { workoutId: "occupied" } } as typeof strength, "STRENGTH")).toBe(false);
  });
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

  it.each(["bind", "replace", "unlink"])("refreshes activity title surfaces after %s", async (action) => {
    const client = new QueryClient();
    const existing = action !== "bind";
    const keys = [
      ["activities-monthly", "2026-12"],
      ["v2-home-recent-activities"],
      ...(existing ? [["activity", "old"]] : []),
      ...(action === "unlink" ? [] : [["activity", "new"]]),
    ];
    for (const key of keys) client.setQueryData(key, {});
    vi.mocked(getV2ActivitiesFeed).mockResolvedValue({
      items: [{ hashId: "new", title: "New run", sportType: "RUN" }],
    } as Awaited<ReturnType<typeof getV2ActivitiesFeed>>);
    render(
      <QueryClientProvider client={client}>
        <PlanWorkoutActivityLinkControl
          presentation="panel" workoutId="workout-one" sportType="RUN"
          scheduledDateKey="2026-12-05"
          links={existing ? [{
            id: "link", planId: "plan", planWorkoutId: "workout-one", activityId: 12,
            source: "MANUAL", role: "PRIMARY", linkedAt: "2026-12-05",
            unlinkedAt: null, activity: { hashId: "old", title: "Old run" },
          }] : []}
        />
      </QueryClientProvider>,
    );
    const candidate = await screen.findByRole("button", { name: /New run/ });
    fireEvent.click(action === "unlink"
      ? screen.getByRole("button", { name: "dropdown.removeLink" })
      : candidate);
    await waitFor(() => expect(clearActivityFeedCaches).toHaveBeenCalledWith({ titlesChanged: true }));
    if (action === "unlink") expect(removeActivityPlanLink).toHaveBeenCalledWith("old");
    else expect(replaceActivityPlanLink).toHaveBeenCalledWith("new", "workout-one", expect.anything());
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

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

  it("retries a failed load and only offers unlinked activities with identifying details", async () => {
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
          { hashId: "free-run", title: "Canal run", sportType: "RUN", startTime: "2026-12-05T01:15:00Z", duration: 2100, distance: 5500, load: 38 },
          { hashId: "free-ride", title: "Bike ride", sportType: "CYCLING", duration: 2100 },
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
    const candidate = await screen.findByRole("button", { name: /Canal run/ });
    expect(screen.queryByRole("button", { name: /River loop|Bike ride/ })).not.toBeInTheDocument();
    expect(candidate).toHaveTextContent("RUN · 12/5 09:15");
    expect(candidate).toHaveTextContent("5.50 km");
    expect(candidate).toHaveTextContent("loadLabel 38");
    fireEvent.click(candidate);
    await waitFor(() =>
      expect(replaceActivityPlanLink).toHaveBeenCalledWith(
        "free-run",
        "workout-one",
        expect.objectContaining({ expectedScheduledDate: "2026-12-05" }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "linkShort" })).toBeVisible(),
    );
  });
});
