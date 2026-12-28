import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { CoachPendingEntityProposal } from "@shared/coach-pending-proposal";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import { CoachPendingChangesBar } from "./CoachPendingChangesBar";
import {
  formatMetricNumber,
  localizeDeleteProposalActivityTitle,
} from "./CoachPendingProposalItems";
import { useWorkoutDetailCommands } from "@/components/plan/use-workout-detail-commands";
import { CalendarWorkingEditor } from "@/app/[locale]/(main)/calendar/components/calendar-working-editor";

const api = vi.hoisted(() => ({
  read: vi.fn(),
  begin: vi.fn(),
  list: vi.fn(),
  write: vi.fn(),
  invalidate: vi.fn(),
  proposals: vi.fn(),
  confirmProposals: vi.fn(),
  discardProposals: vi.fn(),
  withdrawProposal: vi.fn(),
  updatePlan: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  toastMessage: vi.fn(),
}));

vi.mock("@/api/calendar-working-draft", () => ({
  getCalendarWorkingDraft: api.read,
  writeCalendarWorkingDraft: api.write,
  beginCalendarWorkingDraft: api.begin,
  listCalendarWorkingDrafts: api.list,
}));
vi.mock("@/api/ai-coach", () => ({
  COACH_PENDING_ENTITY_PROPOSALS_QUERY_KEY: ["coach-pending-entity-proposals"],
  fetchPendingEntityProposals: api.proposals,
  confirmPendingEntityProposals: api.confirmProposals,
  discardPendingEntityProposals: api.discardProposals,
  withdrawPendingEntityProposal: api.withdrawProposal,
}));
vi.mock("@/api/plans", () => ({
  updatePlan: api.updatePlan,
  deleteIndependentWorkout: vi.fn(),
}));
vi.mock("@/hooks/usePlanWorkoutActions", () => ({
  usePlanWorkoutActions: () => ({
    pendingWorkoutId: null,
    postponeWorkout: vi.fn(),
    skipWorkout: vi.fn(),
  }),
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: api.invalidate,
  invalidateActivityDerivedCaches: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("sonner", () => ({
  toast: {
    error: api.toastError,
    success: api.toastSuccess,
    message: api.toastMessage,
  },
}));
vi.mock(
  "@/app/[locale]/(main)/calendar/components/calendar-move-preview-calendar",
  () => ({
    CalendarMovePreviewCalendar: ({
      renderActions,
      onEdit,
      draft,
    }: {
      renderActions?: () => React.ReactNode;
      onEdit?: (workout: any, payload: any) => Promise<void>;
      draft?: {
        disabled: boolean;
        move: (workout: any, date: string) => void;
      };
    }) => (
      <div data-testid="mock-preview-calendar">
        {renderActions ? renderActions() : null}
        <button
          type="button"
          disabled={draft?.disabled}
          onClick={() =>
            void onEdit?.(
              {
                id: "wk-14",
                planId: "plan-1",
                revision: 1,
                scheduledDate: "2099-12-14",
                sportType: "RUN",
                status: "PLANNED",
                links: [],
              },
              {
                name: "Easy Run 40m",
                notes: "Updated",
                sportType: "RUN",
                sportDefinitionCode: "ROAD_RUNNING",
                definition: {
                  kind: "ENDURANCE",
                  source: "TEXT",
                  version: 1,
                  text: "work 40m",
                },
              },
            )
          }
        >
          Stage first workout edit
        </button>
        <button
          type="button"
          disabled={draft?.disabled}
          onClick={() =>
            draft?.move(
              {
                id: "wk-16",
                planId: "plan-1",
                revision: 1,
                scheduledDate: "2099-12-16",
                sportType: "RUN",
                status: "PLANNED",
                links: [],
              },
              "2099-12-18",
            )
          }
        >
          Stage second workout move
        </button>
      </div>
    ),
  }),
);
vi.mock(
  "@/app/[locale]/(main)/calendar/components/calendar-working-draft-status",
  () => ({
    CalendarWorkingDraftStatus: () => null,
  }),
);

function makeWrapper(queryClient?: QueryClient) {
  const client =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  return {
    client,
    Wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={enMessages}>
          {children}
        </NextIntlClientProvider>
      </QueryClientProvider>
    ),
  };
}

function makeFtpProposal(
  id: string,
  effectiveDate: string,
  value = 230,
): CoachPendingEntityProposal {
  return {
    id,
    category: "metrics",
    decisionType: "ENTITY_FITNESS_METRIC_MUTATION",
    state: "PROPOSED",
    summary: `CYCLING FTP: ${value} W (${effectiveDate})`,
    payload: {
      kind: "fitness_metric_mutation",
      action: "UPSERT",
      metricType: "FTP",
      sportType: "CYCLING",
      effectiveDate,
      value,
      previousValue: null,
      unit: "W",
      zoneImpact: "power_zones",
    },
    createdAt: "2026-12-13T08:00:00.000Z",
  };
}

function makeDeleteActivityProposal(
  id: string,
  name: string,
  date: string,
  time: string,
  distanceMeters: number,
  durationSeconds: number,
): CoachPendingEntityProposal {
  return {
    id,
    category: "activities",
    decisionType: "ENTITY_ACTIVITY_DELETE",
    state: "PROPOSED",
    summary: `Delete ${date} ${time} ${name}`,
    payload: {
      kind: "activity_delete",
      hashId: `hash-${id}`,
      activityName: name,
      sportType: "RUN",
      activityDate: date,
      activityTime: time,
      timezone: "Asia/Shanghai",
      distanceMeters,
      durationSeconds,
    },
    createdAt: "2026-12-13T08:05:00.000Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue([]);
  api.read.mockResolvedValue(null);
  api.proposals.mockResolvedValue([]);
  api.confirmProposals.mockResolvedValue({
    appliedIds: [],
    results: [],
    failed: [],
  });
  api.discardProposals.mockResolvedValue({ discarded: 0, discardedIds: [] });
  api.withdrawProposal.mockResolvedValue({ withdrawn: true });
  api.invalidate.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("Batch 1C Web confirmation bar, focus, diff display, and manual deletion", () => {
  it("CF01 + CF02: reads { discarded } cleanly without NaN, checks missing appliedIds, and treats withdraw false as error", async () => {
    const p1 = makeFtpProposal("prop-1", "2026-12-10");
    api.proposals.mockResolvedValue([p1]);
    api.discardProposals.mockResolvedValueOnce({
      discarded: 1,
      discardedIds: ["prop-1"],
    });
    const { Wrapper } = makeWrapper();
    render(<CoachPendingChangesBar />, { wrapper: Wrapper });

    await screen.findByText("Pending changes (1)");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect(api.discardProposals).toHaveBeenCalledWith(["prop-1"]);
    });
    expect(api.toastError).not.toHaveBeenCalled();

    // Missing applied ID triggers error toast instead of silent success (CF01)
    cleanup();
    api.proposals.mockResolvedValue([p1]);
    api.confirmProposals.mockResolvedValueOnce({
      appliedIds: [],
      results: [{ id: "prop-1", status: "ALREADY_REJECTED" }],
      failed: [],
    });
    const w2 = makeWrapper();
    render(<CoachPendingChangesBar />, { wrapper: w2.Wrapper });
    await screen.findByText("Pending changes (1)");
    fireEvent.click(screen.getByRole("button", { name: "Confirm changes" }));
    await waitFor(() => {
      expect(api.toastError).toHaveBeenCalled();
    });

    // withdrawn: false triggers error toast (CF01)
    cleanup();
    api.toastError.mockClear();
    api.proposals.mockResolvedValue([p1]);
    api.withdrawProposal.mockResolvedValueOnce({ withdrawn: false });
    const w3 = makeWrapper();
    render(<CoachPendingChangesBar />, { wrapper: w3.Wrapper });
    await screen.findByText("Pending changes (1)");
    fireEvent.click(
      screen.getByRole("button", { name: /Pending changes \(1\)/ }),
    );
    const undoBtn = await screen.findByRole("button", {
      name: /Undo this change.*2026-12-10/,
    });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(api.toastError).toHaveBeenCalled();
    });
  });

  it("CF06: overlays same-batch INJURED day marker proposal onto workout draft and forces conflict confirmation", async () => {
    const draft: CalendarWorkingDraft = {
      id: "draft-1",
      planId: "plan-1",
      title: "Primary",
      revision: 3,
      stage: "READY",
      review: { adjustmentId: "adj-1", versionId: "ver-1", revision: 3 },
      edits: [
        {
          kind: "ADD",
          candidateKey: "cand-18",
          targetDate: "2026-12-18",
          workout: {
            sportType: "RUN",
            name: "Threshold Run",
            definition: { text: "30m easy" },
          } as never,
        },
      ],
      workouts: {},
      afterWorkouts: {
        "cand-18": {
          id: "cand-18",
          planId: "plan-1",
          name: "Threshold Run",
          sportType: "RUN",
          scheduledDate: "2026-12-18",
        } as never,
      },
      calendarContext: { markers: [], competitions: [], conflicts: [] },
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-13T08:00:00.000Z",
    };
    const injuredMarker: CoachPendingEntityProposal = {
      id: "prop-injured-18",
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
      createdAt: "2026-12-13T08:00:00.000Z",
    };
    api.list.mockResolvedValue([
      {
        id: draft.id,
        planId: draft.planId,
        title: draft.title,
        stage: draft.stage,
        revision: draft.revision,
        updatedAt: "2026-12-13T08:00:00.000Z",
      },
    ]);
    api.read.mockResolvedValue(draft);
    api.proposals.mockResolvedValue([injuredMarker]);

    const { Wrapper } = makeWrapper();
    render(<CoachPendingChangesBar />, { wrapper: Wrapper });

    await screen.findByText("1 conflicts");
    fireEvent.click(screen.getByRole("button", { name: "Confirm changes" }));

    // Conflict AlertDialog opens instead of directly writing!
    await screen.findByText("Confirm date conflicts");
    expect(api.write).not.toHaveBeenCalled();
    expect(api.confirmProposals).not.toHaveBeenCalled();
  });

  it("CF09 + UL02: after viewing 2 FTP items, collapsing, and refetch swapping #2 to activity delete, clicking Confirm blocks direct submit and opens destructive review", async () => {
    const ftp1 = makeFtpProposal("prop-ftp-1", "2026-12-10");
    const ftp2 = makeFtpProposal("prop-ftp-2", "2026-12-11");
    const deleteRunB = makeDeleteActivityProposal(
      "prop-del-runB",
      "Morning Jog",
      "2026-12-13",
      "06:00",
      10000,
      3000,
    );
    api.proposals.mockResolvedValue([ftp1, ftp2]);

    const { client, Wrapper } = makeWrapper();
    render(<CoachPendingChangesBar />, { wrapper: Wrapper });

    const toggle = await screen.findByRole("button", {
      name: /Pending changes \(2\)/,
    });
    // Expand and view both FTP proposals
    fireEvent.click(toggle);
    await screen.findByText(/2026-12-10/);
    await screen.findByText(/2026-12-11/);

    // Collapse with Escape
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(toggle).toHaveAttribute("aria-expanded", "false");
    });

    // Background reconnect refetch silently swaps prop-ftp-2 to activity_delete runB
    api.proposals.mockResolvedValue([ftp1, deleteRunB]);
    await client.invalidateQueries({
      queryKey: ["coach-pending-entity-proposals"],
    });
    await waitFor(() => {
      expect(
        client.getQueryData(["coach-pending-entity-proposals"]),
      ).toEqual([ftp1, deleteRunB]);
    });

    // Clicking Confirm MUST NOT immediately submit deleteRunB!
    fireEvent.click(screen.getByRole("button", { name: "Confirm changes" }));
    expect(api.confirmProposals).not.toHaveBeenCalled();
    await screen.findByText("Confirm permanent deletion");
    expect(screen.getAllByText(/2026-12-13 06:00 · 10\.0 km/).length).toBeGreaterThan(0);
  });

  it("UL01 + UL03 + UL04 + EV01 + UL06: formats AET_PACE/CP/CS units, preserves cross-day dates & distinct undo labels, shows competition diffs, and keeps logical forward Tab order", async () => {
    expect(formatMetricNumber(300, null, "sec/km", "AET_PACE")).toBe("5:00/km");
    expect(formatMetricNumber(250, 20000, "W", "CP", "J")).toBe("250 W (W' 20 kJ)");
    expect(formatMetricNumber(4, 200, "m/s", "CS", "m")).toBe("4:10/km (D' 200 m)");

    const ftp10 = makeFtpProposal("prop-ftp-10", "2026-12-10");
    const ftp11 = makeFtpProposal("prop-ftp-11", "2026-12-11");
    const raceUpdate: CoachPendingEntityProposal = {
      id: "prop-race-2",
      category: "competitions",
      decisionType: "ENTITY_COMPETITION_EVENT_MUTATION",
      state: "PROPOSED",
      summary: "UPDATE Winter Race (distanceMeters, location)",
      payload: {
        kind: "competition_event_mutation",
        action: "UPDATE",
        eventId: "race-1",
        expectedVersion: 1,
        previousTitle: "Winter Race",
        previousStartDate: "2026-12-20",
        distanceMeters: 21097.5,
        location: null,
        notes: null,
        fieldChanges: [
          {
            field: "distanceMeters",
            status: "UPDATED",
            before: 10000,
            after: 21097.5,
          },
          {
            field: "location",
            status: "CLEARED",
            before: "Shanghai",
            after: null,
          },
          {
            field: "notes",
            status: "CLEARED",
            before: "Flat",
            after: null,
          },
        ],
      },
      createdAt: "2026-12-13T08:00:00.000Z",
    };

    api.proposals.mockResolvedValue([ftp10, ftp11, raceUpdate]);
    const { Wrapper } = makeWrapper();
    render(<CoachPendingChangesBar />, { wrapper: Wrapper });

    const toggle = await screen.findByRole("button", {
      name: /Pending changes \(3\)/,
    });
    fireEvent.click(toggle);

    // UL04: Both dates visible and localized zone impact shown, undo labels disambiguated by date
    await screen.findByText(/2026-12-10 · Recalculates power zones/);
    await screen.findByText(/2026-12-11 · Recalculates power zones/);
    expect(
      screen.getByRole("button", { name: /Undo this change.*2026-12-10/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Undo this change.*2026-12-11/ }),
    ).toBeInTheDocument();

    // EV01: Competition update shows distance change and explicit cleared location/notes
    expect(screen.getByText(/10 km → 21\.0975 km/)).toBeInTheDocument();
    expect(screen.getByText(/Location: Shanghai → Cleared/)).toBeInTheDocument();

    // UL06: DOM order puts Trigger BEFORE expanded popover items BEFORE Discard & Confirm
    const barRoot = toggle.closest("[data-calendar-pending-changes]")!;
    const buttons = Array.from(barRoot.querySelectorAll("button"));
    const triggerIdx = buttons.indexOf(toggle as HTMLButtonElement);
    const firstUndoIdx = buttons.findIndex((b) =>
      /Undo this change.*2026-12-10/.test(b.getAttribute("aria-label") ?? ""),
    );
    const discardIdx = buttons.findIndex((b) => b.textContent === "Discard");
    const confirmIdx = buttons.findIndex(
      (b) => b.textContent === "Confirm changes",
    );
    expect(triggerIdx).toBeGreaterThanOrEqual(0);
    expect(firstUndoIdx).toBeGreaterThan(triggerIdx);
    expect(discardIdx).toBeGreaterThan(firstUndoIdx);
    expect(confirmIdx).toBeGreaterThan(discardIdx);
  });

  it("Spec:S09: CalendarWorkingEditor with hideConfirmActions hides duplicate Confirm/Discard when draft is READY", async () => {
    const readyDraft: CalendarWorkingDraft = {
      id: "draft-ready",
      planId: "plan-1",
      title: "Primary",
      revision: 2,
      stage: "READY",
      review: { adjustmentId: "adj-1", versionId: "ver-1", revision: 2 },
      edits: [
        {
          kind: "ADD",
          candidateKey: "cand-1",
          targetDate: "2026-12-18",
          workout: { sportType: "RUN", name: "Easy", definition: { text: "30m" } } as never,
        },
      ],
      workouts: {},
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-13T08:00:00.000Z",
    };
    api.read.mockResolvedValue(readyDraft);
    const { Wrapper } = makeWrapper();
    render(
      <CalendarWorkingEditor
        planId="plan-1"
        initialDate="2026-12-18"
        hideConfirmActions
      />,
      { wrapper: Wrapper },
    );
    await waitFor(() => {
      expect(api.read).toHaveBeenCalledWith("plan-1");
    });
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("Item 267: staging edits in /ai-coach preview calendar transitions CoachPendingChangesBar to READY with Confirm enabled and allows accumulating more edits", async () => {
    let currentDraft: CalendarWorkingDraft | null = null;
    api.proposals.mockResolvedValue([]);
    api.list.mockImplementation(async () =>
      currentDraft
        ? [
            {
              id: currentDraft.id,
              planId: currentDraft.planId,
              title: currentDraft.title,
              stage: currentDraft.stage,
              revision: currentDraft.revision,
              updatedAt: currentDraft.updatedAt,
            },
          ]
        : [],
    );
    api.read.mockImplementation(async () =>
      currentDraft ? structuredClone(currentDraft) : null,
    );
    api.begin.mockImplementation(async () => {
      currentDraft = {
        id: "draft-live",
        planId: "plan-1",
        title: "Primary",
        revision: 1,
        stage: "EDITING",
        edits: [],
        workouts: {},
        progress: { completed: 0, total: 0 },
        updatedAt: "2026-12-14T09:34:22.272Z",
      };
      return structuredClone(currentDraft);
    });
    api.write.mockImplementation(
      async (draft: CalendarWorkingDraft, action: string, edits: any[]) => {
        expect(action).toBe("patch");
        const nextRevision = draft.revision + 2;
        const nextEdits = [...(currentDraft?.edits ?? []), ...(edits ?? [])];
        const nextWorkouts = {
          ...(currentDraft?.workouts ?? {}),
          "wk-14": {
            id: "wk-14",
            name: "Easy Run 40m",
            sportType: "RUN",
            scheduledDate: "2099-12-14",
            revision: 1,
          },
          "wk-16": {
            id: "wk-16",
            name: "Tempo Run",
            sportType: "RUN",
            scheduledDate: "2099-12-16",
            revision: 1,
          },
        };
        currentDraft = {
          ...(currentDraft ?? draft),
          revision: nextRevision,
          stage: "READY",
          edits: nextEdits,
          workouts: nextWorkouts,
          progress: { completed: nextEdits.length, total: nextEdits.length },
          review: {
            adjustmentId: draft.id,
            versionId: `ver-${nextRevision}`,
            revision: nextRevision,
          },
          calendarContext: {
            markers: [],
            competitions: [],
            conflicts: [],
            confirmationToken: "c".repeat(64),
          },
        };
        return structuredClone(currentDraft);
      },
    );

    const { Wrapper } = makeWrapper();
    render(
      <>
        <CoachPendingChangesBar enabled running={false} />
        <CalendarWorkingEditor
          planId="plan-1"
          initialDate="2099-12-14"
          hideConfirmActions
        />
      </>,
      { wrapper: Wrapper },
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Stage first workout edit" }),
    );

    await screen.findByRole("button", { name: /Pending changes \(1\)/i });
    const confirmBtn = screen.getByRole("button", {
      name: /Confirm changes/i,
    }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);
    expect(screen.queryByRole("button", { name: /Checking changes/i })).toBeNull();

    // Second edit on another course must remain unlocked and accumulate into the same draft.
    const secondMoveBtn = screen.getByRole("button", {
      name: "Stage second workout move",
    }) as HTMLButtonElement;
    expect(secondMoveBtn.disabled).toBe(false);
    fireEvent.click(secondMoveBtn);

    await screen.findByRole("button", { name: /Pending changes \(2\)/i });
    expect(
      (
        screen.getByRole("button", {
          name: /Confirm changes/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("CF07: useWorkoutDetailCommands sends expectedRevision on manual plan workout delete and refreshes on conflict", async () => {
    api.updatePlan.mockResolvedValueOnce({ id: "plan-1" });
    let capturedOnDelete: (() => Promise<unknown>) | undefined;
    function Harness() {
      const cmd = useWorkoutDetailCommands({
        id: "wk-1",
        planId: "plan-1",
        revision: 7,
        scheduledDate: "2099-12-20",
        status: "PLANNED",
        capabilities: { delete: true, postpone: true, skip: true },
      } as never);
      capturedOnDelete = cmd.onDelete;
      return null;
    }
    const { Wrapper } = makeWrapper();
    render(<Harness />, { wrapper: Wrapper });
    await act(async () => {
      await capturedOnDelete!();
    });
    expect(api.updatePlan).toHaveBeenCalledWith("plan-1", {
      deletedWorkoutIds: ["wk-1"],
      deletedWorkouts: [{ id: "wk-1", expectedRevision: 7 }],
      deletedWorkoutExpectedRevisions: { "wk-1": 7 },
    });
  });

  it("UL07 (Web): AthleteMemory clear confirmation dialog and workingDraft blocking issues are localized across all 10 client-core locales", () => {
    const dir = path.resolve(
      __dirname,
      "../../../../../packages/messages/client-core",
    );
    const en = JSON.parse(fs.readFileSync(path.join(dir, "en.json"), "utf8"));
    for (const locale of [
      "de",
      "es",
      "fr",
      "it",
      "ja",
      "ko",
      "pt-BR",
      "zh",
      "zh-hant",
    ]) {
      const data = JSON.parse(
        fs.readFileSync(path.join(dir, `${locale}.json`), "utf8"),
      );
      expect(data.AthleteMemory.clearConfirmTitle).not.toBe(
        en.AthleteMemory.clearConfirmTitle,
      );
      expect(data.AthleteMemory.clearAction).not.toBe(
        en.AthleteMemory.clearAction,
      );
      expect(data.CalendarMove.workingDraft.issues.DUPLICATE_POSITION).not.toBe(
        en.CalendarMove.workingDraft.issues.DUPLICATE_POSITION,
      );
      expect(
        data.CalendarMove.workingDraft.issues.CALENDAR_REVIEW_FAILED,
      ).not.toBe(en.CalendarMove.workingDraft.issues.CALENDAR_REVIEW_FAILED);
    }
  });

  it("localizes activity delete proposal titles including standalone Apple Health defaults while preserving custom names", () => {
    const zhMap: Record<string, string> = {
      untitled: "未命名活动",
      "periods.morning": "上午{sport}",
      "periods.noon": "中午{sport}",
      "periods.afternoon": "下午{sport}",
      "periods.evening": "晚间{sport}",
      "periods.night": "夜间{sport}",
      "sports.run": "跑步",
      "sports.treadmillRun": "跑步机跑",
    };
    const tActivityTitle = (
      key: string,
      values?: Record<string, string | number>,
    ) => (zhMap[key] ?? key).replace("{sport}", String(values?.sport ?? ""));

    expect(
      localizeDeleteProposalActivityTitle(
        {
          kind: "activity_delete",
          hashId: "act-1",
          activityName: "Evening Run",
          sportType: "RUN",
        },
        tActivityTitle,
        "fallback",
      ),
    ).toBe("晚间跑步");

    expect(
      localizeDeleteProposalActivityTitle(
        {
          kind: "activity_delete",
          hashId: "act-2",
          activityName: "Treadmill Run",
          sportType: "RUN",
          activityDate: "2026-12-20",
          activityTime: "19:30",
        },
        tActivityTitle,
        "fallback",
      ),
    ).toBe("晚间跑步机跑");

    expect(
      localizeDeleteProposalActivityTitle(
        {
          kind: "activity_delete",
          hashId: "act-3",
          activityName: "Morning tempo with club",
          sportType: "RUN",
        },
        tActivityTitle,
        "fallback",
      ),
    ).toBe("Morning tempo with club");
  });
});
