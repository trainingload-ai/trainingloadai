import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MobileNavigationProvider,
  useRegisteredMobileNavigation,
} from "@/components/mobile-app/components/MobileNavigationProvider";

const {
  mockSearchParams,
  mockSetSelectedDate,
  mockUsePcViewport,
  mockViewModelState,
  mockWorkingDraftState,
  mockCalendarMonthViewProps,
  mockCoachOpenWithPrompt,
  mockCoachPanelState,
  mockPublicDemoState,
} = vi.hoisted(() => ({
  mockSearchParams: { value: new URLSearchParams() },
  mockSetSelectedDate: vi.fn(),
  mockUsePcViewport: { value: false as boolean | undefined },
  mockViewModelState: {
    activePlanId: null as string | null,
    workoutsByDate: {} as Record<string, any[]>,
  },
  mockWorkingDraftState: {
    draft: undefined as
      | import("@shared/plan-calendar-draft").CalendarWorkingDraft
      | null
      | undefined,
    busy: false,
    pending: false,
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
  },
  mockCalendarMonthViewProps: { current: null as any },
  mockCoachOpenWithPrompt: vi.fn(),
  mockCoachPanelState: {
    open: false,
    visible: false,
    isSending: false,
    sid: "side-session-existing",
  },
  mockPublicDemoState: {
    active: false,
    loading: false,
  },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams.value,
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/calendar",
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/hooks/use-mobile", () => ({
  usePcViewport: () => mockUsePcViewport.value,
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => {},
}));

vi.mock("@/components/mobile-app/hooks/use-mobile-edge-swipe", () => ({
  useMobileEdgeSwipe: () => {},
}));

vi.mock("@/components/mobile-app/components/MobileSidePage", () => ({
  MobileSidePage: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/mobile-app/components/MobileSidePageTrigger", () => ({
  MobileSidePageTrigger: ({
    children,
    onToggle,
    openLabel,
  }: {
    children?: React.ReactNode;
    onToggle?: () => void;
    openLabel?: string;
  }) => (
    <button type="button" aria-label={openLabel} onClick={onToggle}>
      {children}
    </button>
  ),
}));

vi.mock("@/api/calendar-markers", () => ({
  useCalendarDayMarkers: () => ({ data: [] }),
}));

vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));

vi.mock("./components/useCalendarViewModel", () => ({
  useCalendarViewModel: (
    _currentMonth: dayjs.Dayjs,
    _range: unknown,
    _displayedMonth: dayjs.Dayjs,
    _isPc: boolean,
    initialDate: dayjs.Dayjs,
  ) => ({
    weeks: [],
    selectedDate: initialDate,
    setSelectedDate: mockSetSelectedDate,
    selectedWeek: [],
    selectedActivities: [],
    selectedCompetitionEvents: [],
    activePlanId: mockViewModelState.activePlanId,
    activePlan: null,
    activitiesByDate: {},
    workoutsByDate: mockViewModelState.workoutsByDate,
    competitionEventsByDate: {},
    tssByDate: {},
    range: null,
  }),
}));

vi.mock("./components/use-calendar-working-draft", () => ({
  useCalendarWorkingDraftQuery: () => ({ data: mockWorkingDraftState.draft }),
  useCalendarWorkingDraft: () => ({
    query: { data: mockWorkingDraftState.draft, isPending: false },
    draft: mockWorkingDraftState.draft,
    mutation: {
      mutate: mockWorkingDraftState.mutate,
      mutateAsync: mockWorkingDraftState.mutateAsync,
    },
    pending: mockWorkingDraftState.pending,
    busy: mockWorkingDraftState.busy,
  }),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    open: mockCoachPanelState.open,
    visible: mockCoachPanelState.visible,
    isSending: mockCoachPanelState.isSending,
    sid: mockCoachPanelState.sid,
    openWithPrompt: mockCoachOpenWithPrompt,
  }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => mockPublicDemoState,
}));

vi.mock("./components/calendar-editing", () => ({
  CalendarEditingDialogs: () => null,
  useCalendarEditing: () => ({
    moveWorkout: vi.fn(),
    createOnDate: vi.fn(),
    requestMove: vi.fn(),
  }),
}));

vi.mock("./components/CalendarMonthView", () => ({
  CalendarMonthView: (props: unknown) => {
    mockCalendarMonthViewProps.current = props;
    return <div data-testid="mock-calendar-month-view" />;
  },
}));
vi.mock("./components/MobileCalendarTimeline", () => ({
  MobileCalendarTimeline: () => null,
}));

vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    const src = loader.toString();
    if (src.includes("WorkoutEditorSheet")) {
      return function MockWorkoutEditorSheet(props: any) {
        return props.open ? (
          <div data-testid="mock-draft-create-sheet">
            <button
              type="button"
              onClick={() =>
                void props.onSave?.({
                  name: "Added Shakeout",
                  notes: "",
                  sportType: "RUN",
                  sportDefinitionCode: "ROAD_RUNNING",
                  definition: {
                    kind: "ENDURANCE",
                    source: "TEXT",
                    version: 1,
                    text: "work 25m",
                  },
                })
              }
            >
              Submit draft create
            </button>
          </div>
        ) : null;
      };
    }
    return () => null;
  },
}));

import { CalendarPageClient } from "./CalendarPageClient";

function MobileHeaderHarness() {
  const nav = useRegisteredMobileNavigation();
  return <header data-testid="mobile-nav-trailing">{nav?.trailing}</header>;
}

describe("CalendarPageClient narrow-screen Today button badge (ST-5)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00"));
    mockUsePcViewport.value = false;
    mockSearchParams.value = new URLSearchParams("date=2026-12-25");
    mockSetSelectedDate.mockClear();
    mockViewModelState.activePlanId = null;
    mockViewModelState.workoutsByDate = {};
    mockWorkingDraftState.draft = undefined;
    mockWorkingDraftState.busy = false;
    mockWorkingDraftState.pending = false;
    mockWorkingDraftState.mutate.mockReset();
    mockWorkingDraftState.mutateAsync.mockReset().mockResolvedValue(undefined);
    mockCalendarMonthViewProps.current = null;
    mockCoachOpenWithPrompt.mockClear();
    mockCoachPanelState.open = false;
    mockCoachPanelState.visible = false;
    mockCoachPanelState.isSending = false;
    mockCoachPanelState.sid = "side-session-existing";
    mockPublicDemoState.active = false;
    mockPublicDemoState.loading = false;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("displays today's local day-of-month instead of the ?date= deep-link day and jumps to today on click", async () => {
    render(
      <MobileNavigationProvider>
        <MobileHeaderHarness />
        <CalendarPageClient initialAnchorDate="2026-12-25" />
      </MobileNavigationProvider>,
    );

    await act(async () => {
      await import("./components/MobileCalendarTimeline");
    });
    const todayButton = screen.getByRole("button", { name: "today" });
    expect(todayButton).toHaveTextContent("14");
    expect(todayButton).not.toHaveTextContent("25");

    mockSetSelectedDate.mockClear();
    fireEvent.click(todayButton);
    expect(mockSetSelectedDate).toHaveBeenCalledTimes(1);
    const jumpedTo = mockSetSelectedDate.mock.calls[0]?.[0] as dayjs.Dayjs;
    expect(jumpedTo.format("YYYY-MM-DD")).toBe("2026-12-14");
  });

  it("hydrates cleanly without SSR/CSR text mismatch when opened via ?date= deep link", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const tree = (
      <MobileNavigationProvider>
        <MobileHeaderHarness />
        <CalendarPageClient initialAnchorDate="2026-12-25" />
      </MobileNavigationProvider>
    );

    const html = renderToString(tree);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);

    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(container, tree);
      });
      const todayButton = screen.getByRole("button", { name: "today" });
      expect(todayButton).toHaveTextContent("14");
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      if (root) {
        act(() => {
          root?.unmount();
        });
      }
      container.remove();
      consoleErrorSpy.mockRestore();
    }
  });
});

describe("CalendarPageClient multi-edit accumulation with active working draft (Item 267)", () => {
  const wk14 = {
    id: "wk-14",
    planId: "plan-1",
    revision: 1,
    name: "Easy Run 40m",
    scheduledDate: "2099-12-14",
    sportType: "RUN",
    status: "PLANNED",
    links: [],
  };
  const wk16 = {
    id: "wk-16",
    planId: "plan-1",
    revision: 2,
    name: "Tempo Run",
    scheduledDate: "2099-12-16",
    sportType: "RUN",
    status: "PLANNED",
    links: [],
  };
  const wk17 = {
    id: "wk-17",
    planId: "plan-1",
    revision: 3,
    name: "Recovery Run",
    scheduledDate: "2099-12-17",
    sportType: "RUN",
    status: "PLANNED",
    links: [],
  };

  beforeEach(() => {
    mockUsePcViewport.value = true;
    mockSearchParams.value = new URLSearchParams();
    mockViewModelState.activePlanId = "plan-1";
    mockViewModelState.workoutsByDate = {
      "2099-12-14": [wk14],
      "2099-12-16": [wk16],
      "2099-12-17": [wk17],
    };
    mockWorkingDraftState.draft = {
      id: "draft-1",
      planId: "plan-1",
      title: "Primary Plan",
      revision: 4,
      stage: "READY",
      review: { adjustmentId: "draft-1", versionId: "ver-4", revision: 4 },
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-14",
          expectedRevision: 1,
          targetDate: "2099-12-14",
          intent: "MOVE",
        },
      ],
      workouts: { "wk-14": wk14 },
      afterWorkouts: {
        "wk-14": { ...wk14, name: "Easy Run 40m (Edited)" },
      },
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-14T09:34:22.479Z",
    };
    mockWorkingDraftState.busy = false;
    mockWorkingDraftState.pending = false;
    mockWorkingDraftState.mutate.mockReset();
    mockWorkingDraftState.mutateAsync.mockReset().mockResolvedValue(undefined);
    mockCalendarMonthViewProps.current = null;
    mockCoachOpenWithPrompt.mockClear();
    mockCoachPanelState.open = false;
    mockCoachPanelState.visible = false;
    mockCoachPanelState.isSending = false;
    mockCoachPanelState.sid = "side-session-existing";
    mockPublicDemoState.active = false;
    mockPublicDemoState.loading = false;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("keeps untouched courses draggable, editable, and allows creating new courses into the same READY draft", async () => {
    render(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2099-12-14" />
      </MobileNavigationProvider>,
    );

    await screen.findByTestId("mock-calendar-month-view");
    const grid = mockCalendarMonthViewProps.current?.grid;
    expect(grid).toBeTruthy();
    expect(typeof grid.onMoveWorkout).toBe("function");
    expect(typeof grid.onCreateOnDate).toBe("function");

    // 1. Dragging untouched Dec 16 Tempo Run to Dec 18 patches into the shared draft.
    act(() => {
      grid.onMoveWorkout(wk16, "2099-12-18");
    });
    expect(mockWorkingDraftState.mutate).toHaveBeenCalledWith({
      action: "patch",
      edits: [
        expect.objectContaining({
          kind: "UPDATE",
          workoutId: "wk-16",
          expectedRevision: 2,
          targetDate: "2099-12-18",
          intent: "MOVE",
        }),
      ],
    });

    // 2. Opening untouched Dec 17 Recovery Run presents draft-staging edit controls instead of locking it.
    const dec17Presentation = grid.presentWorkout(wk17);
    expect(dec17Presentation.readOnly).toBe(false);
    expect(dec17Presentation.inspector?.canEdit).toBe(true);
    expect(dec17Presentation.inspector?.saveLabel).toBe("stageEdit");
    await act(async () => {
      await dec17Presentation.inspector?.onSaveEdit?.(wk17, {
        name: "Recovery Run Adjusted",
        notes: "",
        sportType: "RUN",
        sportDefinitionCode: "ROAD_RUNNING",
        definition: {
          kind: "ENDURANCE",
          source: "TEXT",
          version: 1,
          text: "work 30m",
        },
      });
    });
    expect(mockWorkingDraftState.mutateAsync).toHaveBeenCalledWith({
      action: "patch",
      edits: [
        expect.objectContaining({
          kind: "UPDATE",
          workoutId: "wk-17",
          expectedRevision: 3,
          targetDate: "2099-12-17",
        }),
      ],
    });

    // 3. Adding a new workout on Dec 19 stages an ADD edit into the same draft.
    act(() => {
      grid.onCreateOnDate("workout", dayjs("2099-12-19"));
    });
    const submitBtn = await screen.findByRole("button", {
      name: "Submit draft create",
    });
    await act(async () => {
      fireEvent.click(submitBtn);
    });
    expect(mockWorkingDraftState.mutateAsync).toHaveBeenLastCalledWith({
      action: "patch",
      edits: [
        expect.objectContaining({
          kind: "ADD",
          targetDate: "2099-12-19",
          workout: expect.objectContaining({ name: "Added Shakeout" }),
        }),
      ],
    });
  });

  it("temporarily locks calendar draft edits only while the draft is CHECKING/busy and unlocks once READY", async () => {
    mockWorkingDraftState.busy = true;
    const { rerender } = render(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2099-12-14" />
      </MobileNavigationProvider>,
    );

    await screen.findByTestId("mock-calendar-month-view");
    expect(mockCalendarMonthViewProps.current?.grid?.onMoveWorkout).toBeUndefined();
    expect(mockCalendarMonthViewProps.current?.grid?.onCreateOnDate).toBeUndefined();

    mockWorkingDraftState.busy = false;
    rerender(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2099-12-14" />
      </MobileNavigationProvider>,
    );

    expect(typeof mockCalendarMonthViewProps.current?.grid?.onMoveWorkout).toBe(
      "function",
    );
    expect(
      typeof mockCalendarMonthViewProps.current?.grid?.onCreateOnDate,
    ).toBe("function");
  });
});

describe("Item 266: /calendar bottom floating draft action bar (Cancel / Save / Ask Trainingload AI)", () => {
  beforeEach(() => {
    mockUsePcViewport.value = true;
    mockSearchParams.value = new URLSearchParams("date=2026-12-14");
    mockViewModelState.activePlanId = "plan-1";
    mockViewModelState.workoutsByDate = {};
    mockWorkingDraftState.busy = false;
    mockWorkingDraftState.pending = false;
    mockWorkingDraftState.mutate.mockReset();
    mockWorkingDraftState.mutateAsync.mockReset().mockResolvedValue(undefined);
    mockCalendarMonthViewProps.current = null;
    mockCoachOpenWithPrompt.mockClear();
    mockCoachPanelState.open = false;
    mockCoachPanelState.visible = false;
    mockCoachPanelState.isSending = false;
    mockCoachPanelState.sid = "side-session-existing";
    mockPublicDemoState.active = false;
    mockPublicDemoState.loading = false;
    mockWorkingDraftState.draft = {
      id: "draft-cal-1",
      planId: "plan-1",
      title: "半马备赛计划",
      revision: 2,
      stage: "EDITING",
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-18",
          intent: "MOVE",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          planId: "plan-1",
          revision: 1,
          scheduledDate: "2026-12-16",
          name: "阈值节奏跑",
          sportType: "RUN",
          status: "PLANNED",
          links: [],
        },
      },
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-14T08:00:00.000Z",
    };
  });

  afterEach(() => {
    cleanup();
    mockWorkingDraftState.draft = undefined;
    vi.clearAllMocks();
  });

  it("renders Cancel, Save, and Ask Trainingload AI buttons on /calendar and wires discard, apply, and CoachSidePanel handoff", () => {
    render(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2026-12-14" />
      </MobileNavigationProvider>,
    );

    const bar = document.querySelector("[data-calendar-draft-actions]")!;
    expect(bar).not.toBeNull();

    const cancelBtn = screen.getByRole("button", { name: "cancel" });
    const saveBtn = screen.getByRole("button", { name: "confirmChanges (1)" });
    const askBtn = screen.getByRole("button", { name: "askCoach" });
    expect(cancelBtn).toBeVisible();
    expect(saveBtn).toBeVisible();
    expect(askBtn).toBeVisible();

    fireEvent.click(cancelBtn);
    expect(mockWorkingDraftState.mutate).toHaveBeenCalledWith({
      action: "discard",
    });

    fireEvent.click(saveBtn);
    expect(mockWorkingDraftState.mutate).toHaveBeenCalledWith({
      action: "apply",
    });

    fireEvent.click(askBtn);
    expect(mockCoachOpenWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-followup",
        sessionId: undefined,
        prompt: expect.stringContaining("2026-12-16 → 2026-12-18"),
        calendarDraftSaved: expect.objectContaining({
          planId: "plan-1",
          draftId: "draft-cal-1",
          revision: 2,
          changes: 1,
        }),
      }),
    );
  });

  it("targets the active open side-panel session when CoachSidePanel is already open and disables Ask AI while sending or in demo mode (Item 268)", () => {
    mockCoachPanelState.open = true;
    mockCoachPanelState.visible = true;
    mockCoachPanelState.sid = "open-side-session-42";

    const view = render(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2026-12-14" />
      </MobileNavigationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "askCoach" }));
    expect(mockCoachOpenWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-followup",
        sessionId: "open-side-session-42",
        prompt: expect.stringContaining("2026-12-16 → 2026-12-18"),
      }),
    );

    mockCoachOpenWithPrompt.mockClear();
    mockCoachPanelState.isSending = true;
    view.rerender(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2026-12-14" />
      </MobileNavigationProvider>,
    );
    const sendingAskBtn = screen.getByRole("button", { name: "askCoach" });
    expect(sendingAskBtn).toBeDisabled();
    fireEvent.click(sendingAskBtn);
    expect(mockCoachOpenWithPrompt).not.toHaveBeenCalled();

    mockCoachPanelState.isSending = false;
    mockPublicDemoState.active = true;
    view.rerender(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2026-12-14" />
      </MobileNavigationProvider>,
    );
    const demoAskBtn = screen.getByRole("button", { name: "askCoach" });
    expect(demoAskBtn).toBeDisabled();
    fireEvent.click(demoAskBtn);
    expect(mockCoachOpenWithPrompt).not.toHaveBeenCalled();
  });

  it("stages active-plan workout deletion into working draft even before any draft exists, and hides delete for pending ADD/DELETE items (Item 268)", async () => {
    mockUsePcViewport.value = true;
    mockViewModelState.activePlanId = "plan-1";
    const publishedWorkout = {
      id: "wk-pub-1",
      planId: "plan-1",
      revision: 4,
      scheduledDate: "2099-12-20",
      name: "门槛巡航间歇",
      sportType: "RUN",
      status: "PLANNED",
      links: [],
    };
    mockViewModelState.workoutsByDate = { "2099-12-20": [publishedWorkout] };
    mockWorkingDraftState.draft = null;

    const view = render(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2099-12-14" />
      </MobileNavigationProvider>,
    );

    await screen.findByTestId("mock-calendar-month-view");
    const gridBeforeDraft = mockCalendarMonthViewProps.current?.grid;
    const pubPres = gridBeforeDraft.presentWorkout(publishedWorkout);
    expect(pubPres.inspector?.confirmDelete).toBe(false);
    expect(pubPres.inspector?.canDelete).toBe(true);
    pubPres.inspector?.onDelete?.();
    expect(mockWorkingDraftState.mutate).toHaveBeenCalledWith({
      action: "patch",
      edits: [
        {
          kind: "DELETE",
          workoutId: "wk-pub-1",
          expectedRevision: 4,
        },
      ],
    });

    // Now test active draft containing a pending ADD and a pending DELETE
    mockWorkingDraftState.mutate.mockClear();
    const addKey = "c84c14f5-1098-49bf-afeb-15db12c175b3";
    mockWorkingDraftState.draft = {
      id: "draft-2",
      planId: "plan-1",
      title: "半马备赛计划",
      revision: 3,
      stage: "READY",
      edits: [
        {
          kind: "ADD",
          candidateKey: addKey,
          targetDate: "2099-12-21",
          workout: {
            sportType: "RUN",
            name: "草稿新增跑",
            definition: {
              kind: "ENDURANCE",
              version: 1,
              source: "TEXT",
              text: "work 20m",
            },
          },
        },
        {
          kind: "DELETE",
          workoutId: "wk-pub-1",
          expectedRevision: 4,
        },
      ],
      workouts: { "wk-pub-1": publishedWorkout },
      afterWorkouts: {
        [addKey]: {
          ...publishedWorkout,
          id: addKey,
          name: "草稿新增跑",
          scheduledDate: "2099-12-21",
        },
      },
      progress: { completed: 2, total: 2 },
      updatedAt: "2099-12-14T08:00:00.000Z",
    };

    view.rerender(
      <MobileNavigationProvider>
        <CalendarPageClient initialAnchorDate="2099-12-14" />
      </MobileNavigationProvider>,
    );

    const gridWithDraft = mockCalendarMonthViewProps.current?.grid;
    const addedWorkout = gridWithDraft.workoutsByDate["2099-12-21"][0];
    const addPres = gridWithDraft.presentWorkout(addedWorkout);
    expect(addPres.inspector?.isDraftAddition).toBe(true);
    expect(addPres.inspector?.preferInitialWorkout).toBe(true);
    expect(addPres.inspector?.hideDelete).toBe(true);
    expect(addPres.inspector?.canDelete).toBe(false);
    expect(addPres.inspector?.undoLabel).toBe("undoShort");
    expect(addPres.inspector?.undoAriaLabel).toBe("undo");

    const deletedWorkout = gridWithDraft.workoutsByDate["2099-12-20"][0];
    const delPres = gridWithDraft.presentWorkout(deletedWorkout);
    expect(delPres.inspector?.hideDelete).toBe(true);
    expect(delPres.inspector?.canDelete).toBe(false);
    expect(typeof delPres.inspector?.onUndo).toBe("function");
  });
});
