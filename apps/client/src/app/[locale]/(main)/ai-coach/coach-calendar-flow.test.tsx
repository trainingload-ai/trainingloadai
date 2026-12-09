import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachChatProvider, CoachMessageProvider } from "./coach-chat-provider";
import { COACH_MESSAGE_COMPONENTS } from "./coach-message-renderer";
import { calendarWorkingProjection } from "../calendar/components/calendar-working-draft-model";
import { projectCalendarEdits } from "../calendar/components/calendar-edit-draft";
import {
  independentCalendarEntries,
  pendingDecisionCalendarEntries,
} from "../calendar/components/use-independent-calendar-drafts";
import { coachWorkspaceBridge } from "@/components/coach-panel/coach-workspace-bridge";
import { summarizeCalendarWeek } from "../calendar/components/calendar-week-summary";
import { CoachPendingChangesBar } from "@/components/coach-panel/CoachPendingChangesBar";
import { CoachCourseReviewContext } from "./coach-course-review-context";

const api = vi.hoisted(() => ({
  read: vi.fn(),
  list: vi.fn(),
  write: vi.fn(),
  invalidate: vi.fn(),
  review: vi.fn(),
  confirm: vi.fn(),
  reject: vi.fn(),
  independent: vi.fn(),
  transitionIndependent: vi.fn(),
  reanalyze: vi.fn(),
}));
vi.mock("@/api/calendar-working-draft", () => ({
  getCalendarWorkingDraft: api.read,
  writeCalendarWorkingDraft: api.write,
  beginCalendarWorkingDraft: vi.fn(),
  listCalendarWorkingDrafts: api.list,
}));
vi.mock("@/api/ai-coach", () => ({
  COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY: ["coach-pending-entity-proposals"],
  fetchPendingCourseChanges: async () => (await api.review()).decisions,
  fetchPendingEntityProposals: vi.fn().mockResolvedValue([]),
  confirmPendingEntityProposals: vi.fn().mockResolvedValue({ appliedIds: [], failed: [] }),
  discardPendingEntityProposals: vi.fn().mockResolvedValue({ discardedCount: 0 }),
  withdrawPendingEntityProposal: vi.fn().mockResolvedValue({ withdrawn: true }),
  confirmAndApplyCoachDecision: api.confirm,
  rejectCoachDecision: api.reject,
}));
vi.mock("./cards/CoachDecisionCard", () => ({
  CoachDecisionDraftCard: ({ result }: any) => <div>{result.decisionType}</div>,
}));
vi.mock("@/api/plans", () => ({
  listIndependentWorkoutDrafts: api.independent,
  fetchIndependentWorkoutDraft: api.transitionIndependent,
  confirmCalendarAdjustment: vi.fn(),
}));
vi.mock("./coach-independent-workout-draft", () => ({
  DraftWorkoutPreview: ({ workout }: any) => <p>{workout.name}</p>,
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: api.invalidate,
}));
vi.mock("./coach-assistant-cards", () => ({
  CoachV2AssistantCards: () => null,
}));
vi.mock("./coach-markdown", () => ({ CoachMarkdown: () => null }));
vi.mock("./coach-turn-error-card", () => ({ CoachTurnErrorCard: () => null }));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ setOpen: vi.fn() }),
}));

const course = {
  id: "run",
  planId: "plan",
  name: "有氧轻松跑 45 分钟",
  revision: 4,
  sportType: "RUN",
  status: "PLANNED",
  scheduledDate: "2026-12-09",
  summary: { kind: "ENDURANCE", durationSeconds: 2700 },
  estimatedLoad: 40,
};
let draft: CalendarWorkingDraft;
beforeEach(() => {
  draft = {
    id: "draft",
    planId: "plan",
    title: "训练计划",
    revision: 5,
    stage: "READY",
    edits: [
      {
        kind: "UPDATE",
        intent: "MOVE",
        workoutId: "run",
        targetDate: "2026-12-10",
        expectedRevision: 4,
      },
    ],
    workouts: { run: course },
    progress: { completed: 1, total: 1 },
    updatedAt: new Date().toISOString(),
  } as CalendarWorkingDraft;
  api.read.mockImplementation(async () => structuredClone(draft));
  api.list.mockImplementation(async () => [
    { id: draft.id, planId: draft.planId },
  ]);
  api.review.mockResolvedValue({ decisions: [] });
  api.independent.mockResolvedValue([]);
  api.write.mockImplementation(async () => ({
    ...draft,
    stage: "APPLIED",
    revision: 6,
  }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const chat = {
    status: "ready",
    messages: [
      {
        id: "answer",
        role: "assistant",
        parts: [
          {
            type: "data-coach-activity",
            data: {
              activityId: "move",
              runId: "run",
              kind: "tool",
              status: "completed",
              calendarEdit: {
                planId: "plan",
                title: "训练计划",
                initialDate: "2026-12-09",
              },
            },
          },
        ],
      },
    ],
  };
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachChatProvider chat={chat as any} onStopError={() => {}}>
          <CoachMessageProvider id="answer">
            <COACH_MESSAGE_COMPONENTS.AssistantMessage />
          </CoachMessageProvider>
          <CoachCourseReviewContext.Provider
            value={{ reanalyze: api.reanalyze }}
          >
            <CoachPendingChangesBar />
          </CoachCourseReviewContext.Provider>
        </CoachChatProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("calendar changes delivered in the conversation", () => {
  it("renders a persisted move in compact single-column layout and confirms the displayed revision", async () => {
    mount();
    const toggle = await screen.findByRole("button", {
      name: "待确认变更 (1)",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("有氧轻松跑 45 分钟")).toBeNull();
    fireEvent.click(toggle);
    const moveRow = await screen.findByText("改期");
    const listItem = moveRow.closest("li")!;
    expect(listItem).toHaveAttribute("data-compact-change-variant", "MOVE");
    const times = listItem.querySelectorAll("time");
    expect(times).toHaveLength(2);
    expect(times[0]).toHaveAttribute("datetime", "2026-12-09");
    expect(times[1]).toHaveAttribute("datetime", "2026-12-10");
    expect(listItem).toHaveTextContent("有氧轻松跑 45 分钟");
    expect(listItem).toHaveTextContent("45m");
    // No duplicate status copy or empty placeholder boxes
    expect(screen.queryByText("—")).toBeNull();
    expect(screen.queryByText(/草稿中已有/)).toBeNull();
    expect(api.write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认变更" }));
    await waitFor(() =>
      expect(api.write).toHaveBeenCalledWith(
        expect.objectContaining({ id: "draft", revision: 5 }),
        "confirm",
        undefined,
        undefined,
        undefined,
      ),
    );
    await waitFor(() => expect(api.invalidate).toHaveBeenCalled());
  });

  it("renders all 4 compact states (ADD, DELETE, MOVE, UPDATE) without empty boxes and supports single-item withdraw", async () => {
    const addKey = "a84c14f5-1098-49bf-afeb-15db12c175b3";
    draft = {
      ...draft,
      edits: [
        {
          kind: "ADD",
          candidateKey: addKey,
          targetDate: "2026-12-12",
          workout: {
            sportType: "STRETCHING",
            name: "足底恢复活动",
            definition: {
              kind: "ENDURANCE",
              version: 1,
              source: "TEXT",
              text: "work 15m",
            },
          },
        },
        {
          kind: "DELETE",
          workoutId: "del-run",
          expectedRevision: 2,
        },
        {
          kind: "UPDATE",
          intent: "MOVE",
          workoutId: "run",
          targetDate: "2026-12-10",
          expectedRevision: 4,
        },
        {
          kind: "UPDATE",
          workoutId: "upd-run",
          targetDate: "2026-12-11",
          expectedRevision: 3,
          workout: {
            sportType: "RUN",
            name: "有氧轻松跑",
            definition: {
              kind: "ENDURANCE",
              version: 1,
              source: "TEXT",
              text: "work 40m",
            },
          },
        },
      ],
      workouts: {
        run: course,
        "del-run": {
          ...course,
          id: "del-run",
          name: "节奏跑 45 分钟",
          scheduledDate: "2026-12-10",
        },
        "upd-run": {
          ...course,
          id: "upd-run",
          name: "有氧轻松跑",
          scheduledDate: "2026-12-11",
          summary: { kind: "ENDURANCE", durationSeconds: 3600 },
        },
      },
      afterWorkouts: {
        [addKey]: {
          ...course,
          id: addKey,
          name: "足底恢复活动",
          sportType: "STRETCHING",
          scheduledDate: "2026-12-12",
          summary: { kind: "ENDURANCE", durationSeconds: 900 },
        },
        "upd-run": {
          ...course,
          id: "upd-run",
          name: "有氧轻松跑",
          scheduledDate: "2026-12-11",
          summary: { kind: "ENDURANCE", durationSeconds: 2400 },
        },
      },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [{ date: "2026-12-12", kind: "REST" }],
        confirmationToken: "b".repeat(64),
      },
    } as CalendarWorkingDraft;

    api.write
      .mockResolvedValueOnce({
        ...draft,
        revision: 6,
        stage: "EDITING",
        edits: draft.edits.slice(1),
      })
      .mockResolvedValueOnce({
        ...draft,
        revision: 7,
        stage: "READY",
        edits: draft.edits.slice(1),
      });

    mount();
    const toggle = await screen.findByRole("button", {
      name: /待确认变更 \(4\).*含 1 项冲突/,
    });
    fireEvent.click(toggle);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveAttribute("data-compact-change-variant", "ADD");
    expect(items[0]).toHaveTextContent("新增");
    expect(items[0]).toHaveTextContent("足底恢复活动");
    expect(items[0]).toHaveTextContent("15m");
    expect(items[0]).toHaveTextContent("标记为休息日");

    expect(items[1]).toHaveAttribute("data-compact-change-variant", "DELETE");
    expect(items[1]).toHaveTextContent("删除");
    expect(items[1].querySelector(".line-through")).toHaveTextContent(
      "节奏跑 45 分钟",
    );

    expect(items[2]).toHaveAttribute("data-compact-change-variant", "MOVE");
    expect(items[2]).toHaveTextContent("改期");

    expect(items[3]).toHaveAttribute("data-compact-change-variant", "UPDATE");
    expect(items[3]).toHaveTextContent("调整");
    expect(items[3]).toHaveTextContent("1h → 40m");

    // Zero empty "—" boxes anywhere
    expect(screen.queryByText("—")).toBeNull();

    // Single-item withdraw calls undo then auto-review for remaining edits
    fireEvent.click(
      screen.getByRole("button", { name: "撤销这项变更 · 足底恢复活动" }),
    );
    await waitFor(() =>
      expect(api.write).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ id: "draft", revision: 5 }),
        "undo",
        undefined,
        [addKey],
      ),
    );
    await waitFor(() =>
      expect(api.write).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ id: "draft", revision: 6 }),
        "review",
      ),
    );
  });

  it("keeps unassessed changes visible with checking state without allowing premature confirmation", async () => {
    draft.review = {
      adjustmentId: "adjustment",
      versionId: "version",
      revision: 5,
      coaching: { runId: "run", attemptId: "attempt" },
      coachAssessmentComplete: false,
    };
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "正在核对变更 (1)..." }),
    );
    await screen.findByText("有氧轻松跑 45 分钟");
    expect(screen.getByRole("button", { name: "确认变更" })).toBeDisabled();
    expect(api.write).not.toHaveBeenCalled();
  });

  it("shows blocked state and issues when draft stage is NEEDS_ATTENTION", async () => {
    draft.stage = "NEEDS_ATTENTION";
    draft.issues = [{ code: "DAILY_TIME_BUDGET", date: "2026-12-10" }];
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "变更需调整" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("2026-12-10");
    expect(screen.getByRole("button", { name: "确认变更" })).toBeDisabled();
  });

  it("requires a second confirmation for real calendar conflicts", async () => {
    draft.calendarContext = {
      markers: [],
      competitions: [],
      conflicts: [{ date: "2026-12-10", kind: "REST" }],
      confirmationToken: "a".repeat(64),
    };
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "确认变更" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "2026-12-10 · 休息日",
    );
    expect(api.write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "接受冲突并确认" }));
    await waitFor(() =>
      expect(api.write).toHaveBeenCalledWith(
        expect.objectContaining({ id: "draft" }),
        "confirm",
        undefined,
        undefined,
        "a".repeat(64),
      ),
    );
  });

  it("cancels retained changes without applying them", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "放弃" }));
    await waitFor(() =>
      expect(api.write).toHaveBeenCalledWith(
        expect.objectContaining({ id: "draft" }),
        "discard",
        undefined,
        undefined,
        undefined,
      ),
    );
    expect(api.confirm).not.toHaveBeenCalled();
  });

  it("includes single and batch course additions and updates in the same retained container", async () => {
    api.review.mockResolvedValue({
      decisions: [
        {
          id: "add",
          decisionType: "PLAN_WORKOUT_ADD",
          payload: {},
          branchId: "branch",
          riskTier: "LOW",
        },
        {
          id: "batch",
          decisionType: "PLAN_WORKOUT_BATCH_UPDATE",
          payload: { changes: [{}, {}], presentation: { rows: [] } },
          branchId: "branch",
          riskTier: "LOW",
        },
      ],
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "待确认变更 (4)" }),
    );
    expect(screen.getByText("PLAN_WORKOUT_ADD")).toBeVisible();
    expect(screen.getByText("PLAN_WORKOUT_BATCH_UPDATE")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "确认变更" }));
    await waitFor(() => expect(api.confirm).toHaveBeenCalledTimes(2));
  });
  it("restores pending course proposals even when the new conversation has no calendar draft", async () => {
    api.list.mockResolvedValue([]);
    api.review.mockResolvedValue({
      decisions: [
        {
          id: "add",
          decisionType: "PLAN_WORKOUT_ADD",
          payload: {},
          branchId: "branch",
          riskTier: "LOW",
        },
      ],
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "待确认变更 (1)" }),
    );
    expect(screen.getByText("PLAN_WORKOUT_ADD")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "确认变更" }));
    await waitFor(() =>
      expect(api.confirm).toHaveBeenCalledWith("add", undefined),
    );
    expect(api.write).not.toHaveBeenCalled();
  });
  it("retains stale proposals and requires reassessment before confirming them", async () => {
    api.list.mockResolvedValue([]);
    api.review.mockResolvedValue({
      decisions: [
        {
          id: "stale",
          planId: "plan",
          decisionType: "PLAN_WORKOUT_ADD",
          payload: {},
          needsRebase: true,
        },
      ],
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "待确认变更 (1)" }),
    );
    expect(screen.getByRole("button", { name: "确认变更" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "重新评估" }));
    await waitFor(() =>
      expect(api.reanalyze).toHaveBeenCalledWith(
        expect.objectContaining({ id: "stale" }),
      ),
    );
    expect(api.confirm).not.toHaveBeenCalled();
    expect(api.reject).not.toHaveBeenCalled();
  });
  it("includes independently generated courses in the same confirmation batch without empty boxes", async () => {
    api.independent.mockResolvedValue([
      {
        id: "standalone",
        revision: 3,
        state: "READY",
        workout: {
          name: "独立有氧课",
          scheduledDate: "2026-12-10",
          sportType: "RUN",
        },
      },
    ]);
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "待确认变更 (2)" }),
    );
    expect(screen.getByText("独立有氧课")).toBeVisible();
    expect(screen.queryByText("调整说明")).toBeNull();
    expect(screen.queryByText("—")).toBeNull();
    window.history.replaceState(null, "", "/zh/calendar");
    fireEvent.click(
      screen.getByRole("link", { name: /新增.*独立有氧课.*2026-12-10/ }),
    );
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-10");
    fireEvent.click(screen.getByRole("button", { name: "确认变更" }));
    await waitFor(() =>
      expect(api.transitionIndependent).toHaveBeenCalledWith("standalone", {
        action: "CONFIRM",
        expectedRevision: 3,
        conflictAcknowledgement: undefined,
      }),
    );
  });

  it("projects a new independent course once without an original placeholder or publishing it", () => {
    const preview = {
      ...course,
      id: "independent-draft:new",
      planId: null,
      scheduledDate: "2026-12-10",
      structure: {
        kind: "FREEFORM",
        version: 1,
        text: "Easy",
        durationSeconds: 2700,
      },
    };
    const pending = {
      id: "new",
      revision: 1,
      state: "READY",
      workout: {
        scheduledDate: "2026-12-10",
        sportType: "RUN",
        name: course.name,
        definition: {
          kind: "FREEFORM",
          version: 1,
          source: "STRUCTURE",
          structure: {
            kind: "FREEFORM",
            version: 1,
            text: "Easy",
            durationSeconds: 2700,
          },
        },
      },
      calendarWorkout: preview,
    } as any;
    const schedule = { "2026-12-09": [course as any] };
    const projected = projectCalendarEdits(schedule, {
      batchId: "pending",
      entries: independentCalendarEntries([pending]),
    });
    expect(projected.workoutsByDate["2026-12-10"]).toEqual([preview]);
    expect(projected.marks.get(preview.id)).toMatchObject({
      action: "add",
      side: "after",
    });
    expect([...projected.marks.keys()]).toEqual([preview.id]);
    expect(schedule).toEqual({ "2026-12-09": [course] });
    expect(
      independentCalendarEntries([{ ...pending, state: "APPLIED" }]),
    ).toEqual({});
  });

  it("projects the move without mutating the published schedule or double-counting weekly load", () => {
    const schedule = { "2026-12-09": [course as any] };
    const projected = projectCalendarEdits(
      schedule,
      calendarWorkingProjection(draft)!,
    );
    expect(projected.marks.get("original:run")?.side).toBe("before");
    expect(projected.workoutsByDate["2026-12-10"][0].id).toBe("run");
    expect(schedule["2026-12-09"][0].scheduledDate).toBe("2026-12-09");
    const summary = summarizeCalendarWeek(
      ["2026-12-09", "2026-12-10"],
      {},
      projected.workoutsByDate,
    );
    expect(summary.plannedCount).toBe(1);
    expect(summary.plannedLoad).toBe(40);
    expect(summary.plannedDurationSec).toBe(2700);
  });
});

it("projects retained local updates and deletions on their exact dates", () => {
  const before = { ...course, text: "work 45m" },
    after = { ...before, scheduledDate: "2026-12-10", text: "work 15m" };
  const entries = pendingDecisionCalendarEntries([
    {
      calendarCourseVersions: {
        run: { kind: "UPDATE", before, after },
        removed: { kind: "DELETE", before: { ...before, id: "removed" } },
      },
    },
  ] as any);
  const projection = projectCalendarEdits(
    { "2026-12-09": [before, { ...before, id: "removed" }] } as any,
    { batchId: "legacy", entries },
  );
  expect(
    projection.workoutsByDate["2026-12-09"].map((workout) => workout.id),
  ).toEqual(expect.arrayContaining(["original:run", "original:removed"]));
  expect(projection.workoutsByDate["2026-12-10"][0]).toMatchObject({
    id: "run",
    text: "work 15m",
  });
  expect(projection.marks.get("original:removed")?.action).toBe("delete");
});
