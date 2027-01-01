import React from "react";
import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanWorkout } from "@/api/plans";
import { useCalendarWorkoutActivity } from "./CalendarWorkoutActivity";
import { CalendarWorkoutInspector } from "./CalendarWorkoutInspector";
import { CalendarWorkoutPreviewDetails } from "./CalendarWorkoutPreviewDetails";
import { CalendarActivityInspector } from "./CalendarActivityInspector";
import { CoachDetailHostContext } from "../../ai-coach/coach-preview-panel";

const state = vi.hoisted(() => ({
  workout: undefined as PlanWorkout | undefined,
  activity: undefined as any,
  readiness: vi.fn(),
  deleteActivity: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  planInvalidated: vi.fn(),
  activityInvalidated: vi.fn(),
  deleteWorkout: vi.fn(),
  openWithPrompt: vi.fn(),
  canDelete: true,
  desktop: false,
  externalSyncStatus: undefined as unknown,
}));
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => state.toastSuccess(...args),
    error: (...args: unknown[]) => state.toastError(...args),
  },
}));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: any) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock("@/api/usePlans", () => ({
  usePlanWorkoutDetail: () => ({ data: state.workout }),
}));
vi.mock("@/hooks/useActivities", () => ({
  useGetActivity: (id: string) => ({
    data: id ? state.activity : undefined,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/api/activity", () => ({
  deleteActivity: (...args: unknown[]) => state.deleteActivity(...args),
  fetchActivityReadiness: (...args: unknown[]) => state.readiness(...args),
  fetchActivityStrength: () =>
    Promise.resolve({
      exercises: [],
      detailsAvailability: "UNKNOWN",
      summary: { exerciseCount: 0, completedSetCount: 0 },
    }),
}));
vi.mock("@/api/calendar-markers", () => ({
  useWorkoutComments: () => ({ data: [] }),
  useCreateWorkoutComment: () => ({}),
  useDeleteWorkoutComment: () => ({}),
}));
vi.mock("@/api/plan-workout-external-sync", () => ({
  usePlanWorkoutExternalSyncStatus: () => ({ data: state.externalSyncStatus }),
  useTriggerPlanWorkoutExternalSync: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));
vi.mock("@/components/plan/use-workout-detail-commands", () => ({
  useWorkoutDetailCommands: () => ({
    pending: false,
    capabilities: { delete: state.canDelete },
    onDelete: state.deleteWorkout,
  }),
}));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: state.openWithPrompt }),
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: (...args: any[]) =>
    state.planInvalidated(...args),
  invalidateActivityDerivedCaches: (...args: any[]) =>
    state.activityInvalidated(...args),
}));
vi.mock("@/components/activities/LogStrengthActivityDialog", () => ({
  LogStrengthActivityDialog: ({
    plannedWorkout,
    onOpenChange,
    onLogged,
  }: any) => (
    <div role="dialog" aria-label="strength log">
      <p>{plannedWorkout.workoutId}</p>
      <button
        onClick={() => {
          onOpenChange(false);
          onLogged({
            activityHashId: "new-record",
            workoutId: plannedWorkout.workoutId,
          });
        }}
      >
        Save actual sets
      </button>
    </div>
  ),
}));
vi.mock("@/components/plan/plan-workout-activity-link-control", () => ({
  PlanWorkoutActivityLinkControl: ({ onPageBack }: any) => (
    <button onClick={onPageBack}>Return from link manager</button>
  ),
}));
vi.mock("./CalendarActivityDetailsDialog", () => ({
  CalendarActivityDetailsDialog: ({ trigger }: any) => trigger,
}));
vi.mock("@/hooks/use-mobile", () => ({ usePcViewport: () => state.desktop }));
vi.mock("./MobileActivityDetailSheetContent", () => ({
  MobileActivityDetailSheetContent: ({
    previewActivity,
    showWorkoutAssociation,
  }: any) => (
    <div>
      <p>{previewActivity.activityName}</p>
      <p>Trainingload.ai</p>
      {previewActivity.distance != null ? (
        <p>{(previewActivity.distance / 1000).toFixed(1)} km</p>
      ) : null}
      {showWorkoutAssociation ? <p>Workout association summary</p> : null}
    </div>
  ),
}));
vi.mock("@/components/plan/view-workout-dialog", () => ({
  ViewWorkoutDialog: () => null,
}));
vi.mock("./WorkoutStructureEditorDialog", () => ({
  WorkoutStructureEditorDialog: ({ inline, open, onOpenChange }: any) =>
    open ? (
      <section role={inline ? "region" : "dialog"} aria-label="Workout editor">
        <button onClick={() => onOpenChange(false)}>Close editor</button>
      </section>
    ) : null,
}));
vi.mock("@/components/workout/WorkoutPlanChart", () => ({
  WorkoutPlanChart: () => null,
}));
vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: () => <p>Planned workout</p>,
  formatStrengthPrescription: () => "Planned sets",
}));
const workout = {
  id: "strength-course",
  planId: "plan",
  name: "Leg strength",
  status: "PLANNED",
  sportType: "STRENGTH",
  notes: "Control the movement",
  capabilities: { edit: true, delete: true, postpone: false, skip: false },
  text: "",
  summary: { kind: "STRENGTH", durationSeconds: 2400 },
  structure: { kind: "STRENGTH", version: 1, exercises: [] },
  links: [],
} as unknown as PlanWorkout;
const renderInspector = (
  course = workout,
  callbacks: Partial<
    Omit<React.ComponentProps<typeof CalendarWorkoutInspector>, "workout">
  > = {},
) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <CalendarWorkoutInspector workout={course} {...callbacks} />
    </QueryClientProvider>,
  );
beforeEach(() => {
  state.workout = undefined;
  state.activity = undefined;
  state.externalSyncStatus = undefined;
  vi.clearAllMocks();
  state.canDelete = true;
  state.desktop = false;
  state.deleteWorkout.mockReset().mockResolvedValue(undefined);
  state.deleteActivity.mockReset().mockResolvedValue(true);
  state.readiness.mockReset().mockResolvedValue({ ready: true, failed: false });
});
const select = (name: string) =>
  fireEvent.mouseDown(screen.getByRole("tab", { name }), {
    button: 0,
    ctrlKey: false,
  });

describe("calendar workout and actual activity workspace", () => {
  it("keeps pending versions in the shared four-tab inspector and disables published writes", () => {
    state.workout = {
      ...workout,
      name: "Live course must not replace the preview",
    };
    renderInspector(
      { ...workout, id: "pending-add", name: "Pending recovery" },
      { readOnly: true },
    );
    expect(
      screen.getByRole("heading", { name: "Pending recovery" }),
    ).toBeVisible();
    expect(
      screen.queryByText("Live course must not replace the preview"),
    ).toBeNull();
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "actionDelete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
    select("activity");
    expect(screen.queryByRole("button", { name: "logStrength" })).toBeNull();
    expect(screen.queryByRole("button", { name: "linkExisting" })).toBeNull();
    select("comments");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(state.deleteWorkout).not.toHaveBeenCalled();
  });
  it("keeps all four tabs selectable when an activity has not been recorded", () => {
    renderInspector();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "overview",
      "workout",
      "activity",
      "comments",
    ]);
    expect(screen.getByText("noActivity")).toBeVisible();
    select("activity");
    expect(screen.getByRole("button", { name: "logStrength" })).toBeVisible();
    expect(screen.getByRole("button", { name: "linkExisting" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "activity" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("allows recording actual sets for completed strength courses without inventing actual values", async () => {
    renderInspector({ ...workout, status: "DONE" });
    expect(screen.getByText("doneWithoutRecord")).toBeVisible();
    const actualColumn = within(screen.getByRole("table"))
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[0].textContent);
    expect(actualColumn.every((value) => value === "—")).toBe(true);
    select("activity");
    fireEvent.click(screen.getByRole("button", { name: "logStrength" }));
    expect(
      screen.getByRole("dialog", { name: "strength log" }),
    ).toHaveTextContent(workout.id);
    fireEvent.click(screen.getByRole("button", { name: "Save actual sets" }));
    await waitFor(() => expect(state.planInvalidated).toHaveBeenCalled());
    expect(state.activityInvalidated).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("tab", { name: "activity" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("uses the live primary link and actual metrics while retaining the original plan", async () => {
    state.workout = {
      ...workout,
      status: "DONE",
      links: [
        {
          id: "link",
          role: "PRIMARY",
          activityId: 42,
          unlinkedAt: null,
          actualLoad: 50,
          activity: { hashId: "actual", title: "Recorded strength" },
        } as any,
      ],
    };
    state.activity = {
      id: 42,
      hashId: "actual",
      activityName: "Recorded strength",
      duration: 2100,
      sessionRpe: 7,
    };
    renderInspector();
    expect(await screen.findByText("35m")).toBeVisible();
    expect(screen.getByText("40m")).toBeVisible();
    select("activity");
    expect(screen.getByText("Recorded strength")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Workout association summary")).toBeNull();
    expect(screen.queryByRole("button", { name: "logStrength" })).toBeNull();
    expect(screen.getByRole("button", { name: "manageLink" })).toBeVisible();
  });
});

it.each(["RUN", "CYCLING", "SWIM"])(
  "supports the same linked activity workspace for %s",
  async (sportType) => {
    const course = {
      ...workout,
      sportType,
      text: "warmup 5m\nwork 25m\ncooldown 5m",
      structure: { kind: "ENDURANCE", version: 1, blocks: [] },
    } as PlanWorkout;
    const { rerender } = renderInspector(course);
    select("activity");
    expect(screen.getByRole("button", { name: "linkExisting" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "logStrength" })).toBeNull();
    state.workout = {
      ...course,
      status: "DONE",
      links: [
        {
          role: "PRIMARY",
          activityId: 42,
          activity: { hashId: "actual", title: "Actual endurance" },
          unlinkedAt: null,
        } as any,
      ],
    };
    state.activity = {
      id: 42,
      hashId: "actual",
      activityName: "Actual endurance",
      sportType,
      duration: 2100,
      distance: 5000,
    };
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CalendarWorkoutInspector workout={course} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("5.0 km")).toBeVisible();
    expect(screen.getByText("Actual endurance")).toBeVisible();
    expect(screen.getByText("Trainingload.ai", { exact: false })).toBeVisible();
    select("workout");
    expect(screen.getByText(/warmup 5m/)).toBeVisible();
  },
);

it("requires confirmation before deleting and leaves the course untouched on cancel", async () => {
  renderInspector();
  fireEvent.click(screen.getByRole("button", { name: "actionDelete" }));
  expect(screen.getByRole("alertdialog")).toBeVisible();
  expect(state.deleteWorkout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "confirmDelete.cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(state.deleteWorkout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "actionDelete" }));
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "actionDelete",
    }),
  );
  await waitFor(() => expect(state.deleteWorkout).toHaveBeenCalledTimes(1));
});
it("keeps failed deletion open for retry and disables deletion for protected courses", async () => {
  state.deleteWorkout.mockResolvedValue(false);
  const view = renderInspector();
  fireEvent.click(screen.getByRole("button", { name: "actionDelete" }));
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "actionDelete",
    }),
  );
  await waitFor(() => expect(state.deleteWorkout).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("alertdialog")).toBeVisible();
  view.unmount();
  state.canDelete = false;
  renderInspector();
  expect(screen.getByRole("button", { name: "actionDelete" })).toBeDisabled();
});

const linkedWorkout = {
  ...workout,
  links: [
    {
      role: "PRIMARY",
      activityId: 42,
      activity: { hashId: "actual" },
      unlinkedAt: null,
    } as any,
  ],
};
const hookWrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {children}
  </QueryClientProvider>
);
it("waits for background processing before reading actual detail and refreshes the calendar when ready", async () => {
  state.readiness
    .mockResolvedValueOnce({ ready: false, failed: false })
    .mockResolvedValue({ ready: true, failed: false });
  state.activity = { hashId: "actual", duration: 2100 };
  const { result } = renderHook(
    () => useCalendarWorkoutActivity(linkedWorkout),
    { wrapper: hookWrapper },
  );
  await waitFor(() => expect(state.readiness).toHaveBeenCalledTimes(1));
  expect(result.current.activity).toBeUndefined();
  expect(result.current.processing).toBe(true);
  await waitFor(() => expect(result.current.activity?.duration).toBe(2100), {
    timeout: 3000,
  });
  expect(result.current.processing).toBe(false);
  expect(state.activityInvalidated).toHaveBeenCalledTimes(1);
});
it("stops readiness polling after a request error and exposes an explicit retry", async () => {
  state.readiness.mockRejectedValue(new Error("Not permitted"));
  const { result } = renderHook(
    () => useCalendarWorkoutActivity(linkedWorkout),
    { wrapper: hookWrapper },
  );
  await waitFor(() => expect(result.current.isError).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(state.readiness).toHaveBeenCalledTimes(1);
});

it("keeps historical delete and edit actions visible but disabled", () => {
  renderInspector({
    ...workout,
    scheduledDate: "2026-12-07",
    calendarTodayYmd: "2026-12-08",
  });
  expect(screen.getByRole("button", { name: "actionDelete" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
});
it("expands the desktop editor inside the inspector instead of opening a dialog", async () => {
  state.desktop = true;
  const onInlineEditorOpenChange = vi.fn();
  renderInspector(
    { ...workout, scheduledDate: "2026-12-08", calendarTodayYmd: "2026-12-08" },
    { onInlineEditorOpenChange },
  );
  expect(screen.queryByRole("button", { name: "workoutDetails" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(onInlineEditorOpenChange).toHaveBeenLastCalledWith(true);
  expect(
    await screen.findByRole("region", { name: "Workout editor" }),
  ).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
  expect(onInlineEditorOpenChange).toHaveBeenLastCalledWith(false);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Edit" })).toHaveFocus(),
  );
});

it("delegates edit, delete, and undo actions to embedded draft callbacks without direct published writes", async () => {
  const onEditWorkout = vi.fn();
  const onDeleteWorkout = vi.fn();
  const onUndoWorkout = vi.fn();
  renderInspector(workout, {
    canEditOverride: true,
    canDeleteOverride: true,
    onEditWorkout,
    onDeleteWorkout,
    onUndoWorkout,
    undoLabel: "Undo change",
  });

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(onEditWorkout).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("region", { name: "Workout editor" })).toBeNull();

  expect(screen.getByRole("button", { name: "Undo change" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Undo change" }));
  expect(onUndoWorkout).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "actionDelete" }));
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "actionDelete",
    }),
  );
  await waitFor(() => expect(onDeleteWorkout).toHaveBeenCalledTimes(1));
  expect(state.deleteWorkout).not.toHaveBeenCalled();
});

it("uses brand green Ask AI button, short undo label with full aria-label/title, and hides delete when hideDelete is true (Item 268)", () => {
  const onUndoWorkout = vi.fn();
  const view = renderInspector(workout, {
    canEditOverride: true,
    canDeleteOverride: true,
    onEditWorkout: vi.fn(),
    onDeleteWorkout: vi.fn(),
    confirmDelete: false,
    onUndoWorkout,
    undoLabel: "Undo",
    undoAriaLabel: "Undo this change",
  });

  const undoBtn = screen.getByRole("button", { name: "Undo this change" });
  expect(undoBtn).toHaveTextContent("Undo");
  expect(undoBtn).toHaveAttribute("title", "Undo this change");

  const askBtn = screen.getByRole("button", { name: /Ask AI/i });
  expect(askBtn.className).toContain("bg-brand");
  expect(askBtn.className).toContain("text-brand-foreground");

  const footer = document.querySelector("[data-inspector-footer]")!;
  expect(footer.className).toContain("min-w-0");
  expect(undoBtn.className).toContain("shrink-0");
  expect(askBtn.className).toContain("shrink-0");

  view.unmount();

  renderInspector(workout, {
    canEditOverride: true,
    canDeleteOverride: false,
    hideDelete: true,
    onUndoWorkout,
    undoLabel: "Undo",
    undoAriaLabel: "Undo this change",
  });
  expect(screen.queryByRole("button", { name: "actionDelete" })).toBeNull();
  expect(screen.getByRole("button", { name: "Undo this change" })).toBeVisible();
});

it("hides Ask AI inside AI Coach hosts, routes linked activity tab to host openActivity, and keeps Ask AI on standalone /calendar", () => {
  const onClose = vi.fn();
  const openActivity = vi.fn();
  const linkedWorkout = {
    ...workout,
    id: "wk-linked",
    links: [
      {
        id: "link-1",
        planId: "plan",
        planWorkoutId: "wk-linked",
        activityId: 42,
        source: "MANUAL",
        role: "PRIMARY",
        linkedAt: "2026-12-08T08:00:00Z",
        unlinkedAt: null,
        activity: { hashId: "act-42", title: "Morning Tempo Run" },
      },
    ],
  } as unknown as PlanWorkout;
  state.activity = {
    id: 42,
    hashId: "act-42",
    activityName: "Morning Tempo Run",
    startTime: "2026-12-08T07:00:00Z",
    distance: 8800,
  };

  // Case 1: inside /ai-coach host (showAskCoach: false)
  const { unmount } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CoachDetailHostContext.Provider
        value={{
          host: "coach-page",
          showAskCoach: false,
          openActivity,
        }}
      >
        <CalendarWorkoutInspector workout={linkedWorkout} onClose={onClose} />
      </CoachDetailHostContext.Provider>
    </QueryClientProvider>,
  );
  expect(screen.queryByRole("button", { name: /Ask AI/i })).toBeNull();
  select("activity");
  const fullActivityBtn = screen.getByRole("button", {
    name: "viewFullActivity",
  });
  fireEvent.click(fullActivityBtn);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(openActivity).toHaveBeenCalledWith("act-42", "Morning Tempo Run");
  unmount();

  // Case 2: inside CoachSidePanel host (showAskCoach: false)
  const sidePanelView = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CoachDetailHostContext.Provider
        value={{
          host: "coach-side-panel",
          showAskCoach: false,
          openActivity,
        }}
      >
        <CalendarWorkoutInspector
          workout={linkedWorkout}
          hasExternalFooter
          onClose={onClose}
        />
      </CoachDetailHostContext.Provider>
    </QueryClientProvider>,
  );
  expect(screen.queryByRole("button", { name: /Ask AI/i })).toBeNull();
  select("activity");
  // When hosted in Dialog with external footer, avoid duplicating viewFullActivity inside inspector footer.
  expect(screen.queryByRole("button", { name: "viewFullActivity" })).toBeNull();
  sidePanelView.unmount();

  // Case 3: standalone /calendar (default standalone host keeps Ask AI)
  renderInspector(workout, { onClose });
  fireEvent.click(screen.getByRole("button", { name: /Ask AI/i }));
  expect(state.openWithPrompt).toHaveBeenCalledTimes(1);
  expect(state.openWithPrompt.mock.calls[0][0].prompt).toContain("Leg strength");
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("hides Ask AI in CalendarActivityInspector inside AI Coach hosts and routes to viewFullActivity while keeping Ask AI on standalone /calendar", () => {
  const onClose = vi.fn();
  const openActivity = vi.fn();
  const activity = {
    id: 42,
    hashId: "act-42",
    activityName: "Morning Tempo Run",
    startTime: "2026-12-08T07:00:00Z",
    distance: 8800,
  } as any;

  const { unmount } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CoachDetailHostContext.Provider
        value={{
          host: "coach-page",
          showAskCoach: false,
          openActivity,
        }}
      >
        <CalendarActivityInspector activity={activity} onClose={onClose} />
      </CoachDetailHostContext.Provider>
    </QueryClientProvider>,
  );
  expect(screen.queryByRole("button", { name: /Ask AI/i })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "viewFullActivity" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(openActivity).toHaveBeenCalledWith("act-42", "Morning Tempo Run");
  expect(state.openWithPrompt).not.toHaveBeenCalled();
  unmount();

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CalendarActivityInspector activity={activity} onClose={onClose} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Ask AI/i }));
  expect(state.openWithPrompt).toHaveBeenCalledTimes(1);
  expect(state.openWithPrompt.mock.calls[0][0].prompt).toContain(
    "Morning Tempo Run",
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("closes workout and activity inspectors before handing off to Coach on mobile viewports", () => {
  const originalMatchMedia = window.matchMedia;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

  try {
    const onCloseWorkout = vi.fn();
    const { unmount } = renderInspector(workout, { onClose: onCloseWorkout });
    fireEvent.click(screen.getByRole("button", { name: /Ask AI/i }));
    expect(onCloseWorkout).toHaveBeenCalledTimes(1);
    expect(state.openWithPrompt).toHaveBeenCalledTimes(1);
    unmount();

    const onCloseActivity = vi.fn();
    const activity = {
      id: 42,
      hashId: "act-42",
      activityName: "Morning Tempo Run",
      startTime: "2026-12-08T07:00:00Z",
      distance: 8800,
    } as any;
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CalendarActivityInspector
          activity={activity}
          onClose={onCloseActivity}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Ask AI/i }));
    expect(onCloseActivity).toHaveBeenCalledTimes(1);
    expect(state.openWithPrompt).toHaveBeenCalledTimes(2);
  } finally {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
  }
});

it("reserves right margin on workout preview title and places close button above the sticky header", () => {
  const onClose = vi.fn();
  const workout = {
    id: "candidate:long-run-1",
    name: "Weekend Progressive Long Run With Extra Long Title",
    sportType: "RUN",
    scheduledDate: "2026-12-12",
    status: "PLANNED",
  } as PlanWorkout;

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <CalendarWorkoutPreviewDetails workout={workout} onClose={onClose} />
    </QueryClientProvider>,
  );

  const heading = screen.getByRole("heading", {
    name: "Weekend Progressive Long Run With Extra Long Title",
  });
  expect(heading.closest(".me-10")).not.toBeNull();

  const closeBtn = screen.getByRole("button", { name: "close" });
  expect(closeBtn.className).toContain("z-20");
  fireEvent.click(closeBtn);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("triggers success and error toasts when deleting an activity from CalendarActivityInspector", async () => {
  const onDeleted = vi.fn();
  const activity = {
    id: 77,
    hashId: "act-77",
    activityName: "Evening Tempo",
    startTime: "2026-12-08T18:00:00Z",
    distance: 10000,
  } as any;

  const { unmount } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CalendarActivityInspector activity={activity} onDeleted={onDeleted} />
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "deleteActivity" }));

  await waitFor(() => {
    expect(state.deleteActivity).toHaveBeenCalledWith("act-77");
    expect(state.toastSuccess).toHaveBeenCalledWith("interactions.activityDeleted");
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
  expect(state.toastError).not.toHaveBeenCalled();
  unmount();

  vi.clearAllMocks();
  state.deleteActivity.mockRejectedValue(new Error("Delete failed"));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CalendarActivityInspector activity={activity} onDeleted={onDeleted} />
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const errorDialog = screen.getByRole("alertdialog");
  fireEvent.click(
    within(errorDialog).getByRole("button", { name: "deleteActivity" }),
  );

  await waitFor(() => {
    expect(state.toastError).toHaveBeenCalledWith(
      "interactions.activityDeleteFailed",
    );
  });
  expect(state.toastSuccess).not.toHaveBeenCalled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it("renders EXTERNAL_AI workout as read-only with delete enabled and edit/move/ask-AI hidden", () => {
  const externalWorkout = {
    ...workout,
    origin: "EXTERNAL_AI" as const,
    scheduledDate: "2099-12-20",
    capabilities: { edit: false, delete: true, postpone: false, skip: false },
    calendarMoveAllowed: false,
  };
  const { container } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CalendarWorkoutInspector
        workout={externalWorkout as never}
        onMoveWorkout={vi.fn()}
      />
    </QueryClientProvider>,
  );

  expect(
    container.querySelector('[data-workout-origin="EXTERNAL_AI"]'),
  ).toBeTruthy();
  expect(
    container.querySelector('[data-workout-origin-readonly="true"]'),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "actionDelete" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  expect(screen.queryByRole("button", { name: "moveWorkout" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Ask AI" })).toBeNull();
});

it("hides CalendarWorkoutExternalSyncIcons for THIRD_PARTY workouts while preserving it for TRAININGLOADAI", () => {
  state.externalSyncStatus = {
    workoutId: "w-sync-visibility",
    scheduledDate: "2099-12-20",
    timezone: "UTC",
    localToday: "2099-12-18",
    windowEndExclusive: "2099-12-25",
    windowEligibility: "ELIGIBLE",
    providers: [
      {
        provider: "garmin",
        status: "NOT_SYNCED",
        canSync: true,
        deliveryQuality: null,
        lastSyncedAt: null,
        errorCode: null,
        errorMessage: null,
      },
    ],
  };

  const thirdPartyWorkout = {
    ...workout,
    id: "w-third-party",
    origin: "THIRD_PARTY" as const,
    sourceProvider: "intervals_icu" as const,
    scheduledDate: "2099-12-20",
    capabilities: { edit: false, delete: true, postpone: false, skip: false },
  };
  const { unmount } = renderInspector(thirdPartyWorkout as never);
  expect(screen.queryByTestId("workout-external-sync-icons")).toBeNull();
  unmount();

  const nativeWorkout = {
    ...workout,
    id: "w-native",
    origin: "TRAININGLOADAI" as const,
    scheduledDate: "2099-12-20",
  };
  renderInspector(nativeWorkout as never);
  expect(screen.getByTestId("workout-external-sync-icons")).toBeVisible();
});

it("anchors the desktop manage-link popover directly to its trigger button above the button instead of the outer content area", async () => {
  state.desktop = true;
  state.workout = {
    ...workout,
    status: "DONE",
    links: [
      {
        id: "link",
        role: "PRIMARY",
        activityId: 42,
        unlinkedAt: null,
        actualLoad: 50,
        activity: { hashId: "actual", title: "Recorded strength" },
      } as any,
    ],
  };
  state.activity = {
    id: 42,
    hashId: "actual",
    activityName: "Recorded strength",
    duration: 2100,
    sessionRpe: 7,
  };

  renderInspector();
  select("activity");

  const trigger = screen.getByRole("button", { name: "manageLink" });
  expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(trigger).toBeEnabled());

  fireEvent.click(trigger);

  const picker = await waitFor(() => {
    const el = document.querySelector("[data-calendar-activity-picker]");
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });

  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(picker).toHaveAttribute("data-side", "top");
  expect(picker).toHaveAttribute("data-align", "start");
  expect(picker).not.toHaveAttribute("data-side", "left");
  expect(within(picker).getByRole("button", { name: "Return from link manager" })).toBeVisible();
});
