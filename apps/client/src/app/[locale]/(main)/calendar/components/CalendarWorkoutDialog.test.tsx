import React from "react";
import dayjs from "dayjs";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../../packages/messages/client-core/zh.json";
import type { PlanWorkout } from "@/api/plans";
import { CalendarDayButton } from "./CalendarDayButton";
import { CalendarWorkoutDialog } from "./CalendarWorkoutDialog";
import { CalendarWorkoutInspector } from "./CalendarWorkoutInspector";
import { CalendarMovePreviewCalendar } from "./calendar-move-preview-calendar";
import { CalendarCreateWorkoutSheet } from "./calendar-create-workout-sheet";

const state = vi.hoisted(() => ({
  pc: true,
  isMobile: false,
  coachPanelVisible: false,
  coachPanelOpenWithPrompt: vi.fn(),
  updatePlanWorkout: vi.fn(),
  createPlanWorkout: vi.fn(),
  getActivePlan: vi.fn(),
  parseWorkoutDefinition: vi.fn(),
  invalidateAfterPlanMutation: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  liveWorkoutDetail: undefined as PlanWorkout | undefined,
  usePlanWorkoutDetailSpy: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => state.toastSuccess(...args),
    error: (...args: unknown[]) => state.toastError(...args),
    info: vi.fn(),
  },
}));

vi.mock("@/hooks/use-mobile", () => ({
  usePcViewport: () => state.pc,
  useIsMobile: () => state.isMobile,
  useMobileViewport: () => state.isMobile,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));

vi.mock("@/lib/store", () => ({
  useStore: (selector?: (store: Record<string, unknown>) => unknown) => {
    const store = {
      systemUnit: "metric",
      swimPoolLength: null,
      swimPoolLengthUnit: null,
    };
    return selector ? selector(store) : store;
  },
}));

vi.mock("@/hooks/useUserZones", () => ({
  useUserZones: () => ({ data: [] }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: undefined }),
}));

vi.mock("@/api/sports", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/sports")>();
  return {
    ...actual,
    usePlanningSportCatalog: () => ({ data: [] }),
  };
});

vi.mock("@/api/usePlans", () => ({
  usePlanWorkoutDetail: (
    planId?: string,
    workoutId?: string,
    enabled?: boolean,
  ) => {
    state.usePlanWorkoutDetailSpy(planId, workoutId, enabled);
    return { data: enabled ? state.liveWorkoutDetail : undefined };
  },
}));

vi.mock("@/api/plans", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plans")>();
  return {
    ...actual,
    updatePlanWorkout: (...args: unknown[]) => state.updatePlanWorkout(...args),
    createPlanWorkout: (...args: unknown[]) => state.createPlanWorkout(...args),
    getActivePlan: (...args: unknown[]) => state.getActivePlan(...args),
    getScheduledWorkouts: vi.fn().mockResolvedValue({ inPlan: [], outOfPlan: [] }),
  };
});

vi.mock("@/api/workout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/workout")>();
  return {
    ...actual,
    parseWorkoutDefinition: (...args: unknown[]) =>
      state.parseWorkoutDefinition(...args),
  };
});

vi.mock("@/api/calendar-markers", () => ({
  useCalendarDayMarkers: () => ({ data: [] }),
  useBatchUpsertCalendarDayMarkers: () => ({ mutate: vi.fn() }),
  useReplaceCalendarDayMarkersRange: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useWorkoutComments: () => ({ data: [], isLoading: false }),
  useCreateWorkoutComment: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteWorkoutComment: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/api/plan-workout-external-sync", () => ({
  usePlanWorkoutExternalSyncStatus: () => ({ data: undefined }),
  useTriggerPlanWorkoutExternalSync: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

vi.mock("@/hooks/useActivities", () => ({
  useGetActivity: () => ({ data: undefined, refetch: vi.fn() }),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    visible: state.coachPanelVisible,
    open: state.coachPanelVisible,
    openWithPrompt: state.coachPanelOpenWithPrompt,
  }),
}));

vi.mock("@/components/plan/use-workout-detail-commands", () => ({
  useWorkoutDetailCommands: () => ({
    pending: false,
    capabilities: { delete: true, edit: true, postpone: false, skip: false },
    onDelete: vi.fn(),
  }),
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: (...args: unknown[]) =>
    state.invalidateAfterPlanMutation(...args),
  invalidateActivityDerivedCaches: vi.fn(),
}));

vi.mock("@/components/workout/WorkoutPlanChart", () => ({
  WorkoutPlanChart: () => <div data-testid="mock-plan-chart" />,
}));

vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: ({ workout }: { workout: { text?: string } }) => (
    <div data-testid="mock-workout-renderer">{workout.text}</div>
  ),
  formatStrengthPrescription: () => "3x10",
}));

vi.mock("@/components/plan/StructuredWorkoutBuilder", () => ({
  StructuredWorkoutBuilder: () => <div data-testid="mock-endurance-builder" />,
}));

vi.mock("@/components/plan/StrengthWorkoutBuilder", () => ({
  createDefaultStrengthWorkout: () => ({
    kind: "STRENGTH",
    version: 1,
    durationSeconds: 2700,
    plannedSessionRpe: 6,
    exercises: [],
  }),
  StrengthWorkoutBuilder: () => <div data-testid="mock-strength-builder" />,
}));

vi.mock("./calendar-move-model", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./calendar-move-model")>();
  return {
    ...actual,
    calendarToday: () => "2026-12-08",
  };
});

const sampleWorkout: PlanWorkout = {
  id: "wk-tempo-1",
  planId: "plan-1",
  revision: 3,
  weekIndex: 1,
  dayIndex: 3,
  sessionIndex: 1,
  dayOffset: 2,
  scheduledDate: "2026-12-10",
  name: "阈值节奏跑",
  sportType: "RUN",
  sportDefinitionCode: "ROAD_RUNNING",
  status: "PLANNED",
  text: "warmup 10m\nwork 20m\ncooldown 10m",
  notes: "保持稳定配速",
  estimatedLoad: 58,
  dslVersion: 1,
  structureKind: "ENDURANCE",
  structure: {
    kind: "ENDURANCE",
    version: 1,
    blocks: [{ type: "work", steps: [{ duration: 2400 }] }],
  },
  summary: {
    kind: "ENDURANCE",
    durationSeconds: 2400,
    stepCount: 3,
    hardSession: true,
  },
  capabilities: {
    edit: true,
    delete: true,
    postpone: false,
    skip: false,
  },
  links: [],
} as unknown as PlanWorkout;

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={zh}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.pc = true;
  state.isMobile = false;
  state.coachPanelVisible = false;
  vi.clearAllMocks();
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
  state.getActivePlan.mockResolvedValue({ plan: { id: "plan-1" } });
  state.updatePlanWorkout.mockResolvedValue({ ...sampleWorkout, revision: 4 });
  state.createPlanWorkout.mockResolvedValue({ ...sampleWorkout, id: "wk-new" });
  state.parseWorkoutDefinition.mockResolvedValue({
    kind: "ENDURANCE",
    version: 1,
    text: "warmup 10m\nwork 25m\ncooldown 10m",
    structure: {
      kind: "ENDURANCE",
      version: 1,
      blocks: [{ type: "work", steps: [{ duration: 2700 }] }],
    },
    summary: {
      kind: "ENDURANCE",
      durationSeconds: 2700,
      stepCount: 3,
      hardSession: true,
    },
    warnings: [],
  });
  state.invalidateAfterPlanMutation.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("Item 264: Unified centered workout detail, manual editor, and create dialogs", () => {
  it("opens a centered Dialog from /calendar CalendarDayButton and expands to left-editor + right-details dual column with live preview and published save", async () => {
    renderWithProviders(
      <CalendarDayButton
        date={dayjs("2026-12-10")}
        isPast={false}
        isToday={false}
        isSelected={false}
        planWorkouts={[sampleWorkout]}
        onSelect={vi.fn()}
      />,
    );

    const card = screen.getByRole("button", { name: /阈值节奏跑/ });
    fireEvent.click(card);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-workout-dialog");
    expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");
    expect(dialog.className).toContain("left-1/2");
    expect(dialog.className).toContain("top-1/2");

    // Click manual edit -> expands in the SAME centered Dialog to dual column (left editor + right details)
    fireEvent.click(within(dialog).getByRole("button", { name: "手动编辑" }));
    await waitFor(() => {
      expect(dialog).toHaveAttribute("data-workout-dialog-mode", "edit");
    });
    expect(dialog.className).toContain("pc:w-[min(1120px,calc(100vw-2rem))]");

    const editorPane = dialog.querySelector("[data-workout-dialog-editor]")!;
    const detailsPane = dialog.querySelector("[data-workout-dialog-details]")!;
    expect(editorPane).not.toBeNull();
    expect(detailsPane).not.toBeNull();
    // Editor is on the LEFT (precedes details in DOM order)
    expect(
      editorPane.compareDocumentPosition(detailsPane) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Live edit in left editor updates right details heading in real time
    const nameInput = await within(editorPane as HTMLElement).findByDisplayValue(
      "阈值节奏跑",
    );
    fireEvent.change(nameInput, { target: { value: "间歇阈值跑 Pro" } });
    await waitFor(() => {
      expect(
        within(detailsPane as HTMLElement).getByRole("heading", {
          name: "间歇阈值跑 Pro",
        }),
      ).toBeInTheDocument();
    });

    // Save calls published updatePlanWorkout + query invalidation + toast and returns to detail mode
    fireEvent.click(
      within(editorPane as HTMLElement).getByRole("button", {
        name: zh.ViewWorkoutDialog.saveWorkout,
      }),
    );
    await waitFor(() => {
      expect(state.updatePlanWorkout).toHaveBeenCalledWith(
        "plan-1",
        "wk-tempo-1",
        expect.objectContaining({
          name: "间歇阈值跑 Pro",
          expectedRevision: 3,
        }),
      );
    });
    expect(state.invalidateAfterPlanMutation).toHaveBeenCalledWith(
      expect.anything(),
      { planId: "plan-1" },
    );
    expect(state.toastSuccess).toHaveBeenCalledWith(
      zh.PlanMutations.success.updated,
    );
    await waitFor(() => {
      expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");
    });
  });

  function renderCoachPreview() {
    const onEdit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(
      <CalendarMovePreviewCalendar
        planId="plan-1"
        initialDate="2026-12-10"
        presentation={null}
        schedule={{ "2026-12-10": [sampleWorkout] }}
        canEdit={() => true}
        onEdit={onEdit}
        draft={{
          value: null,
          disabled: false,
          move: vi.fn(),
          add: vi.fn(),
          remove: vi.fn(),
        }}
      />,
    );

    const calendarContainer = document.querySelector<HTMLElement>(
      "[data-calendar-proposal]",
    )!;
    expect(calendarContainer).not.toBeNull();
    const monthView = calendarContainer.firstElementChild as HTMLElement;
    const compactSection = calendarContainer.querySelector<HTMLElement>(
      "section[aria-label]",
    )!;
    return { calendarContainer, compactSection, monthView, onEdit };
  }

  it("stages an edit from the wide Coach preview while keeping the calendar visible", async () => {
    const { calendarContainer, monthView, onEdit } = renderCoachPreview();
    const wideCard = calendarContainer.querySelector<HTMLButtonElement>(
      '[data-calendar-workout="wk-tempo-1"]',
    )!;
    fireEvent.click(wideCard);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");

    fireEvent.click(within(dialog).getByRole("button", { name: "手动编辑" }));
    await waitFor(() => {
      expect(dialog).toHaveAttribute("data-workout-dialog-mode", "edit");
    });

    expect(monthView).toBeInTheDocument();
    expect(monthView).not.toHaveClass("hidden");

    // Draft save button stages edit into draft and closes dialog
    const stageButton = await within(dialog).findByRole("button", {
      name: zh.CalendarMove.stageEdit,
    });
    fireEvent.click(stageButton);
    await waitFor(() => {
      expect(onEdit).toHaveBeenCalledWith(
        sampleWorkout,
        expect.objectContaining({ sportType: "RUN" }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(monthView).not.toHaveClass("hidden");
  });

  it("opens and dismisses the editor from the compact Coach preview without hiding the calendar", async () => {
    const { compactSection, monthView } = renderCoachPreview();
    const compactWorkoutButton = within(compactSection).getByRole("button", {
      name: /阈值节奏跑/,
    });
    fireEvent.click(compactWorkoutButton);
    const compactDialog = await screen.findByRole("dialog");
    expect(compactDialog).toHaveAttribute("data-workout-dialog-mode", "detail");
    fireEvent.click(
      within(compactDialog).getByRole("button", { name: "手动编辑" }),
    );
    await waitFor(() => {
      expect(compactDialog).toHaveAttribute("data-workout-dialog-mode", "edit");
    });
    expect(monthView).toBeInTheDocument();
    expect(monthView).not.toHaveClass("hidden");
    fireEvent.keyDown(compactDialog, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("opens workout creation from the compact Coach preview without hiding the calendar", async () => {
    const { compactSection, monthView } = renderCoachPreview();
    const addButton = within(compactSection).getByRole("button", {
      name: zh.CalendarExperience.createWorkoutButton,
    });
    fireEvent.click(addButton);
    const createDialog = await screen.findByRole("dialog");
    expect(createDialog).toHaveAttribute("data-workout-create-dialog");
    expect(monthView).toBeInTheDocument();
    expect(monthView).not.toHaveClass("hidden");
  });

  it("hides the compact card undo button when hideCompactUndo is set while keeping default undo behavior", () => {
    const undo = vi.fn();
    const draftValue = {
      batchId: "batch-undo",
      entries: {
        [sampleWorkout.id]: {
          kind: "UPDATE" as const,
          before: sampleWorkout,
          after: {
            ...sampleWorkout,
            name: "减量轻松跑 35 分钟",
          },
        },
      },
    };
    const { unmount } = renderWithProviders(
      <CalendarMovePreviewCalendar
        planId="plan-1"
        initialDate="2026-12-10"
        presentation={null}
        schedule={{ "2026-12-10": [sampleWorkout] }}
        canEdit={() => true}
        draft={{
          value: draftValue,
          disabled: false,
          move: vi.fn(),
          undo,
        }}
      />,
    );

    const compactSection = document.querySelector<HTMLElement>(
      "[data-calendar-proposal] section[aria-label]",
    )!;
    expect(
      within(compactSection).getByRole("button", {
        name: zh.CalendarMove.workingDraft.undo,
      }),
    ).toBeInTheDocument();

    unmount();

    renderWithProviders(
      <CalendarMovePreviewCalendar
        planId="plan-1"
        initialDate="2026-12-10"
        presentation={null}
        schedule={{ "2026-12-10": [sampleWorkout] }}
        canEdit={() => true}
        hideCompactUndo
        draft={{
          value: draftValue,
          disabled: false,
          move: vi.fn(),
          undo,
        }}
      />,
    );

    const compactSectionAfter = document.querySelector<HTMLElement>(
      "[data-calendar-proposal] section[aria-label]",
    )!;
    expect(
      within(compactSectionAfter).queryByRole("button", {
        name: zh.CalendarMove.workingDraft.undo,
      }),
    ).toBeNull();
  });

  it("switches to single-column editor with a Back to details button on narrow viewports (< 1024px)", async () => {
    state.pc = false;
    state.isMobile = true;

    renderWithProviders(
      <CalendarWorkoutDialog
        open
        onOpenChange={vi.fn()}
        workout={sampleWorkout}
      />,
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");

    fireEvent.click(within(dialog).getByRole("button", { name: "手动编辑" }));
    await waitFor(() => {
      expect(dialog).toHaveAttribute("data-workout-dialog-mode", "edit");
    });

    // Details column is hidden on narrow screens (hidden pc:flex)
    const detailsPane = dialog.querySelector("[data-workout-dialog-details]")!;
    expect(detailsPane).toHaveClass("hidden", "pc:flex");

    // Top bar shows clear "返回详情" button that returns to detail mode inside the same dialog
    const backButton = within(dialog).getByRole("button", {
      name: zh.WorkoutEditor.buttons.backToDetails,
    });
    expect(backButton).toBeVisible();
    fireEvent.click(backButton);

    await waitFor(() => {
      expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");
    });
    expect(detailsPane).not.toHaveClass("hidden");
  });

  it("switches standalone narrow CalendarWorkoutInspector to inline single-column editor with Back to details", async () => {
    state.pc = false;
    state.isMobile = true;

    renderWithProviders(<CalendarWorkoutInspector workout={sampleWorkout} />);

    fireEvent.click(screen.getByRole("button", { name: "手动编辑" }));
    const backButton = await screen.findByRole("button", {
      name: zh.WorkoutEditor.buttons.backToDetails,
    });
    expect(backButton).toBeVisible();

    fireEvent.click(backButton);
    await waitFor(() => {
      expect(
        screen.queryByRole("button", {
          name: zh.WorkoutEditor.buttons.backToDetails,
        }),
      ).toBeNull();
    });
  });

  it("opens /calendar CalendarCreateWorkoutSheet as a centered single-column Dialog and preserves published creation", async () => {
    const onOpenChange = vi.fn();
    renderWithProviders(
      <CalendarCreateWorkoutSheet
        open
        onOpenChange={onOpenChange}
        scheduledDate="2026-12-12"
        activePlanId="plan-1"
      />,
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-workout-create-dialog");
    expect(dialog.className).toContain("left-1/2");
    expect(dialog.className).toContain("top-1/2");

    const saveButton = dialog.querySelector<HTMLButtonElement>(
      '[data-primary-action="save"]',
    )!;
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(state.createPlanWorkout).toHaveBeenCalledWith(
        "plan-1",
        expect.objectContaining({
          scheduledDate: "2026-12-12",
          sportType: "RUN",
          idempotencyKey: expect.any(String),
        }),
      );
    });
    expect(state.toastSuccess).toHaveBeenCalledWith(
      zh.CalendarExperience.createWorkout.success,
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("Item 266: Desktop non-blocking draggable floating workout dialog", () => {
  function dispatchPointer(
    target: Element,
    type: "pointerdown" | "pointermove" | "pointerup",
    init: { button?: number; pointerId?: number; clientX: number; clientY: number },
  ) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: init.button ?? 0,
      clientX: init.clientX,
      clientY: init.clientY,
    });
    Object.defineProperty(event, "pointerId", {
      value: init.pointerId ?? 1,
      configurable: true,
    });
    fireEvent(target, event);
  }

  it("renders without backdrop blur/overlay on desktop, drags from top handle with viewport clamping, and keeps single close button in edit mode", async () => {
    const prevInnerWidth = window.innerWidth;
    const prevInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });

    try {
      const onOpenChange = vi.fn();
      renderWithProviders(
        <CalendarWorkoutDialog
          open
          onOpenChange={onOpenChange}
          workout={sampleWorkout}
        />,
      );

      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveAttribute("data-workout-dialog-floating", "true");
      // No modal backdrop overlay or backdrop-blur on desktop
      expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
      expect(dialog.className).toContain("pc:shadow-2xl");
      expect(dialog.className).toContain("pc:ring-1");

      // Top drag handle moves dialog smoothly via translate3d
      const handle = dialog.querySelector<HTMLElement>(
        "[data-workout-dialog-drag-handle]",
      )!;
      expect(handle).not.toBeNull();
      expect(handle.className).toContain("cursor-grab");

      dispatchPointer(handle, "pointerdown", {
        button: 0,
        pointerId: 1,
        clientX: 500,
        clientY: 200,
      });
      dispatchPointer(handle, "pointermove", {
        pointerId: 1,
        clientX: 620,
        clientY: 260,
      });
      dispatchPointer(handle, "pointerup", {
        pointerId: 1,
        clientX: 620,
        clientY: 260,
      });
      expect(dialog.style.transform).toBe(
        "translate3d(calc(-50% + 120px), calc(-50% + 60px), 0)",
      );

      // Extreme drag is clamped within viewport safe bounds (never dragged off screen)
      dispatchPointer(handle, "pointerdown", {
        button: 0,
        pointerId: 2,
        clientX: 620,
        clientY: 260,
      });
      dispatchPointer(handle, "pointermove", {
        pointerId: 2,
        clientX: 5000,
        clientY: -3000,
      });
      dispatchPointer(handle, "pointerup", {
        pointerId: 2,
        clientX: 5000,
        clientY: -3000,
      });
      // For 1440px viewport & 400px fallback width, baseLeft=520, maxLeft=1440-400-16=1024 -> maxX=504
      expect(dialog.style.transform).toContain("calc(-50% + 504px)");

      // Keyboard arrow movement on grip button works and updates position
      const grip = dialog.querySelector<HTMLButtonElement>(
        "[data-workout-dialog-drag-grip]",
      )!;
      fireEvent.keyDown(grip, { key: "ArrowLeft" });
      expect(dialog.style.transform).toContain("calc(-50% + 488px)");

      // Enter two-column edit mode -> strictly ONE close (×) button, no duplicate in editor column
      fireEvent.click(within(dialog).getByRole("button", { name: "手动编辑" }));
      await waitFor(() => {
        expect(dialog).toHaveAttribute("data-workout-dialog-mode", "edit");
      });
      const closeButtons = dialog.querySelectorAll('[data-slot="dialog-close"]');
      expect(closeButtons).toHaveLength(1);
      // Wide dual-pane desktop edit mode does NOT render redundant "返回详情" in the top drag bar (Item 268)
      expect(
        within(handle).queryByRole("button", {
          name: zh.WorkoutEditor.buttons.backToDetails,
        }),
      ).toBeNull();
      // Clicking "手动编辑" in the adjacent details pane toggles back to detail mode cleanly
      fireEvent.click(within(dialog).getByRole("button", { name: "手动编辑" }));
      await waitFor(() => {
        expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");
      });
    } finally {
      Object.defineProperty(window, "innerWidth", {
        value: prevInnerWidth,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: prevInnerHeight,
        configurable: true,
      });
    }
  });

  it("shifts left to avoid CoachSidePanel when open, does not dismiss on clicks inside CoachSidePanel, and still closes on Escape", async () => {
    const prevInnerWidth = window.innerWidth;
    const prevInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });

    try {
      const onOpenChange = vi.fn();
      const { rerender } = renderWithProviders(
        <div>
          <aside
            data-coach-surface=""
            style={{ "--coach-panel-width": "420px" } as React.CSSProperties}
          >
            <input aria-label="Coach input" />
            <button type="button">Send to Coach</button>
          </aside>
          <CalendarWorkoutDialog
            open
            onOpenChange={onOpenChange}
            workout={sampleWorkout}
          />
        </div>,
      );

      const dialog = await screen.findByRole("dialog");
      expect(dialog.style.transform).toBe(
        "translate3d(calc(-50% + 0px), calc(-50% + 0px), 0)",
      );

      // Simulate CoachSidePanel opening (e.g. after clicking "问 Trainingload AI")
      state.coachPanelVisible = true;
      rerender(
        <QueryClientProvider
          client={
            new QueryClient({
              defaultOptions: { queries: { retry: false } },
            })
          }
        >
          <NextIntlClientProvider locale="zh" messages={zh}>
            <div>
              <aside
                data-coach-surface=""
                style={{ "--coach-panel-width": "420px" } as React.CSSProperties}
              >
                <input aria-label="Coach input" />
                <button type="button">Send to Coach</button>
              </aside>
              <CalendarWorkoutDialog
                open
                onOpenChange={onOpenChange}
                workout={sampleWorkout}
              />
            </div>
          </NextIntlClientProvider>
        </QueryClientProvider>,
      );

      // Dialog automatically shifts left by -210px (centered in the 1020px left area)
      await waitFor(() => {
        expect(dialog.style.transform).toBe(
          "translate3d(calc(-50% + -210px), calc(-50% + 0px), 0)",
        );
      });

      // Clicking & focusing inside CoachSidePanel MUST NOT close the workout dialog
      const coachInput = screen.getByLabelText("Coach input");
      fireEvent.pointerDown(coachInput);
      fireEvent.focusIn(coachInput);
      fireEvent.click(screen.getByRole("button", { name: "Send to Coach" }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      // Pressing Escape still closes the dialog
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      Object.defineProperty(window, "innerWidth", {
        value: prevInnerWidth,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: prevInnerHeight,
        configurable: true,
      });
    }
  });
});

describe("Item 268: Draft preview fidelity, draft-first delete, and pending ADD/DELETE footer rules", () => {
  beforeEach(() => {
    state.liveWorkoutDetail = undefined;
    state.usePlanWorkoutDetailSpy.mockClear();
  });

  afterEach(() => {
    state.liveWorkoutDetail = undefined;
  });

  it("renders updated 35m draft workout steps immediately in view mode even when live published detail is stale 40m (Bug #4)", async () => {
    const publishedOld40m: PlanWorkout = {
      ...sampleWorkout,
      id: "wk-draft-1",
      name: "旧版有氧跑",
      notes: "旧备注 40m",
      text: "warmup 5m pace z1\nwork 30m pace z1\ncooldown 5m pace z1",
      estimatedLoad: 48,
      summary: {
        kind: "ENDURANCE",
        durationSeconds: 2400,
        stepCount: 3,
        hardSession: false,
      },
      structure: {
        kind: "ENDURANCE",
        version: 1,
        blocks: [
          { type: "work", steps: [{ duration: 300 }] },
          { type: "work", steps: [{ duration: 1800 }] },
          { type: "work", steps: [{ duration: 300 }] },
        ],
      },
    } as unknown as PlanWorkout;
    const draftUpdated35m: PlanWorkout = {
      ...publishedOld40m,
      name: "新版调整跑",
      notes: "删掉热身 5m",
      text: "work 30m pace z1\ncooldown 5m pace z1",
      estimatedLoad: 41,
      summary: {
        kind: "ENDURANCE",
        durationSeconds: 2100,
        stepCount: 2,
        hardSession: false,
      },
      structure: {
        kind: "ENDURANCE",
        version: 1,
        blocks: [
          { type: "work", steps: [{ duration: 1800 }] },
          { type: "work", steps: [{ duration: 300 }] },
        ],
      },
    } as unknown as PlanWorkout;
    state.liveWorkoutDetail = publishedOld40m;

    renderWithProviders(
      <CalendarWorkoutDialog
        open
        onOpenChange={vi.fn()}
        workout={draftUpdated35m}
        preferInitialWorkout
        undoLabel={zh.CalendarMove.workingDraft.undoShort}
        undoAriaLabel={zh.CalendarMove.workingDraft.undo}
        onUndoWorkout={vi.fn()}
        onDeleteWorkout={vi.fn()}
        confirmDelete={false}
        canEditOverride
        canDeleteOverride
      />,
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-workout-dialog-mode", "detail");
    // Overview tab immediately reflects the 35m draft workout (name, notes, 35m duration)
    const header = dialog.querySelector("[data-inspector-header]") as HTMLElement;
    expect(within(header).getByText("新版调整跑")).toBeVisible();
    expect(within(dialog).getByText("删掉热身 5m")).toBeVisible();
    expect(within(dialog).getByText("35m")).toBeVisible();
    expect(within(dialog).queryByText("40m")).toBeNull();

    // Switching to Workout tab in view mode (without clicking Edit) immediately shows the new 2-step 35m prescription
    const workoutTab = within(dialog).getByRole("tab", {
      name: zh.CalendarWorkoutSession.workout,
    });
    fireEvent.mouseDown(workoutTab);
    fireEvent.click(workoutTab);

    await waitFor(() => {
      expect(
        within(dialog).getByTestId("mock-workout-renderer"),
      ).toHaveTextContent("work 30m pace z1");
    });
    expect(
      within(dialog).getByTestId("mock-workout-renderer"),
    ).toHaveTextContent("cooldown 5m pace z1");
    expect(within(dialog).queryByText(/warmup 5m pace z1/)).toBeNull();
  });

  it("skips published detail fetch and hides Delete button for pending draft ADD workouts", async () => {
    const draftAddedUuid: PlanWorkout = {
      ...sampleWorkout,
      id: "c84c14f5-1098-49bf-afeb-15db12c175b3",
      name: "新增恢复跑",
      text: "work 25m pace z1",
      summary: {
        kind: "ENDURANCE",
        durationSeconds: 1500,
        stepCount: 1,
        hardSession: false,
      },
    } as unknown as PlanWorkout;
    state.liveWorkoutDetail = sampleWorkout;

    renderWithProviders(
      <CalendarWorkoutDialog
        open
        onOpenChange={vi.fn()}
        workout={draftAddedUuid}
        preferInitialWorkout
        isDraftAddition
        hideDelete
        undoLabel={zh.CalendarMove.workingDraft.undoShort}
        undoAriaLabel={zh.CalendarMove.workingDraft.undo}
        onUndoWorkout={vi.fn()}
        canEditOverride
        canDeleteOverride={false}
      />,
    );

    const dialog = await screen.findByRole("dialog");
    const header = dialog.querySelector("[data-inspector-header]") as HTMLElement;
    expect(within(header).getByText("新增恢复跑")).toBeVisible();
    expect(
      within(dialog).getByRole("button", {
        name: zh.CalendarMove.workingDraft.undo,
      }),
    ).toHaveTextContent(zh.CalendarMove.workingDraft.undoShort);
    expect(
      within(dialog).queryByRole("button", {
        name: zh.ViewWorkoutDialog.actionDelete,
      }),
    ).toBeNull();
    // Never issues a published workout detail fetch for a draft ADD UUID
    expect(state.usePlanWorkoutDetailSpy).toHaveBeenCalledWith(
      "plan-1",
      "c84c14f5-1098-49bf-afeb-15db12c175b3",
      false,
    );
  });

  it("stages deletion into draft directly without permanent-delete confirmation when confirmDelete is false", async () => {
    const onDeleteWorkout = vi.fn();
    const onOpenChange = vi.fn();
    renderWithProviders(
      <CalendarWorkoutDialog
        open
        onOpenChange={onOpenChange}
        workout={sampleWorkout}
        canDeleteOverride
        onDeleteWorkout={onDeleteWorkout}
        confirmDelete={false}
      />,
    );

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: zh.ViewWorkoutDialog.actionDelete,
      }),
    );

    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(onDeleteWorkout).toHaveBeenCalledTimes(1);
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
