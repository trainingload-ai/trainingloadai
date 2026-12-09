import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { CalendarDayMarker } from "@/api/calendar-markers";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout, TrainingPlanDetail } from "@/api/plans";
import V2PlanPage from "./page";

const mocks = vi.hoisted(() => ({
  plan: null as TrainingPlanDetail | null,
  scheduledInPlan: [] as PlanWorkout[],
  scheduledIndependent: [] as PlanWorkout[],
  competitions: [] as CompetitionEvent[],
  impactSummary: null as string | null,
  memoryMarkdown: "",
  markers: [] as CalendarDayMarker[],
  drafts: [] as CalendarWorkingDraft[],
  pendingProposals: [] as Array<{ id: string }>,
  reviews: [] as Array<{
    id: string;
    title: string;
    reviewScope: "weekly" | "monthly";
    lastReplyPreview: string;
    updatedAt: string;
  }>,
  loadEarlier: vi.fn(),
  hasEarlier: false,
  setOpen: vi.fn(),
  setSid: vi.fn(),
  openWithPrompt: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (ns?: string) => (key: string, values?: Record<string, unknown>) => {
    const full = ns ? `${ns}.${key}` : key;
    if (!values) return full;
    const suffix = Object.entries(values)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(",");
    return `${full}(${suffix})`;
  },
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => undefined,
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));

vi.mock("@/api/usePlans", () => ({
  useActivePlan: () => ({
    isLoading: false,
    active: { plan: mocks.plan },
  }),
}));

vi.mock("@/api/use-plan-history", () => ({
  usePlanHistory: (plan: TrainingPlanDetail | null) => ({
    plan,
    loadEarlier: mocks.loadEarlier,
    hasEarlier: mocks.hasEarlier,
    loadingEarlier: false,
  }),
}));

vi.mock("@/api/plans", () => ({
  getScheduledWorkouts: vi.fn(async () => ({
    inPlan: mocks.scheduledInPlan,
    independent: mocks.scheduledIndependent,
  })),
}));

vi.mock("@/api/competition-events", () => ({
  getCompetitionEvents: vi.fn(async () => mocks.competitions),
  getCurrentCompetitionImpact: vi.fn(async () =>
    mocks.impactSummary
      ? {
          status: "SUCCESS",
          result: {
            eventAssessments: [],
            combinedImpact: {
              overallLevel: "MEDIUM",
              conflicts: [],
              strategySummary: mocks.impactSummary,
            },
          },
        }
      : null,
  ),
}));

vi.mock("@/api/athlete-memory", () => ({
  fetchAthleteMemoryDocument: vi.fn(async () => ({
    name: "athlete.md",
    markdown: mocks.memoryMarkdown,
    version: 1,
    updatedAt: "2026-12-10T00:00:00Z",
    maxLength: 4000,
  })),
}));

vi.mock("@/api/calendar-markers", () => ({
  useCalendarDayMarkers: () => ({ data: mocks.markers }),
}));

vi.mock("@/api/sports", () => ({
  useSportCatalog: () => ({ data: [] }),
  getSportDisplayName: () => "Running",
}));

vi.mock("@/api/ai-coach", () => ({
  COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY: ["coach-pending-entity-proposals"],
  fetchPendingEntityProposals: vi.fn(async () => mocks.pendingProposals),
  fetchCoachSessionsPage: vi.fn(async () => ({ items: mocks.reviews })),
}));

vi.mock(
  "@/app/[locale]/(main)/calendar/components/use-calendar-working-draft",
  () => ({
    calendarWorkingDraftListQueryOptions: () => ({
      queryKey: ["calendar-working-drafts"],
      queryFn: async () => mocks.drafts,
    }),
    calendarWorkingDraftQueryOptions: (planId: string) => ({
      queryKey: ["calendar-working-draft", planId],
      queryFn: async () =>
        mocks.drafts.find((d) => d.planId === planId) ?? null,
    }),
  }),
);

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    open: false,
    setOpen: mocks.setOpen,
    setSid: mocks.setSid,
    openWithPrompt: mocks.openWithPrompt,
  }),
}));

vi.mock("./plan-template-library-dialog", () => ({
  PlanTemplateLibraryDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog">Template Library Dialog</div> : null,
}));

vi.mock("@/hooks/use-mobile", () => ({
  usePcViewport: () => true,
}));

vi.mock(
  "@/app/[locale]/(main)/calendar/components/CalendarWorkoutInspector",
  () => ({
    CalendarWorkoutInspector: ({
      workout,
    }: {
      workout: { name?: string | null; id: string };
    }) => (
      <div data-testid="plan-workout-inspector">
        Inspector: {workout.name || workout.id}
      </div>
    ),
  }),
);

vi.mock("@/components/charts/load-comparison-chart", () => ({
  LoadComparisonChart: ({ ariaLabel }: { ariaLabel: string }) => (
    <div role="img" aria-label={ariaLabel} />
  ),
}));

vi.mock("./plan-past-weeks-chart", () => ({
  PlanPastWeeksChart: ({
    ariaLabel,
    data,
    onSelectWeek,
  }: {
    ariaLabel: string;
    data: Array<{ weekStart: string; label: string }>;
    onSelectWeek: (weekStart: string) => void;
  }) => (
    <div role="group" aria-label={ariaLabel}>
      {data.map((point) => (
        <button
          key={point.weekStart}
          type="button"
          data-testid={`trend-bar-${point.weekStart}`}
          onClick={() => onSelectWeek(point.weekStart)}
        >
          {point.label}
        </button>
      ))}
    </div>
  ),
}));

function makeWorkout(
  id: string,
  scheduledDate: string,
  overrides: Partial<PlanWorkout> = {},
): PlanWorkout {
  return {
    id,
    planId: "plan-1",
    dayOffset: 0,
    weekIndex: 1,
    dayIndex: 1,
    sessionIndex: 1,
    scheduledDate,
    name: id,
    text: id,
    notes: null,
    sportType: "RUN",
    structureKind: "FREEFORM",
    dslVersion: 1,
    structure: { kind: "FREEFORM", version: 1, text: id },
    summary: { kind: "FREEFORM", durationSeconds: 2700, hardSession: null },
    status: "PLANNED",
    estimatedLoad: 50,
    links: [],
    ...overrides,
  };
}

function makePlan(workouts: PlanWorkout[]): TrainingPlanDetail {
  return {
    id: "plan-1",
    userId: "user-1",
    title: "Legacy Secret Plan Title",
    status: "ACTIVE",
    sourceType: "AI",
    periodWeeks: 14,
    startDate: "2026-11-30",
    endDate: "2027-03-07",
    currentWeekIndex: 2,
    currentDayIndex: 5,
    createdAt: "2026-11-30T00:00:00Z",
    updatedAt: "2026-12-11T00:00:00Z",
    workouts,
  };
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <V2PlanPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 2026-12-11 Friday 12:00 Asia/Shanghai
  vi.setSystemTime(new Date("2026-12-11T04:00:00.000Z"));
  mocks.plan = null;
  mocks.scheduledInPlan = [];
  mocks.scheduledIndependent = [];
  mocks.competitions = [];
  mocks.impactSummary = null;
  mocks.memoryMarkdown = "";
  mocks.markers = [];
  mocks.drafts = [];
  mocks.pendingProposals = [];
  mocks.reviews = [];
  mocks.hasEarlier = false;
  mocks.loadEarlier.mockReset();
  mocks.setOpen.mockReset();
  mocks.setSid.mockReset();
  mocks.openWithPrompt.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("V2PlanPage overview", () => {
  it("renders empty state with coach chat primary CTA and template import secondary CTA", () => {
    mocks.plan = makePlan([]);
    renderPage();

    const chatBtn = screen.getByRole("button", {
      name: "V2PlanPage.overview.empty.primaryCta",
    });
    const templateBtn = screen.getByRole("button", {
      name: "V2PlanPage.overview.empty.secondaryCta",
    });
    expect(chatBtn).toBeInTheDocument();
    expect(templateBtn).toBeInTheDocument();
    expect(screen.queryByText("Legacy Secret Plan Title")).toBeNull();

    fireEvent.click(chatBtn);
    expect(mocks.openWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-onboarding",
        openReason: "plan_empty_state",
      }),
    );

    fireEvent.click(templateBtn);
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Template Library Dialog",
    );
  });

  it("renders why-train, linked-only week execution, two-week grid with read-only pending draft, reviews, and past weeks", async () => {
    mocks.plan = makePlan([
      // Past week workout
      makeWorkout("Past Easy Run", "2026-12-02", {
        status: "DONE",
        estimatedLoad: 45,
        links: [
          {
            id: "link-past",
            planId: "plan-1",
            planWorkoutId: "Past Easy Run",
            activityId: 10,
            source: "AUTO",
            role: "PRIMARY",
            linkedAt: "2026-12-02T09:00:00Z",
            unlinkedAt: null,
            actualLoad: 48,
          },
        ],
      }),
      // This week: 1 linked DONE + 1 unlinked DONE (must NOT count!) + 1 planned
      makeWorkout("Monday Aerobic", "2026-12-07", {
        status: "DONE",
        estimatedLoad: 50,
        links: [
          {
            id: "link-1",
            planId: "plan-1",
            planWorkoutId: "Monday Aerobic",
            activityId: 11,
            source: "AUTO",
            role: "PRIMARY",
            linkedAt: "2026-12-07T09:00:00Z",
            unlinkedAt: null,
            actualLoad: 54,
          },
        ],
      }),
      makeWorkout("Tuesday Unlinked Done", "2026-12-08", {
        status: "DONE",
        estimatedLoad: 70,
        links: [],
      }),
      makeWorkout("Friday Today Run", "2026-12-11", {
        status: "PLANNED",
        estimatedLoad: 60,
      }),
      // Next week scheduled through Thursday 12/17 -> 12/18-12/20 unscheduled gap
      makeWorkout("Next Thu Threshold", "2026-12-17", {
        status: "PLANNED",
        estimatedLoad: 80,
      }),
    ]);

    mocks.competitions = [
      {
        id: "comp-1",
        title: "2027 Wuxi Marathon",
        sportType: "RUN",
        sportDefinitionCode: null,
        sportDefinition: null,
        distanceMeters: 42195,
        startDate: "2027-03-21",
        endDate: null,
        startTimeMinute: null,
        timezone: null,
        importance: "CRITICAL",
        goalType: "TARGET_TIME",
        targetTimeSeconds: 11700,
        location: null,
        notes: null,
        status: "PLANNED",
        source: "MANUAL",
        version: 1,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ];
    mocks.impactSummary = "100 days out, build steady aerobic volume.";
    mocks.memoryMarkdown = `# Athlete memory
## Current goals
- Wuxi Marathon 3:15
## Preferences and regular constraints
- Saturday fixed family rest day`;
    mocks.markers = [
      {
        id: "m-1",
        date: "2026-12-12",
        type: "REST",
        note: "Family day",
        source: "USER",
      },
    ];
    mocks.drafts = [
      {
        id: "draft-1",
        planId: "plan-1",
        title: "Draft",
        revision: 1,
        stage: "READY",
        edits: [
          {
            kind: "ADD",
            candidateKey: "cand-1",
            targetDate: "2026-12-12",
            workout: {
              name: "Foot Mobility",
              sportType: "STRETCHING",
              definition: {
                kind: "FREEFORM",
                version: 1,
                source: "TEXT",
                text: "15m",
              },
            },
          },
        ],
        workouts: {},
        afterWorkouts: {
          "cand-1": makeWorkout("cand-1", "2026-12-12", {
            name: "Foot Mobility",
            sportType: "STRETCHING",
            estimatedLoad: 8,
          }),
        },
        calendarContext: {
          markers: [],
          competitions: [],
          conflicts: [{ date: "2026-12-12", kind: "REST" }],
        },
        progress: { completed: 1, total: 1 },
        updatedAt: "2026-12-11T04:00:00Z",
      },
    ];
    mocks.reviews = [
      {
        id: "rev-1",
        title: "Weekly Digest",
        reviewScope: "weekly",
        lastReplyPreview: "Great aerobic consistency.",
        updatedAt: "2026-12-07T08:00:00Z",
      },
    ];
    mocks.hasEarlier = true;

    renderPage();

    // Never shows legacy plan title
    expect(screen.queryByText("Legacy Secret Plan Title")).toBeNull();

    // Linked-only week execution: 1/3 completed (unlinked DONE excluded!), 54 actual load
    expect(screen.getByTestId("plan-week-completion")).toHaveTextContent("1/3");
    expect(screen.getByTestId("plan-week-actual-load")).toHaveTextContent("54");
    expect(screen.getByText("/ 180 TSS")).toBeInTheDocument();
    const paceDelta = screen.getByTestId("plan-week-pace-delta");
    expect(paceDelta).toHaveClass("text-warning");
    expect(paceDelta).not.toHaveClass("text-brand-text");
    expect(
      screen.getByText("V2PlanPage.overview.execution.linkedOnlyBadge"),
    ).toBeInTheDocument();

    // Why train async data
    await waitFor(() => {
      expect(screen.getByText("2027 Wuxi Marathon")).toBeInTheDocument();
      expect(
        screen.getByText("100 days out, build steady aerobic volume."),
      ).toBeInTheDocument();
      expect(screen.getByText("Wuxi Marathon 3:15")).toBeInTheDocument();
      expect(
        screen.getByText("Saturday fixed family rest day"),
      ).toBeInTheDocument();
    });

    // Pending draft banner is read-only and routes to side panel
    const banner = await screen.findByTestId("plan-pending-banner");
    const confirmBtn = within(banner).getByRole("button", {
      name: "V2PlanPage.overview.schedule.goConfirm",
    });
    fireEvent.click(confirmBtn);
    expect(mocks.setOpen).toHaveBeenCalledWith(true);

    // Unscheduled gap CTA opens side panel with prefilled gap prompt
    const scheduleGapButtons = screen.getAllByRole("button", {
      name: "V2PlanPage.overview.schedule.askCoachSchedule",
    });
    fireEvent.click(scheduleGapButtons[0]);
    expect(mocks.openWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-schedule-gap",
        openReason: "plan_overview_gap",
      }),
    );

    // Clicking a review opens side panel with that review sid
    const reviewButton = await screen.findByRole("button", {
      name: /Weekly Digest/,
    });
    fireEvent.click(reviewButton);
    expect(mocks.setSid).toHaveBeenCalledWith("rev-1");
    expect(mocks.setOpen).toHaveBeenCalledWith(true);

    // Two-week day cells do NOT navigate away to calendar; only "Edit in calendar" links to /calendar?date=today
    const editInCalendarLink = screen.getByRole("link", {
      name: "V2PlanPage.overview.schedule.editInCalendar",
    });
    expect(editInCalendarLink).toHaveAttribute("href", "/calendar?date=2026-12-11");

    // Today uses Calendar's dot marker rather than full-column green fill
    const todayCell = document.querySelector('[data-plan-day="2026-12-11"]');
    expect(todayCell).not.toBeNull();
    expect(todayCell).not.toHaveClass("bg-brand-soft");
    expect(
      todayCell?.querySelector('[data-calendar-marker="today"]'),
    ).not.toBeNull();

    // Empty days match Calendar blank cells (no "noWorkout" placeholder text)
    expect(screen.queryByText("V2PlanPage.overview.schedule.noWorkout")).toBeNull();

    // Clicking a workout opens CalendarWorkoutInspector in place without navigating away
    const fridayWorkoutBtn = screen.getAllByRole("button", {
      name: "Friday Today Run",
    })[0];
    fireEvent.click(fridayWorkoutBtn);
    expect(
      await screen.findByTestId("plan-workout-inspector"),
    ).toHaveTextContent("Inspector: Friday Today Run");

    // Clicking a pending workout opens the Coach side panel
    mocks.setOpen.mockClear();
    const pendingBtn = document.querySelector<HTMLButtonElement>(
      '[data-plan-pending]',
    );
    expect(pendingBtn).not.toBeNull();
    fireEvent.click(pendingBtn!);
    expect(mocks.setOpen).toHaveBeenCalledWith(true);

    // Clicking an empty day's coach action prefills a single-day request
    mocks.openWithPrompt.mockClear();
    const askDayButtons = screen.getAllByRole("button", {
      name: "V2PlanPage.overview.schedule.askCoachThisDay",
    });
    fireEvent.click(askDayButtons[0]);
    expect(mocks.openWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-schedule-day",
        openReason: "plan_overview_empty_day",
      }),
    );

    // Past weeks trend chart expands inline 7-day preview with calendar link instead of jumping directly
    expect(
      screen.getByText("V2PlanPage.overview.pastWeeks.linkedOnlyBadge"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("V2PlanPage.overview.pastWeeks.jumpHint"),
    ).toBeNull();
    expect(
      screen.queryByText("V2PlanPage.overview.pastWeeks.linkedOnlyHint"),
    ).toBeNull();

    const pastWeekBar = await screen.findByTestId("trend-bar-2026-11-30");
    fireEvent.click(pastWeekBar);
    const expandedWeek = screen.getByTestId("past-week-expanded");
    expect(within(expandedWeek).getByText("Past Easy Run")).toBeInTheDocument();
    expect(
      within(expandedWeek).getByRole("link", {
        name: "V2PlanPage.overview.pastWeeks.viewInCalendar",
      }),
    ).toHaveAttribute("href", "/calendar?date=2026-11-30");

    // Past weeks section has load-earlier button
    const loadEarlierBtn = screen.getByRole("button", {
      name: "V2PlanPage.overview.pastWeeks.loadEarlier",
    });
    fireEvent.click(loadEarlierBtn);
    expect(mocks.loadEarlier).toHaveBeenCalledTimes(1);
  });

  it("shows empty goals state with coach prefill CTA and edit link when athlete.md has only temporary/recent entries", async () => {
    mocks.plan = makePlan([makeWorkout("Run", "2026-12-11")]);
    mocks.memoryMarkdown =
      "# Athlete memory\n## Current goals\n- Short trip (reported 2026-12-09T03:16:51Z) (valid until 2026-12-19T03:16:51Z)\n## Recent context\n- Slept 7h";
    renderPage();

    expect(
      await screen.findByText("V2PlanPage.overview.why.memoryEmptyTitle"),
    ).toBeInTheDocument();

    const tellCoachBtn = screen.getByRole("button", {
      name: "V2PlanPage.overview.why.memoryTellCoachCta",
    });
    fireEvent.click(tellCoachBtn);
    expect(mocks.openWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-goals",
        openReason: "plan_why_goals",
      }),
    );

    const fillInLink = screen.getByRole("link", {
      name: "V2PlanPage.overview.why.memoryFillInCta",
    });
    expect(fillInLink).toHaveAttribute("href", "/account/athlete-memory");
  });
});
