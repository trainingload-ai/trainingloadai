import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { PlanWorkout, TrainingPlanDetail } from "@/api/plans";
import PlanPage from "@/app/[locale]/(main)/plan/page";

vi.mock("@/app/[locale]/(main)/plan/plan-toolbar-and-review", () => ({ PlanToolbarPortal: () => null, PlanReviewsPanel: () => null }));

const fixture = vi.hoisted(() => ({ plan: null as TrainingPlanDetail | null }));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/dynamic", () => ({
  default:
    () =>
    (props: { workoutId?: string; onPointSelect?: (key: string) => void }) =>
      props.workoutId ? (
        <div role="dialog">{props.workoutId}</div>
      ) : props.onPointSelect ? (
        <button onClick={() => props.onPointSelect?.("2")}>
          Select week 2
        </button>
      ) : null,
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/plan",
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/api/usePlans", () => ({
  useActivePlan: () => ({
    isLoading: false,
    active: { plan: fixture.plan, currentWeekIndex: 1, currentDayIndex: 5 },
  }),
}));
vi.mock("@/api/use-plan-history", () => ({
  usePlanHistory: (plan: TrainingPlanDetail | null) => ({ plan }),
}));
vi.mock("@/api/usePlanMutations", () => ({
  useCompletePlan: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/api/sports", () => ({
  useSportCatalog: () => ({ data: [] }),
  getSportDisplayName: () => "Sport",
}));
vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => undefined,
}));
vi.mock("@/hooks/usePlanWorkoutActions", () => ({
  usePlanWorkoutActions: () => ({
    pendingWorkoutId: null,
    postponeWorkout: vi.fn(),
    skipWorkout: vi.fn(),
  }),
}));
vi.mock("@deployment/managed-ui", () => ({ AccessGuardedLink: () => null }));
vi.mock("@/components/plan/PlanExecutionAdviceCard", () => ({
  PlanExecutionAdviceCard: () => null,
}));
vi.mock("@/components/competition/competition-plan-impact-card", () => ({
  CompetitionPlanImpactCard: () => null,
}));
vi.mock("@/components/mobile-app/components/MobilePlanNavigation", () => ({
  MobilePlanNavigation: () => null,
}));
vi.mock("@/components/plan/mobile-plan-detail", () => ({
  MobilePlanDetailSheet: () => null,
}));
vi.mock("@/components/plan/workout-action-confirm", () => ({
  WorkoutActionConfirm: () => null,
}));
vi.mock("@/components/plan/plan-workout-activity-link-control", () => ({
  PlanWorkoutActivityLinkControl: () => null,
}));
vi.mock("@/components/plan/mobile-plan-workout-row", () => ({
  WorkoutMiniChart: () => null,
  MobilePlanWorkoutRow: ({
    workout,
    onClick,
    emptyTitle,
  }: {
    workout: PlanWorkout | null;
    onClick?: (workout: PlanWorkout) => void;
    emptyTitle: string;
  }) =>
    workout ? (
      <button onClick={() => onClick?.(workout)}>{workout.name}</button>
    ) : (
      <p>{emptyTitle}</p>
    ),
}));

function workout(
  id: string,
  sessionIndex: number,
  patch: Partial<PlanWorkout> = {},
): PlanWorkout {
  return {
    id,
    name: id,
    planId: "plan-1",
    weekIndex: 1,
    dayIndex: 5,
    dayOffset: 4,
    sessionIndex,
    scheduledDate: "2026-12-04",
    sportType: "RUN",
    status: "PLANNED",
    text: "Easy session",
    structureKind: "FREEFORM",
    dslVersion: 1,
    structure: { kind: "FREEFORM", version: 1, text: "Easy session" },
    summary: { kind: "FREEFORM", durationSeconds: 900, hardSession: null },
    ...patch,
  };
}

function plan(workouts: PlanWorkout[]): TrainingPlanDetail {
  return {
    id: "plan-1",
    userId: "test-user",
    title: "Mixed training",
    status: "ACTIVE",
    sourceType: "MANUAL",
    periodWeeks: 2,
    startDate: "2026-11-30",
    endDate: "2026-12-13",
    currentWeekIndex: 1,
    currentDayIndex: 5,
    createdAt: "2026-11-30T00:00:00Z",
    updatedAt: "2026-12-04T00:00:00Z",
    workouts,
  };
}

function todaySections() {
  return screen
    .getAllByRole("heading", { name: "today.title" })
    .map((heading) => within(heading.closest("section")!));
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 4, 12));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("plan page today's workouts", () => {
  it("selects a calendar day and shows all its sessions without changing the desktop weekly list", () => {
    fixture.plan = plan([
      workout("Friday run", 1),
      workout("Saturday run", 1, { scheduledDate: "2026-12-05", dayOffset: 5, dayIndex: 6 }),
      workout("Saturday strength", 2, { scheduledDate: "2026-12-05", dayOffset: 5, dayIndex: 6, sportType: "STRENGTH" }),
    ]);
    render(<PlanPage />);
    const desktop = screen.getByRole("main");
    const desktopBefore = desktop.textContent;
    const week = within(screen.getByRole("region", { name: "weekSchedule.title" }));
    expect(week.getAllByRole("button")).toHaveLength(7);
    expect(week.getByRole("button", { name: /December 4/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(week.getByRole("button", { name: /December 5/ }));
    expect(week.getByRole("button", { name: /December 5/ })).toHaveAttribute("aria-pressed", "true");
    const selected = within(screen.getByRole("heading", { name: "today.selectedDay" }).closest("section")!);
    expect(selected.getAllByRole("listitem")).toHaveLength(2);
    expect(selected.getByRole("button", { name: "Saturday run" })).toBeInTheDocument();
    expect(selected.getByRole("button", { name: "Saturday strength" })).toBeInTheDocument();
    expect(desktop.textContent).toBe(desktopBefore);
    fireEvent.click(week.getByRole("button", { name: /November 30/ }));
    expect(selected.queryByRole("list")).toBeNull();
    expect(selected.getByText("restDay")).toBeInTheDocument();
  });

  it("keeps ungenerated rolling-plan days distinct from rest days", () => {
    fixture.plan = { ...plan([workout("Friday run", 1)]), planningMode: "ROLLING", generationCoverage: { from: "2026-11-30", through: "2026-12-04", status: "PARTIAL", intervals: [{ from: "2026-11-30", through: "2026-12-04", weekStart: "2026-11-30" }] } };
    render(<PlanPage />);
    const week = within(screen.getByRole("region", { name: "weekSchedule.title" }));
    fireEvent.click(week.getByRole("button", { name: /December 5/ }));
    const selected = within(screen.getByRole("heading", { name: "today.selectedDay" }).closest("section")!);
    expect(selected.getByText("notGenerated")).toBeInTheDocument();
    expect(selected.queryByText("restDay")).toBeNull();
  });

  it("shows every mobile session in order when one is in progress", () => {
    fixture.plan = plan([
      workout("Core in progress", 4, {
        sportType: "STRENGTH",
        status: "IN_PROGRESS",
      }),
      workout("Stretching", 3, { sportType: "STRETCHING" }),
      workout("Strength", 2, { sportType: "STRENGTH" }),
      workout("Easy run", 1),
      workout("Tomorrow", 1, {
        scheduledDate: "2026-12-05",
        dayOffset: 5,
        dayIndex: 6,
      }),
    ]);
    render(<PlanPage />);

    const sections = todaySections();
    expect(sections).toHaveLength(1);
    for (const section of sections) {
      expect(section.getAllByRole("listitem")).toHaveLength(4);
      const names = section
        .getAllByRole("button")
        .map((button) => button.textContent)
        .filter((name) => name !== "today.viewTodayPlan");
      expect(names).toEqual([
        "Easy run",
        "Strength",
        "Stretching",
        "Core in progress",
      ]);
      expect(section.queryByRole("button", { name: "Tomorrow" })).toBeNull();
    }
    const weeks = screen.getByRole("navigation", { name: "weekNavigation" });
    fireEvent.click(within(weeks).getAllByRole("button")[1]);
    for (const section of todaySections()) {
      expect(
        section.getByRole("button", { name: "Strength" }),
      ).toBeInTheDocument();
    }
  });

  it("opens the workout selected from the mobile today list", () => {
    fixture.plan = plan([
      workout("Run", 1),
      workout("Strength", 2, { sportType: "STRENGTH" }),
    ]);
    for (let index = 0; index < 1; index++) {
      const view = render(<PlanPage />);
      fireEvent.click(
        todaySections()[index].getByRole("button", { name: "Strength" }),
      );
      expect(screen.getByRole("dialog")).toHaveTextContent("Strength");
      view.unmount();
    }
  });

  it("keeps finished and skipped sessions visible without introducing tomorrow's session", () => {
    fixture.plan = plan([
      workout("Done", 1, { status: "DONE" }),
      workout("Skipped", 2, { status: "SKIPPED" }),
      workout("Tomorrow", 1, {
        scheduledDate: "2026-12-05",
        dayOffset: 5,
        dayIndex: 6,
      }),
    ]);
    render(<PlanPage />);
    for (const section of todaySections()) {
      expect(section.getByRole("button", { name: "Done" })).toBeInTheDocument();
      expect(
        section.getByRole("button", { name: "Skipped" }),
      ).toBeInTheDocument();
      expect(section.queryByRole("button", { name: "Tomorrow" })).toBeNull();
    }
  });

  it("shows the rest-day empty state when the plan has no sessions today", () => {
    fixture.plan = plan([
      workout("Tomorrow", 1, {
        scheduledDate: "2026-12-05",
        dayOffset: 5,
        dayIndex: 6,
      }),
    ]);
    render(<PlanPage />);
    for (const section of todaySections()) {
      expect(section.queryByRole("button", { name: "Tomorrow" })).toBeNull();
      expect(section.queryByRole("list")).toBeNull();
    }
  });
});
