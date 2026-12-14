import { useContext } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CoachCourseChangeTarget,
  CoachCourseDetailProvider,
  CoachCourseDialogContext,
  resolveCoachCourseDetail,
} from "./CoachCourseChangeTarget";
import { CoachDetailHostContext } from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";
import {
  fetchIndependentWorkoutDraft,
  getActivePlan,
  getPlanWorkoutDetail,
} from "@/api/plans";
import { fetchPendingCourseChanges } from "@/api/ai-coach";
import { getCalendarWorkingDraft } from "@/api/calendar-working-draft";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, onClick, ...props }: any) => (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/use-mobile", () => ({ usePcViewport: () => true }));
vi.mock("./CoachPanelProvider", () => ({
  useCoachPanel: () => ({ setOpen: vi.fn() }),
}));
vi.mock("@/api/plans", () => ({
  getActivePlan: vi.fn(),
  getPlanWorkoutDetail: vi.fn(),
  fetchIndependentWorkoutDraft: vi.fn(),
}));
vi.mock("@/api/calendar-working-draft", () => ({
  getCalendarWorkingDraft: vi.fn(),
}));
vi.mock("@/api/ai-coach", () => ({ fetchPendingCourseChanges: vi.fn() }));
const inspectorRenderSpy = vi.fn();

vi.mock(
  "@/app/[locale]/(main)/calendar/components/CalendarWorkoutInspector",
  () => ({
    CalendarWorkoutInspector: ({
      workout,
      readOnly,
      onTabChange,
    }: any) => {
      inspectorRenderSpy(workout?.id ?? workout?.name);
      return (
        <section aria-label="Shared course inspector">
          <h2>{workout.name}</h2>
          <p>{readOnly ? "Pending snapshot" : "Published course"}</p>
          <button type="button" onClick={() => onTabChange?.("activity")}>
            Switch to activity tab
          </button>
          <button type="button" onClick={() => onTabChange?.("general")}>
            Switch to general tab
          </button>
        </section>
      );
    },
  }),
);

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchPendingCourseChanges).mockResolvedValue([]);
  vi.mocked(getActivePlan).mockResolvedValue({
    plan: { id: "primary" },
  } as any);
});
function mount(mode: "page" | "embedded") {
  render(
    <QueryClientProvider client={client()}>
      <CoachCourseDetailProvider mode={mode}>
        <CoachCourseChangeTarget
          workoutId="independent-draft:draft"
          date="2026-12-09"
        >
          Recovery course
        </CoachCourseChangeTarget>
      </CoachCourseDetailProvider>
    </QueryClientProvider>,
  );
}
describe("course changes open according to the conversation placement", () => {
  it("uses calendar navigation and exact course focus in the sidebar", () => {
    const focus = vi.spyOn(coachWorkspaceBridge, "setFocusDate");
    mount("embedded");
    const link = screen.getByRole("link", { name: "Recovery course" });
    expect(link).toHaveAttribute("href", "/calendar?date=2026-12-09");
    fireEvent.click(link);
    expect(focus).toHaveBeenCalledWith("2026-12-09", {
      id: "independent-draft:draft",
      side: "after",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchIndependentWorkoutDraft).not.toHaveBeenCalled();
    focus.mockRestore();
  });
  it("opens the same course inspector without navigating from the full coach page", async () => {
    vi.mocked(fetchIndependentWorkoutDraft).mockResolvedValue({
      calendarWorkout: {
        id: "independent-draft:draft",
        name: "Recovery snapshot",
      },
    } as any);
    mount("page");
    expect(screen.queryByRole("link")).toBeNull();
    expect(inspectorRenderSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Recovery course" }));
    await screen.findByRole("region", { name: "Shared course inspector" });
    expect(inspectorRenderSpy).toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("Pending snapshot");
    expect(screen.getByRole("dialog")).toHaveClass(
      "rounded-t-popover",
      "pc:rounded-overlay",
    );
    const calendarLink = screen.getByRole("link", { name: "openCalendar" });
    expect(calendarLink).toHaveAttribute("href", "/calendar?date=2026-12-09");
    expect(screen.queryByText(/scopeIndependent|计划外/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetchIndependentWorkoutDraft).toHaveBeenCalledWith("draft");
  });
  it("resolves both sides of an update and a deletion from the current shared draft", async () => {
    vi.mocked(getCalendarWorkingDraft).mockResolvedValue({
      workouts: {
        course: { id: "course", name: "Original", text: "work 45m" },
      },
      afterWorkouts: {
        course: { id: "course", name: "Recovery", text: "work 15m" },
      },
    } as any);
    const q = client();
    const before = await resolveCoachCourseDetail(q, {
      id: "course",
      side: "before",
      date: "2026-12-09",
    });
    const after = await resolveCoachCourseDetail(q, {
      id: "course",
      side: "after",
      date: "2026-12-10",
    });
    expect(before.workout.text).toBe("work 45m");
    expect(after.workout.text).toBe("work 15m");
    expect(after.readOnly).toBe(true);
    vi.mocked(getCalendarWorkingDraft).mockResolvedValue({
      workouts: { course: before.workout },
    } as any);
    const removed = await resolveCoachCourseDetail(q, {
      id: "course",
      side: "before",
      date: "2026-12-09",
    });
    expect(removed.workout.name).toBe("Original");
    expect(getPlanWorkoutDetail).not.toHaveBeenCalled();
  });
  it("opens historical pending after-prescriptions and candidate snapshots without querying fake published ids", async () => {
    vi.mocked(getCalendarWorkingDraft).mockResolvedValue(null);
    vi.mocked(fetchPendingCourseChanges).mockResolvedValue([
      {
        id: "old",
        payload: { presentation: { rows: [{ candidateKey: "candidate" }] } },
        calendarCourseVersions: {
          course: {
            before: { name: "Original", text: "work 30m" },
            after: { name: "Recovery", text: "work 15m" },
          },
          candidate: { after: { name: "New recovery", text: "work 10m" } },
        },
      },
    ] as any);
    const q = client();
    expect(
      (
        await resolveCoachCourseDetail(q, {
          id: "course",
          side: "after",
          date: "2026-12-10",
        })
      ).workout.text,
    ).toBe("work 15m");
    expect(
      (
        await resolveCoachCourseDetail(q, {
          id: "candidate",
          side: "after",
          date: "2026-12-11",
        })
      ).workout.name,
    ).toBe("New recovery");
    expect(getPlanWorkoutDetail).not.toHaveBeenCalled();
  });

  it("in /ai-coach host, View calendar opens split calendar tab and activity tab opens split activity tab without leaving page", async () => {
    const openCalendar = vi.fn();
    const openActivity = vi.fn();
    vi.mocked(getCalendarWorkingDraft).mockResolvedValue(null);
    vi.mocked(getPlanWorkoutDetail).mockResolvedValue({
      id: "wk-1",
      planId: "primary",
      name: "Threshold Intervals",
      scheduledDate: "2026-12-08",
      links: [
        {
          id: "l1",
          role: "PRIMARY",
          unlinkedAt: null,
          activityId: 101,
          activity: { hashId: "act-tempo-1", title: "Tempo Activity" },
        },
      ],
    } as any);

    render(
      <QueryClientProvider client={client()}>
        <CoachDetailHostContext.Provider
          value={{
            host: "coach-page",
            showAskCoach: false,
            openCalendar,
            openActivity,
          }}
        >
          <CoachCourseDetailProvider mode="page">
            <CoachCourseChangeTarget workoutId="wk-1" date="2026-12-08">
              Threshold Intervals
            </CoachCourseChangeTarget>
          </CoachCourseDetailProvider>
        </CoachDetailHostContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Threshold Intervals" }));
    await screen.findByRole("region", { name: "Shared course inspector" });

    // On general tab, footer button opens split calendar (not an <a> link)
    expect(screen.queryByRole("link", { name: "openCalendar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "openCalendar" }));
    expect(openCalendar).toHaveBeenCalledWith("2026-12-08", {
      id: "wk-1",
      side: "after",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Reopen and switch to activity tab -> footer switches to viewFullActivity opening split activity tab
    fireEvent.click(screen.getByRole("button", { name: "Threshold Intervals" }));
    await screen.findByRole("region", { name: "Shared course inspector" });
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to activity tab" }),
    );
    expect(screen.queryByRole("link", { name: "viewFullActivity" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "viewFullActivity" }));
    expect(openActivity).toHaveBeenCalledWith("act-tempo-1", "Tempo Activity");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("in CoachSidePanel host, dialog opened via CoachCourseDialogContext routes calendar & activity footer actions to full pages", async () => {
    const openCalendar = vi.fn();
    const openActivity = vi.fn();
    vi.mocked(getCalendarWorkingDraft).mockResolvedValue(null);
    vi.mocked(getPlanWorkoutDetail).mockResolvedValue({
      id: "wk-2",
      planId: "primary",
      name: "Easy Run",
      scheduledDate: "2026-12-09",
      links: [
        {
          id: "l2",
          role: "PRIMARY",
          unlinkedAt: null,
          activityId: 102,
          activity: { hashId: "act-easy-2", title: "River Easy Run" },
        },
      ],
    } as any);

    function RowTrigger() {
      const openDialog = useContext(CoachCourseDialogContext);
      return (
        <button
          type="button"
          onClick={() =>
            openDialog?.({ id: "wk-2", date: "2026-12-09", side: "after" })
          }
        >
          Open table row workout
        </button>
      );
    }

    render(
      <QueryClientProvider client={client()}>
        <CoachDetailHostContext.Provider
          value={{
            host: "coach-side-panel",
            showAskCoach: false,
            openCalendar,
            openActivity,
          }}
        >
          <CoachCourseDetailProvider mode="embedded">
            <RowTrigger />
          </CoachCourseDetailProvider>
        </CoachDetailHostContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Open table row workout" }),
    );
    await screen.findByRole("region", { name: "Shared course inspector" });

    const calLink = screen.getByRole("link", { name: "openCalendar" });
    expect(calLink).toHaveAttribute("href", "/calendar?date=2026-12-09");
    fireEvent.click(calLink);
    expect(openCalendar).toHaveBeenCalledWith("2026-12-09", {
      id: "wk-2",
      side: "after",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(
      screen.getByRole("button", { name: "Open table row workout" }),
    );
    await screen.findByRole("region", { name: "Shared course inspector" });
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to activity tab" }),
    );
    const actLink = screen.getByRole("link", { name: "viewFullActivity" });
    expect(actLink).toHaveAttribute("href", "/activities/act-easy-2");
    fireEvent.click(actLink);
    expect(openActivity).toHaveBeenCalledWith("act-easy-2", "River Easy Run");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
