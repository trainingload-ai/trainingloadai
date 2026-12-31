import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import zhMessages from "../../../../../packages/messages/client-core/zh.json";
import {
  classifyPendingEntityProposalError,
  type CoachPendingEntityProposal,
} from "@shared/coach-pending-proposal";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { UseChatHelpers } from "@ai-sdk/react";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { CoachChatProvider } from "@/app/[locale]/(main)/ai-coach/coach-chat-provider";
import { CoachTurnRetryContext } from "@/app/[locale]/(main)/ai-coach/coach-turn-retry-context";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
  type CoachLocalPreviewTarget,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { CoachPendingChangesBar } from "./CoachPendingChangesBar";
import { ApiFetchError } from "@/lib/api";
import { toast } from "sonner";

const mocks = vi.hoisted(() => ({
  fetchPendingEntityProposals: vi.fn<() => Promise<CoachPendingEntityProposal[]>>(),
  confirmPendingEntityProposals: vi.fn(),
  discardPendingEntityProposals: vi.fn(),
  withdrawPendingEntityProposal: vi.fn(),
  listCalendarWorkingDrafts: vi.fn().mockResolvedValue([]),
  getCalendarWorkingDraft: vi.fn().mockResolvedValue(null),
  writeCalendarWorkingDraft: vi.fn(),
  invalidateAfterPlanMutation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/api/ai-coach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai-coach")>();
  return {
    ...actual,
    fetchPendingEntityProposals: () => mocks.fetchPendingEntityProposals(),
    confirmPendingEntityProposals: (ids?: string[]) =>
      mocks.confirmPendingEntityProposals(ids),
    discardPendingEntityProposals: (ids?: string[]) =>
      mocks.discardPendingEntityProposals(ids),
    withdrawPendingEntityProposal: (id: string) =>
      mocks.withdrawPendingEntityProposal(id),
  };
});

vi.mock("@/api/calendar-working-draft", () => ({
  listCalendarWorkingDrafts: () => mocks.listCalendarWorkingDrafts(),
  getCalendarWorkingDraft: (planId: string) =>
    mocks.getCalendarWorkingDraft(planId),
  beginCalendarWorkingDraft: vi.fn(),
  writeCalendarWorkingDraft: (...args: unknown[]) =>
    mocks.writeCalendarWorkingDraft(...args),
}));

vi.mock("@/lib/query-invalidation", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/query-invalidation")>();
  return {
    ...actual,
    invalidateAfterPlanMutation: (...args: unknown[]) =>
      mocks.invalidateAfterPlanMutation(...args),
  };
});

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() },
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }: Record<string, unknown>) => (
    <a href={String(href ?? "#")} {...props}>
      {children as React.ReactNode}
    </a>
  ),
  usePathname: () => "/ai-coach",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.clearAllMocks();
});

const SAMPLE_PROPOSALS: CoachPendingEntityProposal[] = [
  {
    id: "prop-metric-1",
    category: "metrics",
    decisionType: "ENTITY_FITNESS_METRIC_MUTATION",
    state: "PROPOSED",
    summary: "Update FTP to 285 W",
    payload: {
      kind: "fitness_metric_mutation",
      action: "UPSERT",
      metricType: "FTP",
      sportType: "CYCLING",
      effectiveDate: "2026-12-09",
      value: 285,
      previousValue: 270,
      unit: "W",
      zoneImpact: "Recalculates cycling power zones and TSS.",
    },
    createdAt: "2026-12-09T10:00:00.000Z",
  },
  {
    id: "prop-marker-1",
    category: "dayMarkers",
    decisionType: "ENTITY_DAY_MARKER_UPDATE",
    state: "PROPOSED",
    summary: "Mark Dec 22 as REST",
    payload: {
      kind: "day_marker_update",
      dates: ["2026-12-22"],
      type: "REST",
      note: "Recovery day before long run",
    },
    createdAt: "2026-12-09T10:01:00.000Z",
  },
  {
    id: "prop-comp-1",
    category: "competitions",
    decisionType: "ENTITY_COMPETITION_EVENT_MUTATION",
    state: "PROPOSED",
    summary: "Create Spring Half Marathon",
    payload: {
      kind: "competition_event_mutation",
      action: "CREATE",
      title: "Spring Half Marathon",
      sportType: "RUN",
      startDate: "2027-04-12",
      importance: "HIGH",
    },
    createdAt: "2026-12-09T10:02:00.000Z",
  },
];

function renderBar(
  openLocal?: (
    id: string,
    title: string,
    content: React.ReactNode,
    target?: CoachLocalPreviewTarget,
  ) => void,
  variant: "page" | "embedded" = "embedded",
  placementVariant: "start" | "footer" | "embedded" = "footer",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <QueryClientProvider client={client}>
        <CoachConversationVariantContext.Provider value={variant}>
          <CoachLocalPreviewContext.Provider value={openLocal ?? null}>
            <CoachPendingChangesBar
              enabled
              placementVariant={placementVariant}
            />
          </CoachLocalPreviewContext.Provider>
        </CoachConversationVariantContext.Provider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe("CoachPendingChangesBar grouped entity proposals (G7 + G10)", () => {
  it("groups multiple pending categories inside the single anchored bar, supports inspect + single withdraw + batch confirm", async () => {
    mocks.fetchPendingEntityProposals.mockResolvedValue(SAMPLE_PROPOSALS);
    mocks.withdrawPendingEntityProposal.mockResolvedValue({ withdrawn: true });
    mocks.confirmPendingEntityProposals.mockResolvedValue({
      appliedIds: SAMPLE_PROPOSALS.map((p) => p.id),
      failed: [],
    });
    const openLocal = vi.fn();

    renderBar(openLocal);

    const summaryBtn = await screen.findByRole("button", {
      name: /Pending changes \(3\)/i,
    });
    fireEvent.click(summaryBtn);

    // Verify all 3 category group headings appear because groups.length > 1
    expect(screen.getByText("Calendar markers (1)")).toBeTruthy();
    expect(screen.getByText("Fitness metrics (1)")).toBeTruthy();
    expect(screen.getByText("Competitions (1)")).toBeTruthy();

    // Clicking Day marker row invokes openLocal with calendar target
    fireEvent.click(
      screen.getByRole("button", { name: /^Update 2026-12-22/i }),
    );
    expect(openLocal).toHaveBeenCalledWith(
      "pending-proposal:prop-marker-1",
      "Calendar markers",
      expect.anything(),
      { kind: "day_markers", date: "2026-12-22" },
    );

    // Single-item withdraw calls DELETE for just that proposal
    fireEvent.click(
      screen.getByRole("button", { name: /Undo this change · Spring Half Marathon/i }),
    );
    await waitFor(() => {
      expect(mocks.withdrawPendingEntityProposal).toHaveBeenCalledWith(
        "prop-comp-1",
      );
    });

    // Batch confirm sends all proposal IDs via UI button click
    fireEvent.click(screen.getByRole("button", { name: /Confirm changes/i }));
    await waitFor(() => {
      expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith([
        "prop-metric-1",
        "prop-marker-1",
        "prop-comp-1",
      ]);
    });
  });

  it("keeps the new workout and its rest-day conflict visible without after snapshots", async () => {
    const draft = {
      id: "draft-partial",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "READY",
      revision: 2,
      updatedAt: "2026-12-11T10:00:00.000Z",
    };
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([draft]);
    mocks.getCalendarWorkingDraft.mockResolvedValue({
      ...draft,
      review: { revision: 2, adjustmentId: draft.id, versionId: "v2" },
      progress: { completed: 2, total: 2 },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [
          { date: "2026-12-15", kind: "REST", title: "Recovery day" },
        ],
      },
      workouts: {
        run: {
          id: "run",
          name: "Original run",
          sportType: "RUN",
          scheduledDate: "2026-12-18",
        },
      },
      edits: [
        {
          kind: "ADD",
          candidateKey: "mobility",
          targetDate: "2026-12-15",
          workout: {
            name: "Calf mobility",
            sportType: "STRETCHING",
            definition: { kind: "FREEFORM", text: "Stretch" },
          },
        },
        {
          kind: "UPDATE",
          workoutId: "run",
          expectedRevision: 1,
          targetDate: "2026-12-18",
          workout: {
            name: "Shorter run",
            sportType: "RUN",
            definition: { kind: "FREEFORM", text: "Easy" },
          },
        },
      ],
    });

    renderBar();
    fireEvent.click(
      await screen.findByRole("button", { name: /Pending changes \(2\)/i }),
    );
    const conflict = screen.getByText(/Recovery day/);
    expect(conflict.closest("li")).toHaveTextContent("Calf mobility");
    expect(screen.getByText("Shorter run").closest("li")).not.toHaveTextContent(
      "Recovery day",
    );
  });

  it("renders draft loadPreview summary and soft loadGuardrailWarnings without disabling confirmation", async () => {
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: "draft-load-1",
        planId: "plan-1",
        title: "Primary Plan",
        stage: "READY",
        revision: 3,
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue({
      id: "draft-load-1",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "READY",
      revision: 3,
      review: { revision: 3, adjustmentId: "draft-load-1", versionId: "version-3" },
      updatedAt: "2026-12-11T10:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "ADD",
          candidateKey: "cand-1",
          targetDate: "2026-12-15",
          workout: {
            sportType: "RUN",
            name: "Threshold Run",
            definition: {
              kind: "ENDURANCE",
              version: 1,
              source: "TEXT",
              text: "work 60m",
            },
          },
        },
      ],
      workouts: {},
      afterWorkouts: {
        "cand-1": {
          id: "cand-1",
          name: "Threshold Run",
          sportType: "RUN",
          scheduledDate: "2026-12-15",
          summary: { durationSeconds: 3600 },
        },
      },
      loadPreview: {
        estimatedLoadDelta: 95,
        weeklyLoads: [
          {
            weekStart: "2026-12-14",
            weekEnd: "2026-12-20",
            actualLoad: 0,
            plannedLoad: 180,
            draftTotalLoad: 275,
            deltaLoad: 95,
            rampPct: 38,
          },
        ],
        projectedPmc: {
          current: { ctl: 40, atl: 45, tsb: -5 },
          endOfThisWeek: null,
          endOfNextWeek: {
            date: "2026-12-20",
            ctl: 44.2,
            atl: 62.5,
            tsb: -18.3,
            ctlDelta: 4.2,
            tsbDelta: -13.3,
          },
          day14: null,
          minTsb: { date: "2026-12-18", tsb: -27.4 },
          peakAtl: { date: "2026-12-18", atl: 68 },
        },
        loadGuardrailWarnings: [
          {
            code: "WEEKLY_RAMP_HIGH",
            severity: "warning",
            weekStart: "2026-12-14",
            rampPct: 38,
            message: "Weekly ramp +38%",
          },
          {
            code: "PROJECTED_TSB_DEEP_FATIGUE",
            severity: "warning",
            date: "2026-12-18",
            projectedTsb: -27.4,
            message: "TSB -27.4",
          },
        ],
      },
    });

    renderBar();

    const summaryBtn = await screen.findByRole("button", {
      name: /Pending changes \(1\)/i,
    });
    fireEvent.click(summaryBtn);

    expect(screen.getByText(/Est\. load change \+95/i)).toBeTruthy();
    expect(screen.getByText(/Next week TSB -18\.3/i)).toBeTruthy();
    expect(
      screen.getByText(/Weekly load jumps \+38% \(week of 2026-12-14\)/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/Projected TSB drops to -27\.4 \(2026-12-18\)/i),
    ).toBeTruthy();

    // Soft guardrail MUST NOT disable confirm button
    const confirmBtn = screen.getByRole("button", { name: /Confirm changes/i });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);
  });

  it("renders expanded list as an out-of-flow opaque floating popover and dismisses on outside click or Escape", async () => {
    mocks.fetchPendingEntityProposals.mockResolvedValue(SAMPLE_PROPOSALS);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);

    const { container } = renderBar(undefined, "page", "start");

    const summaryBtn = await screen.findByRole("button", {
      name: /Pending changes \(3\)/i,
    });
    expect(summaryBtn).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector("[data-coach-pending-popover]")).toBeNull();

    const anchorBar = container.querySelector("[data-coach-pending-anchor]");
    expect(anchorBar?.className).toContain("bg-surface");
    expect(anchorBar?.className).not.toContain("bg-muted/70");

    fireEvent.click(summaryBtn);
    expect(summaryBtn).toHaveAttribute("aria-expanded", "true");

    const popover = container.querySelector("[data-coach-pending-popover]");
    expect(popover).not.toBeNull();
    expect(popover?.className).toContain("absolute");
    expect(popover?.className).toContain("bottom-full");
    expect(popover?.className).toContain("bg-popover");
    expect(popover?.className).toContain("overflow-hidden");
    expect(popover?.className).toContain("max-h-[min(42dvh,360px)]");

    const scrollViewport = container.querySelector("[data-coach-change-scroll]");
    expect(scrollViewport).not.toBeNull();
    expect(popover?.contains(scrollViewport)).toBe(true);

    // Clicking inside the popover does not collapse it
    fireEvent.mouseDown(scrollViewport!);
    expect(container.querySelector("[data-coach-pending-popover]")).not.toBeNull();

    // Clicking outside collapses it
    fireEvent.mouseDown(document.body);
    expect(container.querySelector("[data-coach-pending-popover]")).toBeNull();
    expect(summaryBtn).toHaveAttribute("aria-expanded", "false");

    // Re-open and press Escape to collapse
    fireEvent.click(summaryBtn);
    expect(container.querySelector("[data-coach-pending-popover]")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(container.querySelector("[data-coach-pending-popover]")).toBeNull();
  });

  it("keeps the floating popover mounted while a Tier 2 proposal Dialog portal is open", async () => {
    mocks.fetchPendingEntityProposals.mockResolvedValue(SAMPLE_PROPOSALS);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);

    const { container } = renderBar(undefined, "page", "footer");

    const summaryBtn = await screen.findByRole("button", {
      name: /Pending changes \(3\)/i,
    });
    fireEvent.click(summaryBtn);

    // Clicking a proposal row in page mode opens its Tier 2 Radix Dialog portal
    fireEvent.click(
      screen.getByRole("button", {
        name: /^Update 2026-12-22/i,
      }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeTruthy();

    // Interacting with the portaled dialog or pressing Escape while dialog is open
    // must NOT prematurely collapse/unmount the pending popover.
    fireEvent.mouseDown(dialog);
    expect(container.querySelector("[data-coach-pending-popover]")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(container.querySelector("[data-coach-pending-popover]")).not.toBeNull();
  });

  it("renders localized Chinese group headers (no English Memory) and supports activity_plan_link / unlink preview opening split activity panel in /ai-coach", async () => {
    const proposals: CoachPendingEntityProposal[] = [
      ...SAMPLE_PROPOSALS,
      {
        id: "prop-act-link-1",
        category: "activities",
        decisionType: "ENTITY_ACTIVITY_PLAN_LINK",
        state: "PROPOSED",
        summary: "关联 阈值巡航间歇 3×10min → 2026-12-08 计划课表",
        payload: {
          kind: "activity_plan_link",
          hashId: "act-tempo-1",
          workoutId: "wk-1",
          planId: "plan-1",
          activityName: "阈值巡航间歇 3×10min",
          activityDate: "2026-12-08",
          sportType: "RUN",
          workoutName: "计划课表",
          workoutDate: "2026-12-08",
        },
        createdAt: "2026-12-09T10:03:00.000Z",
      },
      {
        id: "prop-act-unlink-1",
        category: "activities",
        decisionType: "ENTITY_ACTIVITY_PLAN_UNLINK",
        state: "PROPOSED",
        summary: "解绑 滨江有氧轻松跑",
        payload: {
          kind: "activity_plan_unlink",
          hashId: "act-easy-2",
          activityName: "滨江有氧轻松跑",
          activityDate: "2026-12-09",
          sportType: "RUN",
          linkedWorkouts: [
            {
              planId: "plan-1",
              workoutId: "wk-2",
              workoutName: "有氧轻松跑 50min",
              workoutDate: "2026-12-09",
            },
          ],
        },
        createdAt: "2026-12-09T10:04:00.000Z",
      },
    ];
    mocks.fetchPendingEntityProposals.mockResolvedValue(proposals);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);

    const openActivity = vi.fn();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachConversationVariantContext.Provider value="page">
            <CoachActivityPreviewContext.Provider value={openActivity}>
              <CoachPendingChangesBar enabled placementVariant="footer" />
            </CoachActivityPreviewContext.Provider>
          </CoachConversationVariantContext.Provider>
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const summaryBtn = await screen.findByRole("button", {
      name: /待确认变更 \(5\)/,
    });
    fireEvent.click(summaryBtn);

    // Localized Chinese group titles — memory group is no longer shown in confirmation bar
    expect(screen.getByText("日历状态 (1)")).toBeTruthy();
    expect(screen.getByText("体能指标 (1)")).toBeTruthy();
    expect(screen.getByText("赛事 (1)")).toBeTruthy();
    expect(screen.queryByText(/记忆 \(/)).toBeNull();
    expect(screen.queryByText(/Memory/i)).toBeNull();
    expect(screen.getByText("活动 (2)")).toBeTruthy();

    // Open activity_plan_link proposal dialog and click "查看活动详情" -> opens split preview
    fireEvent.click(
      screen.getByRole("button", { name: /^关联 阈值巡航间歇 3×10min/ }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeTruthy();
    const viewActivityBtn = screen.getByRole("button", {
      name: /查看活动详情/,
    });
    fireEvent.click(viewActivityBtn);
    expect(openActivity).toHaveBeenCalledWith(
      { kind: "activity_detail", hashId: "act-tempo-1", section: "overview" },
      "阈值巡航间歇 3×10min",
    );
  });

  it("classifies 409 confirm errors accurately and never loops with misleading 'draft changed' toast", async () => {
    const makeDraft = (revision = 32) => ({
      id: "draft-conflict-1",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "READY" as const,
      revision,
      review: {
        adjustmentId: "draft-conflict-1",
        versionId: "ver-1",
        revision,
      },
      updatedAt: "2026-12-12T03:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Recovery Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
          summary: { durationSeconds: 2100 },
        },
      },
      afterWorkouts: {
        "wk-1": {
          id: "wk-1",
          name: "Recovery Run",
          sportType: "RUN",
          scheduledDate: "2026-12-15",
          summary: { durationSeconds: 2100 },
        },
      },
    });

    const cases: Array<{
      label: string;
      error: ApiFetchError;
      expectedToast: string;
    }> = [
      {
        label: "CALENDAR_DRAFT_CHANGED",
        error: new ApiFetchError("Changed", 409, "CALENDAR_DRAFT_CHANGED"),
        expectedToast:
          "The draft changed elsewhere. The latest version has been loaded.",
      },
      {
        label: "CALENDAR_DRAFT_REVIEW_REQUIRED",
        error: new ApiFetchError(
          "Review required",
          409,
          "CALENDAR_DRAFT_REVIEW_REQUIRED",
        ),
        expectedToast:
          "This draft has not been reviewed yet. Re-review or discard it before confirming.",
      },
      {
        label: "CALENDAR_PLAN_CHANGED",
        error: new ApiFetchError("Plan changed", 409, "CALENDAR_PLAN_CHANGED"),
        expectedToast:
          "The published schedule changed after this draft was prepared. Discard this draft or ask the coach to re-adjust.",
      },
      {
        label: "legacy PLAN_PROPOSAL_CONFLICT 10018",
        error: new ApiFetchError("Plan changed", 409, "10018"),
        expectedToast:
          "The published schedule changed after this draft was prepared. Discard this draft or ask the coach to re-adjust.",
      },
      {
        label: "CALENDAR_COACH_REVIEW_INCOMPLETE",
        error: new ApiFetchError(
          "Coach review running",
          409,
          "CALENDAR_COACH_REVIEW_INCOMPLETE",
        ),
        expectedToast:
          "Wait for the coach assessment to finish before confirming.",
      },
      {
        label: "unclassified 409 without errorCode",
        error: new ApiFetchError("Conflict", 409),
        expectedToast:
          "The draft could not be updated. Your saved changes are retained.",
      },
    ];

    for (const testCase of cases) {
      cleanup();
      vi.clearAllMocks();
      const draft = makeDraft(32);
      mocks.fetchPendingEntityProposals.mockResolvedValue([]);
      mocks.listCalendarWorkingDrafts.mockResolvedValue([
        {
          id: draft.id,
          planId: draft.planId,
          title: draft.title,
          stage: draft.stage,
          revision: draft.revision,
          updatedAt: draft.updatedAt,
        },
      ]);
      mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
      mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(testCase.error);

      renderBar();
      const confirmBtn = await screen.findByRole("button", {
        name: /Confirm changes/i,
      });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(testCase.expectedToast);
      });
    }
  });

  it("opens the conflict review dialog on 409 CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED and confirms with fresh token", async () => {
    const freshToken = "b".repeat(64);
    const draft = {
      id: "draft-date-conflict",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 12,
      review: {
        adjustmentId: "draft-date-conflict",
        versionId: "ver-12",
        revision: 12,
      },
      updatedAt: "2026-12-12T03:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Recovery Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
          summary: { durationSeconds: 2100 },
        },
      },
    };
    const freshCalendarContext = {
      markers: [],
      competitions: [],
      conflicts: [{ date: "2026-12-15", kind: "REST" as const, title: "Rest" }],
      confirmationToken: freshToken,
    };

    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
    mocks.writeCalendarWorkingDraft
      .mockRejectedValueOnce(
        new ApiFetchError(
          "Conflict",
          409,
          "CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED",
          { calendarContext: freshCalendarContext },
        ),
      )
      .mockResolvedValueOnce({
        ...draft,
        stage: "APPLIED",
        revision: 13,
      });

    renderBar();
    const confirmBtn = await screen.findByRole("button", {
      name: /Confirm changes/i,
    });
    fireEvent.click(confirmBtn);

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("2026-12-15");
    expect(toast.error).not.toHaveBeenCalled();

    const confirmAnywayBtn = screen.getByRole("button", {
      name: /Accept conflicts and confirm/i,
    });
    fireEvent.click(confirmAnywayBtn);

    await waitFor(() => {
      expect(mocks.writeCalendarWorkingDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({
          id: "draft-date-conflict",
          revision: 12,
          calendarContext: freshCalendarContext,
        }),
        "confirm",
        undefined,
        undefined,
        freshToken,
      );
    });
  });

  it("disables confirmation when draft.review.revision does not match draft.revision", async () => {
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: "draft-stale-review",
        planId: "plan-1",
        title: "Primary Plan",
        stage: "READY",
        revision: 32,
        updatedAt: "2026-12-12T03:00:00.000Z",
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue({
      id: "draft-stale-review",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "READY",
      revision: 32,
      review: {
        adjustmentId: "draft-stale-review",
        versionId: "ver-31",
        revision: 31,
      },
      updatedAt: "2026-12-12T03:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Recovery Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    });

    renderBar();
    const confirmBtn = (await screen.findByRole("button", {
      name: /Confirm changes/i,
    })) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
  });

  it("applies consistent inset padding and scroll utilities directly on the expanded popover in embedded and footer variants", async () => {
    for (const placementVariant of ["embedded", "footer", "start"] as const) {
      cleanup();
      vi.clearAllMocks();
      mocks.fetchPendingEntityProposals.mockResolvedValue(SAMPLE_PROPOSALS);
      mocks.listCalendarWorkingDrafts.mockResolvedValue([]);

      const { container } = renderBar(
        undefined,
        placementVariant === "embedded" ? "embedded" : "page",
        placementVariant,
      );

      const summaryBtn = await screen.findByRole("button", {
        name: /Pending changes \(3\)/i,
      });
      fireEvent.click(summaryBtn);

      const popover = container.querySelector("[data-coach-pending-popover]");
      expect(popover).not.toBeNull();
      expect(popover?.className).toContain("py-2");
      expect(popover?.className).toContain("mb-2");

      const scrollViewport = container.querySelector("[data-coach-change-scroll]");
      expect(scrollViewport).not.toBeNull();
      expect(scrollViewport?.className).toContain("min-h-0");
      expect(scrollViewport?.className).toContain("flex-1");
      expect(scrollViewport?.className).toContain("overflow-y-auto");
      expect(scrollViewport?.className).toContain("overscroll-contain");
      expect(scrollViewport?.className).toContain("px-3");
      expect(scrollViewport?.className).toContain("py-1");
    }
  });

  it("completes mixed draft + entity proposal writes immediately without blocking on slow invalidateAfterPlanMutation", async () => {
    const draft = {
      id: "draft-mixed-1",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 5,
      review: {
        adjustmentId: "draft-mixed-1",
        versionId: "ver-5",
        revision: 5,
      },
      updatedAt: "2026-12-12T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Tempo Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
          summary: { durationSeconds: 2700 },
        },
      },
    };

    mocks.listCalendarWorkingDrafts
      .mockResolvedValueOnce([
        {
          id: draft.id,
          planId: draft.planId,
          title: draft.title,
          stage: draft.stage,
          revision: draft.revision,
          updatedAt: draft.updatedAt,
        },
      ])
      .mockResolvedValue([]);
    mocks.getCalendarWorkingDraft.mockResolvedValueOnce(draft).mockResolvedValue(null);
    mocks.fetchPendingEntityProposals
      .mockResolvedValueOnce(SAMPLE_PROPOSALS)
      .mockResolvedValue([]);
    mocks.writeCalendarWorkingDraft.mockResolvedValueOnce({
      ...draft,
      stage: "APPLIED",
      revision: 6,
    });
    mocks.confirmPendingEntityProposals.mockResolvedValueOnce({
      appliedIds: SAMPLE_PROPOSALS.map((p) => p.id),
      failed: [],
    });
    // Simulate a slow derived-query invalidation (e.g. today-suggestion taking >10s)
    // that never resolves during this test.
    mocks.invalidateAfterPlanMutation.mockImplementation(
      () => new Promise(() => {}),
    );

    renderBar();

    const confirmBtn = await screen.findByRole("button", {
      name: /Confirm changes/i,
    });
    fireEvent.click(confirmBtn);

    // Second write API must fire immediately without waiting for invalidateAfterPlanMutation.
    await waitFor(() => {
      expect(mocks.writeCalendarWorkingDraft).toHaveBeenCalledTimes(1);
      expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith(
        SAMPLE_PROPOSALS.map((p) => p.id),
      );
    });

    // Pending bar must clear immediately while background invalidation is still pending.
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /Confirm changes/i }),
      ).toBeNull();
    });

    // Background invalidation is still triggered for the confirmed plan.
    expect(mocks.invalidateAfterPlanMutation).toHaveBeenCalledWith(
      expect.anything(),
      { planId: "plan-1" },
    );
  });

  it("still triggers background invalidation for applied drafts when subsequent entity proposals fail", async () => {
    const draft = {
      id: "draft-partial-1",
      planId: "plan-partial",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 2,
      review: {
        adjustmentId: "draft-partial-1",
        versionId: "ver-2",
        revision: 2,
      },
      updatedAt: "2026-12-12T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Easy Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    };

    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
    mocks.fetchPendingEntityProposals.mockResolvedValue(SAMPLE_PROPOSALS.slice(0, 1));
    mocks.writeCalendarWorkingDraft.mockResolvedValueOnce({
      ...draft,
      stage: "APPLIED",
      revision: 3,
    });
    mocks.confirmPendingEntityProposals.mockRejectedValueOnce(
      new Error("Proposal write failed"),
    );
    mocks.invalidateAfterPlanMutation.mockImplementation(
      () => new Promise(() => {}),
    );

    renderBar();

    const confirmBtn = await screen.findByRole("button", {
      name: /Confirm changes/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringMatching(/1/),
      );
    });
    expect(mocks.invalidateAfterPlanMutation).toHaveBeenCalledWith(
      expect.anything(),
      { planId: "plan-partial" },
    );
  });

  it("distinguishes checking copy from waiting-for-coach copy in both en and zh", async () => {
    const baseDraft = {
      id: "draft-wait-copy",
      planId: "plan-1",
      title: "Primary Plan",
      revision: 8,
      updatedAt: "2026-12-13T00:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Tempo Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    };

    // Case 1: Backend still checking (stage=READY with mismatched review.revision) -> summaryChecking
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: baseDraft.id,
        planId: baseDraft.planId,
        title: baseDraft.title,
        stage: "READY",
        revision: 8,
        updatedAt: baseDraft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue({
      ...baseDraft,
      stage: "READY",
      review: {
        adjustmentId: baseDraft.id,
        versionId: "ver-7",
        revision: 7,
      },
    });

    const clientChecking = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={clientChecking}>
          <CoachPendingChangesBar enabled running />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    expect(
      await screen.findByRole("button", { name: /正在核对变更 \(1\)\.\.\./ }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /确认变更/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    // Case 2: Draft READY with matching revision, waiting for coach assessment -> summaryWaitingCoach
    cleanup();
    mocks.getCalendarWorkingDraft.mockResolvedValue({
      ...baseDraft,
      stage: "READY",
      review: {
        adjustmentId: baseDraft.id,
        versionId: "ver-8",
        revision: 8,
        coaching: { runId: "run-1", attemptId: "att-1" },
        coachAssessmentComplete: false,
      },
    });

    const clientWaitingZh = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={clientWaitingZh}>
          <CoachPendingChangesBar enabled running />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    expect(
      await screen.findByRole("button", {
        name: /等待教练说明完成 \(1\)\.\.\./,
      }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /确认变更/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("triggers a bounded fallback refetch when !running with incomplete coach assessment and clears once confirmable", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stuckDraft = {
      id: "draft-fallback-ok",
      planId: "plan-fallback-ok",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 9,
      review: {
        adjustmentId: "draft-fallback-ok",
        versionId: "ver-9",
        revision: 9,
        coaching: { runId: "run-9", attemptId: "att-9" },
        coachAssessmentComplete: false,
      },
      updatedAt: "2026-12-13T00:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Threshold Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    };

    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: stuckDraft.id,
        planId: stuckDraft.planId,
        title: stuckDraft.title,
        stage: stuckDraft.stage,
        revision: stuckDraft.revision,
        updatedAt: stuckDraft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft
      .mockResolvedValueOnce(stuckDraft)
      .mockResolvedValueOnce({
        ...stuckDraft,
        review: {
          ...stuckDraft.review,
          coachAssessmentComplete: true,
        },
      });

    renderBar();

    // Flush two-stage React Query mount (list drafts -> get working draft -> effect)
    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
    }
    expect(
      screen.getByRole("button", { name: /Waiting for coach to finish \(1\)/i }),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: /Confirm changes/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(1);

    // After 1500ms the bounded fallback refetches and unlocks the confirm button.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("button", { name: /Pending changes \(1\)/i }),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: /Confirm changes/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);

    // Timer must be cleared immediately once confirmable (no further polling).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(2);
  });

  it("stops fallback refetches after 3 retries and never polls indefinitely", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stuckDraft = {
      id: "draft-fallback-cap",
      planId: "plan-fallback-cap",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 10,
      review: {
        adjustmentId: "draft-fallback-cap",
        versionId: "ver-10",
        revision: 10,
        coaching: { runId: "run-10", attemptId: "att-10" },
        coachAssessmentComplete: false,
      },
      updatedAt: "2026-12-13T00:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE" as const,
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Long Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    };

    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: stuckDraft.id,
        planId: stuckDraft.planId,
        title: stuckDraft.title,
        stage: stuckDraft.stage,
        revision: stuckDraft.revision,
        updatedAt: stuckDraft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(stuckDraft);

    const { unmount } = renderBar();

    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
    }
    expect(
      screen.getByRole("button", { name: /Waiting for coach to finish \(1\)/i }),
    ).toBeTruthy();
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(1);

    // Advance through 3 bounded retries (1500ms x 3)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(4);

    // Advancing far beyond the cap must NOT schedule any more requests.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(mocks.getCalendarWorkingDraft).toHaveBeenCalledTimes(4);

    unmount();
  });

  it("blocks confirmation and reopens details when draft revision drifts during conflict token refresh (A-P1-2 / R4)", async () => {
    const reviewedDraft = {
      id: "draft-r4-1",
      planId: "plan-r4",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 5,
      review: {
        adjustmentId: "draft-r4-1",
        versionId: "ver-5",
        revision: 5,
      },
      updatedAt: "2026-12-14T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "ADD" as const,
          candidateKey: "cand-18",
          targetDate: "2026-12-18",
          workout: {
            sportType: "RUN",
            name: "Threshold Run",
            definition: {
              kind: "ENDURANCE" as const,
              version: 1 as const,
              source: "TEXT" as const,
              text: "30m tempo",
            },
          },
        },
      ],
      workouts: {},
      afterWorkouts: {
        "cand-18": {
          id: "cand-18",
          name: "Threshold Run",
          sportType: "RUN",
          scheduledDate: "2026-12-18",
        },
      },
      calendarContext: { markers: [], competitions: [], conflicts: [] },
    };
    const mutatedDraft = {
      ...reviewedDraft,
      revision: 7,
      review: {
        adjustmentId: "draft-r4-1",
        versionId: "ver-7",
        revision: 7,
      },
      edits: [
        ...reviewedDraft.edits,
        {
          kind: "DELETE" as const,
          workoutId: "wk-unseen-delete",
          expectedRevision: 2,
        },
      ],
      workouts: {
        "wk-unseen-delete": {
          id: "wk-unseen-delete",
          name: "Long Run To Delete",
          sportType: "RUN",
          scheduledDate: "2026-12-20",
        },
      },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [{ date: "2026-12-18", kind: "INJURED" as const }],
        confirmationToken: "token-for-v7-must-never-be-submitted",
      },
    };
    const injuredMarker: CoachPendingEntityProposal = {
      id: "prop-injured-r4",
      category: "dayMarkers",
      decisionType: "ENTITY_DAY_MARKER_UPDATE",
      state: "PROPOSED",
      summary: "Mark 2026-12-18 as INJURED",
      payload: {
        kind: "day_marker_update",
        dates: ["2026-12-18"],
        type: "INJURED",
        note: "Left knee",
      },
      createdAt: "2026-12-14T08:00:00.000Z",
    };

    mocks.fetchPendingEntityProposals.mockResolvedValue([injuredMarker]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: reviewedDraft.id,
        planId: reviewedDraft.planId,
        title: reviewedDraft.title,
        stage: reviewedDraft.stage,
        revision: reviewedDraft.revision,
        updatedAt: reviewedDraft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft
      .mockResolvedValueOnce(reviewedDraft)
      .mockResolvedValue(mutatedDraft);

    const { container } = renderBar();

    await screen.findByText(/1 conflicts/i);
    fireEvent.click(screen.getByRole("button", { name: /Confirm changes/i }));

    await screen.findByRole("alertdialog");
    fireEvent.click(
      screen.getByRole("button", { name: /Accept conflicts and confirm/i }),
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "The draft changed elsewhere. The latest version has been loaded.",
      );
    });
    expect(mocks.writeCalendarWorkingDraft).not.toHaveBeenCalled();
    expect(mocks.confirmPendingEntityProposals).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(container.querySelector("[data-coach-pending-popover]")).not.toBeNull();
    });
    expect(await screen.findByText(/Long Run To Delete/i)).toBeTruthy();
  });

  it("blocks confirmation when same-revision draft edits fingerprint changes during conflict token refresh (A-P1-2 / R4)", async () => {
    const reviewedDraft = {
      id: "draft-r4-edits",
      planId: "plan-r4-edits",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 5,
      review: {
        adjustmentId: "draft-r4-edits",
        versionId: "ver-5",
        revision: 5,
      },
      updatedAt: "2026-12-14T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "ADD" as const,
          candidateKey: "cand-18",
          targetDate: "2026-12-18",
          workout: {
            sportType: "RUN",
            name: "Easy Run",
            definition: {
              kind: "ENDURANCE" as const,
              version: 1 as const,
              source: "TEXT" as const,
              text: "30m easy",
            },
          },
        },
      ],
      workouts: {},
      afterWorkouts: {
        "cand-18": {
          id: "cand-18",
          name: "Easy Run",
          sportType: "RUN",
          scheduledDate: "2026-12-18",
        },
      },
      calendarContext: { markers: [], competitions: [], conflicts: [] },
    };
    const tamperedSameRevisionDraft = {
      ...reviewedDraft,
      edits: [
        {
          kind: "ADD" as const,
          candidateKey: "cand-18",
          targetDate: "2026-12-18",
          workout: {
            sportType: "RUN",
            name: "Unexpected All-Out Intervals",
            definition: {
              kind: "ENDURANCE" as const,
              version: 1 as const,
              source: "TEXT" as const,
              text: "10x1000m max",
            },
          },
        },
      ],
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [{ date: "2026-12-18", kind: "INJURED" as const }],
        confirmationToken: "token-for-tampered-edits",
      },
    };
    const injuredMarker: CoachPendingEntityProposal = {
      id: "prop-injured-edits",
      category: "dayMarkers",
      decisionType: "ENTITY_DAY_MARKER_UPDATE",
      state: "PROPOSED",
      summary: "Mark 2026-12-18 as INJURED",
      payload: {
        kind: "day_marker_update",
        dates: ["2026-12-18"],
        type: "INJURED",
        note: null,
      },
      createdAt: "2026-12-14T08:00:00.000Z",
    };

    mocks.fetchPendingEntityProposals.mockResolvedValue([injuredMarker]);
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: reviewedDraft.id,
        planId: reviewedDraft.planId,
        title: reviewedDraft.title,
        stage: reviewedDraft.stage,
        revision: reviewedDraft.revision,
        updatedAt: reviewedDraft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft
      .mockResolvedValueOnce(reviewedDraft)
      .mockResolvedValue(tamperedSameRevisionDraft);

    renderBar();

    await screen.findByText(/1 conflicts/i);
    fireEvent.click(screen.getByRole("button", { name: /Confirm changes/i }));
    await screen.findByRole("alertdialog");
    fireEvent.click(
      screen.getByRole("button", { name: /Accept conflicts and confirm/i }),
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "The draft changed elsewhere. The latest version has been loaded.",
      );
    });
    expect(mocks.writeCalendarWorkingDraft).not.toHaveBeenCalled();
    expect(mocks.confirmPendingEntityProposals).not.toHaveBeenCalled();
  });

  it("proceeds with refreshed conflict confirmation token when id, revision, edits, and conflicts match exactly", async () => {
    const reviewedDraft = {
      id: "draft-r4-ok",
      planId: "plan-r4-ok",
      title: "Primary Plan",
      stage: "READY" as const,
      revision: 5,
      review: {
        adjustmentId: "draft-r4-ok",
        versionId: "ver-5",
        revision: 5,
      },
      updatedAt: "2026-12-14T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "ADD" as const,
          candidateKey: "cand-18",
          targetDate: "2026-12-18",
          workout: {
            sportType: "RUN",
            name: "Threshold Run",
            definition: {
              kind: "ENDURANCE" as const,
              version: 1 as const,
              source: "TEXT" as const,
              text: "30m tempo",
            },
          },
        },
      ],
      workouts: {},
      afterWorkouts: {
        "cand-18": {
          id: "cand-18",
          name: "Threshold Run",
          sportType: "RUN",
          scheduledDate: "2026-12-18",
        },
      },
      calendarContext: { markers: [], competitions: [], conflicts: [] },
    };
    const refreshedSameDraft = {
      ...reviewedDraft,
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [{ date: "2026-12-18", kind: "INJURED" as const }],
        confirmationToken: "valid-token-for-v5",
      },
    };
    const injuredMarker: CoachPendingEntityProposal = {
      id: "prop-injured-ok",
      category: "dayMarkers",
      decisionType: "ENTITY_DAY_MARKER_UPDATE",
      state: "PROPOSED",
      summary: "Mark 2026-12-18 as INJURED",
      payload: {
        kind: "day_marker_update",
        dates: ["2026-12-18"],
        type: "INJURED",
        note: null,
      },
      createdAt: "2026-12-14T08:00:00.000Z",
    };

    mocks.fetchPendingEntityProposals
      .mockResolvedValueOnce([injuredMarker])
      .mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts
      .mockResolvedValueOnce([
        {
          id: reviewedDraft.id,
          planId: reviewedDraft.planId,
          title: reviewedDraft.title,
          stage: reviewedDraft.stage,
          revision: reviewedDraft.revision,
          updatedAt: reviewedDraft.updatedAt,
        },
      ])
      .mockResolvedValue([]);
    mocks.getCalendarWorkingDraft
      .mockResolvedValueOnce(reviewedDraft)
      .mockResolvedValueOnce(refreshedSameDraft)
      .mockResolvedValue(null);
    mocks.writeCalendarWorkingDraft.mockResolvedValueOnce({
      ...refreshedSameDraft,
      stage: "APPLIED",
      revision: 6,
    });
    mocks.confirmPendingEntityProposals.mockResolvedValueOnce({
      appliedIds: [injuredMarker.id],
      failed: [],
    });

    renderBar();

    await screen.findByText(/1 conflicts/i);
    fireEvent.click(screen.getByRole("button", { name: /Confirm changes/i }));
    await screen.findByRole("alertdialog");
    fireEvent.click(
      screen.getByRole("button", { name: /Accept conflicts and confirm/i }),
    );

    await waitFor(() => {
      expect(mocks.writeCalendarWorkingDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "draft-r4-ok",
          revision: 5,
        }),
        "confirm",
        undefined,
        undefined,
        "valid-token-for-v5",
        [injuredMarker.id],
      );
      expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith([
        injuredMarker.id,
      ]);
    });
  });

  it("auto-recovers a legacy EDITING draft to READY so the bar never stays stuck on Checking changes (Item 267)", async () => {
    const stuckEditingDraft: CalendarWorkingDraft = {
      id: "draft-stuck-editing",
      planId: "plan-1",
      title: "Primary Plan",
      revision: 2,
      stage: "EDITING",
      edits: [
        {
          kind: "UPDATE",
          intent: "MOVE",
          workoutId: "wk-easy-40",
          expectedRevision: 1,
          targetDate: "2026-12-14",
        },
      ],
      workouts: {
        "wk-easy-40": {
          id: "wk-easy-40",
          name: "轻松跑 40 分钟",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
          revision: 1,
        },
      },
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-14T09:34:22.479Z",
    };

    const reviewedReadyDraft: CalendarWorkingDraft = {
      ...stuckEditingDraft,
      revision: 4,
      stage: "READY",
      review: {
        adjustmentId: stuckEditingDraft.id,
        versionId: "ver-4",
        revision: 4,
      },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [],
        confirmationToken: "f".repeat(64),
      },
    };

    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.listCalendarWorkingDrafts
      .mockResolvedValueOnce([
        {
          id: stuckEditingDraft.id,
          planId: stuckEditingDraft.planId,
          title: stuckEditingDraft.title,
          stage: "EDITING",
          revision: 2,
          updatedAt: stuckEditingDraft.updatedAt,
        },
      ])
      .mockResolvedValue([
        {
          id: reviewedReadyDraft.id,
          planId: reviewedReadyDraft.planId,
          title: reviewedReadyDraft.title,
          stage: "READY",
          revision: 4,
          updatedAt: reviewedReadyDraft.updatedAt,
        },
      ]);
    mocks.getCalendarWorkingDraft
      .mockResolvedValueOnce(stuckEditingDraft)
      .mockResolvedValue(reviewedReadyDraft);
    mocks.writeCalendarWorkingDraft.mockResolvedValueOnce(reviewedReadyDraft);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachPendingChangesBar enabled running={false} />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    await waitFor(() => {
      expect(mocks.writeCalendarWorkingDraft).toHaveBeenCalledTimes(1);
      expect(mocks.writeCalendarWorkingDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "draft-stuck-editing",
          revision: 2,
          stage: "EDITING",
        }),
        "review",
      );
    });

    expect(
      await screen.findByRole("button", { name: /待确认变更 \(1\)/ }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /^确认变更$/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("Item 273: surfaces 422 PLAN_SCHEDULE_INVALID issue copy or localized server message on confirm instead of generic failed toast", async () => {
    const readyDraft: CalendarWorkingDraft = {
      id: "draft-schedule-invalid",
      planId: "plan-1",
      title: "Base Plan",
      revision: 3,
      stage: "READY",
      edits: [
        {
          kind: "ADD",
          candidateKey: "cand-1",
          targetDate: "2099-12-20",
          workout: {
            sportType: "RUN",
            name: "Easy Run",
            definition: {
              kind: "FREEFORM",
              version: 1,
              source: "STRUCTURE",
              structure: {
                kind: "FREEFORM",
                version: 1,
                text: "Easy 40m",
                durationSeconds: 2400,
              },
            },
          },
        },
      ],
      workouts: {},
      afterWorkouts: {
        "cand-1": {
          id: "cand-1",
          name: "Easy Run",
          sportType: "RUN",
          scheduledDate: "2099-12-20",
          summary: { durationSeconds: 2400 },
        },
      },
      progress: { completed: 1, total: 1 },
      review: {
        adjustmentId: "draft-schedule-invalid",
        versionId: "ver-3",
        revision: 3,
      },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [],
      },
      updatedAt: "2099-12-14T10:00:00.000Z",
    };

    const cases: Array<{
      name: string;
      error: ApiFetchError;
      expectedToast: string;
    }> = [
      {
        name: "mapped issue code",
        error: new ApiFetchError(
          "请检查计划排期，调整有冲突的课次。",
          422,
          "PLAN_SCHEDULE_INVALID",
          { issues: [{ code: "FIXED_REST_DAY", date: "2099-12-20" }] },
        ),
        expectedToast: zhMessages.CalendarMove.workingDraft.issues.FIXED_REST_DAY,
      },
      {
        name: "server localized message without mapped issue",
        error: new ApiFetchError(
          "请检查计划排期，调整有冲突的课次。",
          422,
          "PLAN_SCHEDULE_INVALID",
          null,
        ),
        expectedToast: "请检查计划排期，调整有冲突的课次。",
      },
      {
        name: "raw machine message fallback",
        error: new ApiFetchError(
          "PLAN_SCHEDULE_INVALID: UNKNOWN_RULE@2099-12-20",
          422,
          "PLAN_SCHEDULE_INVALID",
          { issues: [{ code: "UNKNOWN_RULE", date: "2099-12-20" }] },
        ),
        expectedToast: zhMessages.CalendarMove.workingDraft.scheduleInvalid,
      },
    ];

    for (const testCase of cases) {
      vi.clearAllMocks();
      mocks.fetchPendingEntityProposals.mockResolvedValue([]);
      mocks.listCalendarWorkingDrafts.mockResolvedValue([
        {
          id: readyDraft.id,
          planId: readyDraft.planId,
          title: readyDraft.title,
          stage: "READY",
          revision: readyDraft.revision,
          updatedAt: readyDraft.updatedAt,
        },
      ]);
      mocks.getCalendarWorkingDraft.mockResolvedValue(readyDraft);
      mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(testCase.error);

      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const rendered = render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <QueryClientProvider client={client}>
            <CoachPendingChangesBar enabled running={false} />
          </QueryClientProvider>
        </NextIntlClientProvider>,
      );

      const confirmButton = await screen.findByRole("button", {
        name: /^确认变更$/,
      });
      fireEvent.click(confirmButton);

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(testCase.expectedToast);
      });
      expect(toast.error).not.toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.failed,
      );
      rendered.unmount();
    }
  });

  it.each([
    {
      name: "latest v2 follow-up failed with AI_ACCESS_REQUIRED",
      assistantMessage: {
        id: "assistant-failed-access",
        role: "assistant",
        metadata: {
          schemaVersion: 2,
          runId: "run-2",
          attemptId: "att-2",
        },
        parts: [
          {
            type: "data-coach-run",
            data: {
              runId: "run-2",
              attemptId: "att-2",
              messageId: "assistant-failed-access",
              revision: 1,
              status: "failed",
              startedAt: "2026-12-11T15:40:49.000Z",
              previousExecutionMs: 0,
              executionMs: 84,
            },
          },
          {
            type: "data-coach-turn-error",
            id: "coach-turn-error",
            data: {
              code: "AI_ACCESS_REQUIRED",
              message: "AI is currently unavailable.",
              recoveryReason: "SETTLE_OUTSTANDING_CREDITS",
            },
          },
        ],
      } as CoachUiMessage,
      expectRetryButton: false,
    },
    {
      name: "latest v2 follow-up was interrupted",
      assistantMessage: {
        id: "assistant-interrupted",
        role: "assistant",
        metadata: {
          schemaVersion: 2,
          runId: "run-3",
          attemptId: "att-3",
        },
        parts: [
          {
            type: "data-coach-run",
            data: {
              runId: "run-3",
              attemptId: "att-3",
              messageId: "assistant-interrupted",
              revision: 1,
              status: "interrupted",
              startedAt: "2026-12-11T15:41:00.000Z",
              previousExecutionMs: 0,
              executionMs: 18_500,
            },
          },
        ],
      } as CoachUiMessage,
      expectRetryButton: true,
    },
    {
      name: "latest follow-up rejected during precheck with turn error and no run snapshot",
      assistantMessage: {
        id: "assistant-precheck-rejected",
        role: "assistant",
        parts: [
          {
            type: "data-coach-turn-error",
            id: "coach-turn-error",
            data: {
              code: "AI_OPERATION_IN_PROGRESS",
              message: "Another AI action is already running.",
            },
          },
        ],
      } as CoachUiMessage,
      expectRetryButton: true,
    },
  ])(
    "warns and requires secondary confirmation before confirming stale pending changes when $name",
    async ({ assistantMessage, expectRetryButton }) => {
      mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
      mocks.getCalendarWorkingDraft.mockResolvedValue(null);
      mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
      mocks.confirmPendingEntityProposals.mockResolvedValue({
        appliedIds: [SAMPLE_PROPOSALS[0].id],
        failed: [],
      });
      const sendMessage = vi.fn().mockResolvedValue(undefined);
      const setMessages = vi.fn();
      const prepareRetry = vi.fn();
      const fakeChat = {
        messages: [
          {
            id: "user-1",
            role: "user",
            parts: [{ type: "text", text: "Add a race on Jan 1" }],
          } as CoachUiMessage,
          assistantMessage,
        ],
        status: "ready",
        error: undefined,
        sendMessage,
        setMessages,
        stop: vi.fn(),
      } as unknown as UseChatHelpers<CoachUiMessage>;

      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <QueryClientProvider client={client}>
            <CoachTurnRetryContext.Provider
              value={{ thinkingEnabled: false, prepareRetry }}
            >
              <CoachChatProvider chat={fakeChat} onStopError={vi.fn()}>
                <CoachPendingChangesBar enabled running={false} />
              </CoachChatProvider>
            </CoachTurnRetryContext.Provider>
          </QueryClientProvider>
        </NextIntlClientProvider>,
      );

      const warning = await screen.findByText(
        zhMessages.CalendarMove.workingDraft.staleFollowupWarning,
      );
      expect(warning).toBeVisible();

      if (expectRetryButton) {
        const retryBtn = screen.getByRole("button", {
          name: zhMessages.CalendarMove.workingDraft.retryLastRequest,
        });
        expect(retryBtn).toBeVisible();
        fireEvent.click(retryBtn);
        await waitFor(() => {
          expect(prepareRetry).toHaveBeenCalledTimes(1);
          expect(sendMessage).toHaveBeenCalledTimes(1);
        });
      } else {
        expect(
          screen.queryByRole("button", {
            name: zhMessages.CalendarMove.workingDraft.retryLastRequest,
          }),
        ).toBeNull();
      }

      // Clicking Confirm opens secondary guard dialog instead of applying immediately.
      fireEvent.click(screen.getByRole("button", { name: /^确认变更$/ }));
      expect(mocks.confirmPendingEntityProposals).not.toHaveBeenCalled();

      const dialog = await screen.findByRole("alertdialog");
      expect(dialog).toHaveTextContent(
        zhMessages.CalendarMove.workingDraft.staleFollowupConfirmTitle,
      );

      // Confirming inside the secondary dialog proceeds to apply existing changes.
      fireEvent.click(
        screen.getByRole("button", {
          name: zhMessages.CalendarMove.workingDraft.confirmExistingChangesAnyway,
        }),
      );
      await waitFor(() => {
        expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith([
          SAMPLE_PROPOSALS[0].id,
        ]);
      });
    },
  );

  it("does not bypass staleConfirmReview when collapsed changes include a destructive proposal and latest turn failed", async () => {
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(null);
    const destructiveProposal: CoachPendingEntityProposal = {
      id: "prop-delete-1",
      category: "activities",
      decisionType: "ENTITY_ACTIVITY_DELETE",
      state: "PROPOSED",
      summary: "Delete morning run",
      payload: {
        kind: "activity_delete",
        hashId: "act-42",
        activityName: "Morning Run",
        sportType: "RUN",
        activityDate: "2026-12-10",
        distanceMeters: 8200,
        durationSeconds: 2700,
      },
      createdAt: "2026-12-10T10:00:00.000Z",
    };
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    mocks.confirmPendingEntityProposals.mockResolvedValue({
      appliedIds: [SAMPLE_PROPOSALS[0].id, destructiveProposal.id],
      failed: [],
    });

    const fakeChat = {
      messages: [
        {
          id: "user-1",
          role: "user",
          parts: [{ type: "text", text: "Keep my morning run instead" }],
        } as CoachUiMessage,
        {
          id: "assistant-failed-collapsed",
          role: "assistant",
          metadata: { schemaVersion: 2, runId: "run-9", attemptId: "att-9" },
          parts: [
            {
              type: "data-coach-run",
              data: {
                runId: "run-9",
                attemptId: "att-9",
                messageId: "assistant-failed-collapsed",
                revision: 1,
                status: "failed",
                startedAt: "2026-12-11T15:40:49.000Z",
                previousExecutionMs: 0,
                executionMs: 84,
              },
            },
          ],
        } as CoachUiMessage,
      ],
      status: "ready",
      error: undefined,
      sendMessage: vi.fn(),
      setMessages: vi.fn(),
      stop: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachChatProvider chat={fakeChat} onStopError={vi.fn()}>
            <CoachPendingChangesBar enabled running={false} />
          </CoachChatProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    // Expand once to record reviewed signature, then collapse.
    const toggleButton = await screen.findByRole("button", {
      name: /待确认变更 \(1\)/,
    });
    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute("aria-expanded", "false");

    // Mutate pending proposals while collapsed to include a destructive proposal.
    mocks.fetchPendingEntityProposals.mockResolvedValue([
      SAMPLE_PROPOSALS[0],
      destructiveProposal,
    ]);
    await act(async () => {
      await client.invalidateQueries({
        queryKey: ["coach-pending-entity-proposals"],
      });
    });
    await screen.findByRole("button", { name: /待确认变更 \(2\)/ });

    // Clicking Confirm directly while collapsed opens staleConfirmReview FIRST without swallowing the click.
    fireEvent.click(screen.getByRole("button", { name: /^确认变更$/ }));
    const staleDialog = await screen.findByRole("alertdialog");
    expect(staleDialog).toHaveAttribute("data-stale-draft-confirm-dialog");
    expect(document.querySelector("[data-destructive-review-dialog]")).toBeNull();
    expect(mocks.confirmPendingEntityProposals).not.toHaveBeenCalled();

    // Confirming stale dialog proceeds to destructiveReview SECOND.
    fireEvent.click(
      screen.getByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.confirmExistingChangesAnyway,
      }),
    );
    const destructiveDialog = await screen.findByRole("alertdialog");
    expect(destructiveDialog).toHaveAttribute("data-destructive-review-dialog");
    expect(mocks.confirmPendingEntityProposals).not.toHaveBeenCalled();

    // Confirming destructive dialog finally applies and emits success toast.
    const toastSuccessSpy = vi.spyOn(toast, "success");
    fireEvent.click(
      screen.getByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.confirmDestructive,
      }),
    );
    await waitFor(() => {
      expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith([
        SAMPLE_PROPOSALS[0].id,
        destructiveProposal.id,
      ]);
    });
    expect(toastSuccessSpy).toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.applied,
    );
    toastSuccessSpy.mockRestore();
  });

  it("offers an Ask Coach to fix button on NEEDS_ATTENTION drafts and sends concrete issue messages", async () => {
    const blockedDraft: CalendarWorkingDraft = {
      id: "draft-blocked",
      planId: "plan-1",
      title: "Primary Plan",
      stage: "NEEDS_ATTENTION",
      revision: 4,
      updatedAt: "2026-12-10T10:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": { id: "wk-1", name: "Easy Run", scheduledDate: "2026-12-14", revision: 1 },
      },
      issues: [
        {
          code: "CUSTOM_CONFLICT_DETAIL",
          date: "2026-12-15",
          message: "Target workout revision changed concurrently",
        },
      ],
    };
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: blockedDraft.id,
        planId: blockedDraft.planId,
        title: blockedDraft.title,
        stage: blockedDraft.stage,
        revision: blockedDraft.revision,
        changeCount: 1,
        updatedAt: blockedDraft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(blockedDraft);
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);

    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const fakeChat = {
      messages: [],
      status: "ready",
      error: undefined,
      sendMessage,
      setMessages: vi.fn(),
      stop: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachChatProvider chat={fakeChat} onStopError={vi.fn()}>
            <CoachPendingChangesBar enabled running={false} />
          </CoachChatProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const fixButton = await screen.findByRole("button", {
      name: zhMessages.CalendarMove.workingDraft.reassess,
    });
    expect(fixButton).toHaveAttribute("data-pending-action", "ask-coach-fix");

    // Expand to verify concrete backend message renders instead of generic fallback
    fireEvent.click(
      screen.getByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.summaryBlocked,
      }),
    );
    expect(
      await screen.findByText(/Target workout revision changed concurrently/),
    ).toBeInTheDocument();

    fireEvent.click(fixButton);
    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(JSON.stringify(sendMessage.mock.calls[0][0])).toContain(
      "Target workout revision changed concurrently",
    );
  });

  it("filters legacy memory proposals out of CoachPendingChangesBar and never submits them", async () => {
    const legacyMemoryProposal: CoachPendingEntityProposal = {
      id: "prop-legacy-memory-1",
      category: "memory",
      decisionType: "ENTITY_ATHLETE_MEMORY_UPDATE",
      state: "PROPOSED",
      summary: "Legacy memory update",
      payload: {
        kind: "athlete_memory_update",
        operation: "UPDATE",
        summary: "Legacy memory update",
        section: "Current goals",
        expectedDocumentVersion: 4,
        beforeMarkdown: "# Athlete",
        afterMarkdown: "# Athlete\n- Sub-90 half",
        addedLines: ["- Sub-90 half"],
        removedLines: [],
      },
      createdAt: "2026-12-09T10:01:00.000Z",
    };

    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([
      SAMPLE_PROPOSALS[0],
      legacyMemoryProposal,
    ]);
    mocks.confirmPendingEntityProposals.mockResolvedValue({
      appliedIds: [SAMPLE_PROPOSALS[0].id],
      failed: [],
    });

    renderBar();

    const summaryBtn = await screen.findByRole("button", {
      name: /Pending changes \(1\)/i,
    });
    fireEvent.click(summaryBtn);

    expect(screen.queryByText(/Memory/i)).toBeNull();
    expect(screen.queryByText(/Legacy memory update/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Confirm changes/i }));
    await waitFor(() => {
      expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith([
        SAMPLE_PROPOSALS[0].id,
      ]);
    });
  });

  it.each([
    {
      code: "VERSION_CONFLICT",
      category: "competitions" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalVersionConflict,
    },
    {
      code: "ALREADY_APPLIED",
      category: "metrics" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalAlreadyApplied,
    },
    {
      code: "ALREADY_REJECTED",
      category: "dayMarkers" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalAlreadyRejected,
    },
    {
      code: "ALREADY_SUPERSEDED",
      category: "metrics" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalAlreadySuperseded,
    },
    {
      code: "TARGET_WORKOUT_CONFLICT",
      category: "activities" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalTargetWorkoutConflict,
    },
    {
      code: "NOT_FOUND",
      category: "competitions" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalNotFound,
    },
    {
      code: "APPLY_FAILED",
      category: "competitions" as const,
      expectedToast: zhMessages.CalendarMove.workingDraft.proposalApplyFailed,
    },
  ])(
    "preserves structured entity proposal error code $code without misreporting CalendarMove.workingDraft.failed",
    async ({ code, category, expectedToast }) => {
      mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
      mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
      mocks.confirmPendingEntityProposals.mockResolvedValue({
        appliedIds: [],
        results: [
          {
            id: SAMPLE_PROPOSALS[0].id,
            category,
            status: code === "VERSION_CONFLICT" ? "CONFLICT" : "FAILED",
            code,
            message: `Server error ${code}`,
          },
        ],
        failed: [
          {
            id: SAMPLE_PROPOSALS[0].id,
            category,
            code,
            message: `Server error ${code}`,
          },
        ],
      });

      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <QueryClientProvider client={client}>
            <CoachPendingChangesBar enabled />
          </QueryClientProvider>
        </NextIntlClientProvider>,
      );

      const confirmBtn = await screen.findByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.confirmChanges,
      });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(expectedToast);
      });
      expect(toast.error).not.toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.failed,
      );
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["coach-pending-entity-proposals"],
      });
    },
  );

  it("reports proposalAlreadyRejected instead of workingDraft.failed when withdrawing a proposal returns withdrawn=false", async () => {
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    mocks.withdrawPendingEntityProposal.mockResolvedValue({
      id: SAMPLE_PROPOSALS[0].id,
      withdrawn: false,
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const summaryBtn = await screen.findByRole("button", {
      name: /待确认变更 \(1\)/,
    });
    fireEvent.click(summaryBtn);

    const undoBtn = screen.getByRole("button", {
      name: /撤销这项变更/,
    });
    fireEvent.click(undoBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.proposalAlreadyRejected,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.failed,
    );
  });

  it("classifies mixed batch failure (draft succeeds + entity proposal fails) with completed count, specific proposal reason, and auto-expands popover", async () => {
    const draft: CalendarWorkingDraft = {
      id: "draft-mixed-fail-1",
      planId: "plan-mixed-fail",
      title: "Primary Plan",
      stage: "READY",
      revision: 3,
      review: {
        adjustmentId: "draft-mixed-fail-1",
        versionId: "ver-3",
        revision: 3,
      },
      updatedAt: "2026-12-12T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Tempo Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    };

    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    mocks.writeCalendarWorkingDraft.mockResolvedValueOnce({
      ...draft,
      stage: "APPLIED",
      revision: 4,
    });
    mocks.confirmPendingEntityProposals.mockResolvedValueOnce({
      appliedIds: [],
      failed: [
        {
          id: SAMPLE_PROPOSALS[0].id,
          category: "metrics",
          code: "VERSION_CONFLICT",
          message: "Metric modified concurrently",
        },
      ],
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const confirmBtn = await screen.findByRole("button", {
      name: zhMessages.CalendarMove.workingDraft.confirmChanges,
    });
    expect(container.querySelector("[data-coach-pending-popover]")).toBeNull();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        `${zhMessages.CalendarMove.workingDraft.partiallyApplied.replace("{count}", "1")} ${zhMessages.CalendarMove.workingDraft.proposalVersionConflict}`,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.failed,
    );
    expect(
      container.querySelector("[data-coach-pending-popover]"),
    ).not.toBeNull();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["coach-pending-entity-proposals"],
    });
  });

  it("classifies partial entity proposal failure (1 applied + 1 TARGET_WORKOUT_CONFLICT) with completed count, conflict message, and auto-expands popover", async () => {
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([
      SAMPLE_PROPOSALS[0],
      SAMPLE_PROPOSALS[1],
    ]);
    mocks.confirmPendingEntityProposals.mockResolvedValueOnce({
      appliedIds: [SAMPLE_PROPOSALS[0].id],
      failed: [
        {
          id: SAMPLE_PROPOSALS[1].id,
          category: "activities",
          code: "TARGET_WORKOUT_CONFLICT",
          message: "Target workout already bound",
        },
      ],
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const confirmBtn = await screen.findByRole("button", {
      name: zhMessages.CalendarMove.workingDraft.confirmChanges,
    });
    expect(container.querySelector("[data-coach-pending-popover]")).toBeNull();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        `${zhMessages.CalendarMove.workingDraft.partiallyApplied.replace("{count}", "1")} ${zhMessages.CalendarMove.workingDraft.proposalTargetWorkoutConflict}`,
      );
    });
    expect(
      container.querySelector("[data-coach-pending-popover]"),
    ).not.toBeNull();
  });

  it("expands popover on blocking entity proposal conflict (shouldExpand=true) and picks highest-severity failure across failed[]", async () => {
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([
      SAMPLE_PROPOSALS[0],
      SAMPLE_PROPOSALS[1],
    ]);
    mocks.confirmPendingEntityProposals.mockResolvedValueOnce({
      appliedIds: [],
      failed: [
        {
          id: SAMPLE_PROPOSALS[0].id,
          category: "metrics",
          code: "ALREADY_APPLIED",
          message: "Already applied",
        },
        {
          id: SAMPLE_PROPOSALS[1].id,
          category: "competitions",
          code: "VERSION_CONFLICT",
          message: "Competition changed concurrently",
        },
      ],
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    const confirmBtn = await screen.findByRole("button", {
      name: zhMessages.CalendarMove.workingDraft.confirmChanges,
    });
    expect(container.querySelector("[data-coach-pending-popover]")).toBeNull();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.proposalVersionConflict,
      );
    });
    expect(
      container.querySelector("[data-coach-pending-popover]"),
    ).not.toBeNull();
  });

  it("classifies non-ApiFetchError network/abort failures on pure entity proposal confirm, discard, and withdraw as proposalApplyFailed instead of workingDraft.failed", async () => {
    // 1. Confirm throws TypeError('Failed to fetch')
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    mocks.confirmPendingEntityProposals.mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );

    const client1 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client1}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.confirmChanges,
      }),
    );
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.proposalApplyFailed,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.failed,
    );
    expect(
      container.querySelector("[data-coach-pending-popover]"),
    ).not.toBeNull();

    // 2. Discard throws AbortError
    vi.clearAllMocks();
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    const abortErr = new Error("The operation was aborted");
    abortErr.name = "AbortError";
    mocks.discardPendingEntityProposals.mockRejectedValueOnce(abortErr);

    fireEvent.click(
      screen
        .getAllByRole("button", {
          name: zhMessages.CalendarMove.workingDraft.discardShort,
        })
        .at(-1)!,
    );
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.proposalApplyFailed,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.failed,
    );

    // 3. Withdraw throws TypeError('Failed to fetch')
    vi.clearAllMocks();
    mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    mocks.withdrawPendingEntityProposal.mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /撤销这项变更/,
      }),
    );
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.proposalApplyFailed,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.failed,
    );
  });

  it("isolates calendar draft confirm, mixed draft-phase failure, and working draft withdraw from classifyPendingEntityProposalError on NOT_FOUND / VERSION_CONFLICT", async () => {
    const draft: CalendarWorkingDraft = {
      id: "draft-iso-1",
      planId: "plan-iso-1",
      title: "Primary Plan",
      stage: "READY",
      revision: 2,
      review: {
        adjustmentId: "draft-iso-1",
        versionId: "ver-2",
        revision: 2,
      },
      updatedAt: "2026-12-12T08:00:00.000Z",
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-15",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          name: "Easy Run",
          sportType: "RUN",
          scheduledDate: "2026-12-14",
        },
      },
    };

    // Case 1: Pure calendar draft confirm fails with NOT_FOUND -> must stay workingDraft.failed (not proposalNotFound)
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(
      new ApiFetchError("Draft not found", 404, "NOT_FOUND"),
    );

    const client1 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client1}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.confirmChanges,
      }),
    );
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.failed,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.proposalNotFound,
    );

    // Case 2: Mixed batch fails during draft phase with VERSION_CONFLICT -> must stay workingDraft.failed (not proposalVersionConflict)
    cleanup();
    vi.clearAllMocks();
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
    mocks.fetchPendingEntityProposals.mockResolvedValue([SAMPLE_PROPOSALS[0]]);
    mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(
      new ApiFetchError("Version mismatch", 409, "VERSION_CONFLICT"),
    );

    const client2 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client2}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: zhMessages.CalendarMove.workingDraft.confirmChanges,
      }),
    );
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.failed,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.proposalVersionConflict,
    );

    // Case 3: Working draft single-item withdraw fails with VERSION_CONFLICT -> must stay workingDraft.failed (not proposalVersionConflict)
    cleanup();
    vi.clearAllMocks();
    mocks.listCalendarWorkingDrafts.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: draft.updatedAt,
      },
    ]);
    mocks.getCalendarWorkingDraft.mockResolvedValue(draft);
    mocks.fetchPendingEntityProposals.mockResolvedValue([]);
    mocks.writeCalendarWorkingDraft.mockRejectedValueOnce(
      new ApiFetchError("Version mismatch", 409, "VERSION_CONFLICT"),
    );

    const client3 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <QueryClientProvider client={client3}>
          <CoachPendingChangesBar enabled />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: /待确认变更 \(1\)/,
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: /撤销这项变更/,
      }),
    );
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        zhMessages.CalendarMove.workingDraft.failed,
      );
    });
    expect(toast.error).not.toHaveBeenCalledWith(
      zhMessages.CalendarMove.workingDraft.proposalVersionConflict,
    );
  });

  describe("classifyPendingEntityProposalError severity & error.data fallback", () => {
    it("prioritizes blocking conflict over ALREADY_APPLIED across failed[]", () => {
      const classified = classifyPendingEntityProposalError({
        code: "ALREADY_APPLIED",
        failed: [
          { id: "p1", category: "metrics", code: "ALREADY_APPLIED" },
          {
            id: "p2",
            category: "competitions",
            code: "VERSION_CONFLICT",
            message: "Competition updated concurrently",
          },
        ],
      });
      expect(classified).toEqual({
        kind: "version_conflict",
        code: "VERSION_CONFLICT",
        category: "competitions",
        serverMessage: "Competition updated concurrently",
        shouldRefresh: true,
        shouldExpand: true,
      });
    });

    it("prioritizes not_found over already_superseded/already_rejected", () => {
      const classified = classifyPendingEntityProposalError({
        failed: [
          { id: "p1", code: "ALREADY_SUPERSEDED" },
          { id: "p2", code: "NOT_FOUND", message: "Proposal missing" },
        ],
      });
      expect(classified).toEqual({
        kind: "not_found",
        code: "NOT_FOUND",
        category: undefined,
        serverMessage: "Proposal missing",
        shouldRefresh: true,
        shouldExpand: false,
      });
    });

    it("reads code, errorCode, category, and message from error.data as fallback", () => {
      expect(
        classifyPendingEntityProposalError({
          data: {
            code: "VERSION_CONFLICT",
            category: "competitions",
            message: "Stale competition revision",
          },
        }),
      ).toEqual({
        kind: "version_conflict",
        code: "VERSION_CONFLICT",
        category: "competitions",
        serverMessage: "Stale competition revision",
        shouldRefresh: true,
        shouldExpand: true,
      });

      expect(
        classifyPendingEntityProposalError({
          data: {
            errorCode: "TARGET_WORKOUT_CONFLICT",
            message: "Workout already linked",
          },
        }),
      ).toEqual({
        kind: "target_workout_conflict",
        code: "TARGET_WORKOUT_CONFLICT",
        category: "activities",
        serverMessage: "Workout already linked",
        shouldRefresh: true,
        shouldExpand: true,
      });
    });
  });
});
