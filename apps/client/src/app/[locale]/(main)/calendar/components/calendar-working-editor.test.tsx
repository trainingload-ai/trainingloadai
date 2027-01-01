import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../../../packages/messages/client-core/zh.json";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import { CalendarWorkingDraftStatus } from "./calendar-working-draft-status";
import { useCalendarDraftReveal } from "./use-calendar-draft-reveal";
import {
  CalendarWorkingEditor,
  calendarWorkingDraftKey,
} from "./calendar-working-editor";

const api = vi.hoisted(() => ({
  read: vi.fn(),
  begin: vi.fn(),
  write: vi.fn(),
}));
vi.mock("@/api/calendar-working-draft", () => ({
  getCalendarWorkingDraft: api.read,
  beginCalendarWorkingDraft: api.begin,
  writeCalendarWorkingDraft: api.write,
}));
vi.mock("./use-calendar-adjustments", () => ({
  useCalendarAdjustment: () => ({ data: undefined }),
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn(),
}));
vi.mock("./calendar-move-preview-calendar", () => ({
  CalendarMovePreviewCalendar: (props: any) => (
    <div
      data-testid="calendar"
      data-count={Object.keys(props.draft.value?.entries ?? {}).length}
      data-follow={props.followDate ?? ""}
      data-hide-compact-undo={props.hideCompactUndo ? "true" : "false"}
    >
      {props.renderActions?.()}
      <button onClick={() => props.onBrowse?.()}>Browse</button>
      <button
        disabled={props.draft.disabled}
        onClick={() =>
          props.draft.move(
            props.draft.value.entries["course"].after,
            "2099-12-03",
          )
        }
      >
        Move again
      </button>
      <button
        disabled={props.draft.disabled}
        onClick={() =>
          void props.onEdit?.(
            {
              id: "course-2",
              planId: "plan",
              revision: 1,
              scheduledDate: "2099-12-16",
              sportType: "RUN",
              status: "PLANNED",
              links: [],
            },
            {
              name: "Tempo Run Edited",
              notes: "Steady effort",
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
        Edit another course
      </button>
      <button
        disabled={props.draft.disabled}
        onClick={() =>
          void props.draft.add?.("2099-12-17", {
            name: "Recovery Jog",
            notes: "",
            sportType: "RUN",
            sportDefinitionCode: "ROAD_RUNNING",
            definition: {
              kind: "ENDURANCE",
              source: "TEXT",
              version: 1,
              text: "work 30m",
            },
          })
        }
      >
        Add another course
      </button>
      <span>
        {props.draft.value?.entries["course"]?.before.scheduledDate} →{" "}
        {props.draft.value?.entries["course"]?.after?.scheduledDate}
      </span>
    </div>
  ),
}));
const course = {
  id: "course",
  planId: "plan",
  revision: 3,
  scheduledDate: "2099-12-01",
  sportType: "SWIM",
  status: "PLANNED",
  links: [],
};
const initial = (): CalendarWorkingDraft => ({
  id: "draft",
  planId: "plan",
  title: "Plan",
  revision: 5,
  stage: "EDITING",
  edits: [
    {
      kind: "UPDATE",
      workoutId: "course",
      expectedRevision: 3,
      targetDate: "2099-12-02",
    },
  ],
  workouts: { course },
  progress: { completed: 1, total: 1 },
  updatedAt: new Date().toISOString(),
});
let server: CalendarWorkingDraft;
function mount(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
  const view = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CalendarWorkingEditor planId="plan" initialDate="2099-12-01" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
beforeEach(() => {
  server = initial();
  api.read.mockImplementation(async () => structuredClone(server));
  api.begin.mockImplementation(async () => structuredClone(server));
  api.write.mockImplementation(
    async (d: CalendarWorkingDraft, action: string, edits: any[]) => {
      expect(d.revision).toBe(server.revision);
      server = {
        ...server,
        revision: server.revision + 1,
        edits: edits ?? server.edits,
      };
      return structuredClone(server);
    },
  );
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe("one observable calendar workspace", () => {
  it("restores the saved before/after pair after unmounting and reopening in another conversation", async () => {
    const first = mount();
    await screen.findByText("草稿中已有 1 项变更");
    expect(screen.getByText("2099-12-01 → 2099-12-02")).toBeInTheDocument();
    first.unmount();
    mount();
    await screen.findByText("草稿中已有 1 项变更");
    expect(api.begin).not.toHaveBeenCalled();
    expect(api.write).not.toHaveBeenCalled();
  });
  it("uses the original course revision when moving an already edited course again", async () => {
    mount();
    await screen.findByText("草稿中已有 1 项变更");
    fireEvent.click(screen.getByText("Move again"));
    await waitFor(() =>
      expect(api.write).toHaveBeenCalledWith(
        expect.objectContaining({ id: "draft", revision: 5 }),
        "patch",
        [
          {
            kind: "UPDATE",
            workoutId: "course",
            expectedRevision: 3,
            targetDate: "2099-12-03",
            intent: "MOVE",
          },
        ],
        undefined,
      ),
    );
    await waitFor(() =>
      expect(screen.getByText("2099-12-01 → 2099-12-03")).toBeInTheDocument(),
    );
  });
  it("reveals newly accepted changes incrementally and pauses following when the athlete browses", async () => {
    const { client } = mount();
    await screen.findByText("草稿中已有 1 项变更");
    fireEvent.click(screen.getByText("Browse"));
    const next = {
      ...server,
      revision: 6,
      edits: [
        ...server.edits,
        { kind: "DELETE" as const, workoutId: "other", expectedRevision: 1 },
      ],
      workouts: {
        ...server.workouts,
        other: { ...course, id: "other", scheduledDate: "2099-12-04" },
      },
    };
    client.setQueryData(calendarWorkingDraftKey("plan"), next);
    expect(screen.getByTestId("calendar")).toHaveAttribute("data-count", "1");
    await waitFor(() =>
      expect(screen.getByTestId("calendar")).toHaveAttribute("data-count", "2"),
    );
    expect(screen.getByTestId("calendar")).toHaveAttribute("data-follow", "");
  });
});

describe("actionable weekly review", () => {
  it("shows the affected course day and the actual quality issue", async () => {
    server = {
      ...initial(),
      stage: "NEEDS_ATTENTION",
      issues: [
        {
          code: "WEEK_TARGET_LOAD",
          weekIndex: 4,
          target: { scope: "DAY", weekIndex: 4, dayIndex: 3 },
          message: "Week load mismatch",
        },
      ],
    };
    mount();
    await screen.findByText(/第 4 周 · 第 3 天/);
    expect(
      screen.getByText(/本周训练负荷与计划目标范围不一致/),
    ).toBeInTheDocument();
  });
});

describe("repeated edits remain observable", () => {
  it("reveals a second batch on the same IDs one by one and follows the changed course", () => {
    vi.useFakeTimers();
    const before = { ...course, revision: 1 } as any;
    const original = {
      batchId: "draft",
      entries: Object.fromEntries(
        Array.from({ length: 44 }, (_, i) => [
          `id-${i}`,
          {
            kind: "UPDATE" as const,
            before: { ...before, id: `id-${i}` },
            after: { ...before, id: `id-${i}`, scheduledDate: "2099-12-02" },
          },
        ]),
      ),
    };
    const { result, rerender } = renderHook(
      ({ value }) => useCalendarDraftReveal(value, false, true),
      { initialProps: { value: original } },
    );
    expect(
      Object.values(result.current.draft!.entries).filter(
        (e) => e.kind === "DELETE",
      ),
    ).toHaveLength(0);
    const deleted = {
      ...original,
      entries: Object.fromEntries(
        Object.entries(original.entries).map(([id, e]) => [
          id,
          { kind: "DELETE" as const, before: e.before },
        ]),
      ),
    };
    rerender({ value: deleted as any });
    expect(result.current.pending).toBe(true);
    act(() => {
      vi.advanceTimersByTime(140);
    });
    expect(
      Object.values(result.current.draft!.entries).filter(
        (e) => e.kind === "DELETE",
      ),
    ).toHaveLength(1);
    expect(result.current.focusDate).toBe("2099-12-01");
    act(() => {
      vi.runAllTimers();
    });
    expect(
      Object.values(result.current.draft!.entries).filter(
        (e) => e.kind === "DELETE",
      ),
    ).toHaveLength(44);
    expect(result.current.pending).toBe(false);
    vi.useRealTimers();
  });
});

it("keeps the shared draft status and discard control in the conversation while the preview shows the calendar", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { container } = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <section data-testid="conversation">
          <CalendarWorkingDraftStatus planId="plan" />
        </section>
        <CalendarWorkingEditor
          planId="plan"
          initialDate="2099-12-01"
          showStatus={false}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("草稿中已有 1 项变更");
  expect(
    screen
      .getByTestId("conversation")
      .querySelector("[data-calendar-working-status]"),
  ).not.toBeNull();
  expect(
    container.querySelector(
      "[data-calendar-working-editor] [data-calendar-working-status]",
    ),
  ).toBeNull();
  fireEvent.click(screen.getByText("Move again"));
  await waitFor(() => expect(api.write).toHaveBeenCalledTimes(1));
  expect(api.begin).not.toHaveBeenCalled();
});

it("keeps the moved status's load error and retry visible in the conversation", async () => {
  api.read.mockRejectedValue(new Error("offline"));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CalendarWorkingDraftStatus planId="plan" />
        <CalendarWorkingEditor
          planId="plan"
          initialDate="2099-12-01"
          showStatus={false}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const retry = await screen.findByRole("button", {
    name: messages.CalendarMove.workingDraft.retry,
  });
  api.read.mockImplementation(async () => structuredClone(server));
  fireEvent.click(retry);
  await screen.findByText("草稿中已有 1 项变更");
});

it("saves manual edits into the current coaching turn without applying them", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CalendarWorkingEditor
          planId="plan"
          initialDate="2099-12-01"
          onSaveDraft={save}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("草稿中已有 1 项变更");
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ id: "draft", revision: 5, stage: "EDITING" }),
    ),
  );
  expect(api.write).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "确认" }),
  ).toBeNull();
});
it("confirms only an already assessed draft", async () => {
  server = {
    ...initial(),
    stage: "READY",
    review: {
      adjustmentId: "draft",
      versionId: "version",
      revision: 5,
    },
  };
  mount();
  await screen.findByRole("button", { name: "确认" });
  fireEvent.click(screen.getByRole("button", { name: "确认" }));
  await waitFor(() => expect(api.write).toHaveBeenCalledTimes(1));
  expect(api.write.mock.calls[0][1]).toBe("confirm");
});

it("prompts for conflict confirmation instead of bypassing conflictAcknowledgement on a READY draft", async () => {
  server = {
    ...initial(),
    stage: "READY",
    review: {
      adjustmentId: "draft",
      versionId: "version",
      revision: 5,
    },
    calendarContext: {
      markers: [],
      competitions: [],
      conflicts: [{ date: "2099-12-03", kind: "REST", title: "Rest day" }],
      confirmationToken: "tok-conflict-123",
    },
  };
  mount();
  await screen.findByRole("button", { name: "确认" });
  fireEvent.click(screen.getByRole("button", { name: "确认" }));

  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toBeInTheDocument();
  expect(api.write).not.toHaveBeenCalled();

  fireEvent.click(
    screen.getByRole("button", {
      name: messages.CalendarMove.workingDraft.confirmDespiteConflicts,
    }),
  );
  await waitFor(() => expect(api.write).toHaveBeenCalledTimes(1));
  expect(api.write.mock.calls[0][1]).toBe("confirm");
  expect(api.write.mock.calls[0][4]).toBe("tok-conflict-123");
});

it("keeps saving available when validation passed but the coaching reply is incomplete", async () => {
  server = {...initial(),stage:"READY",review:{adjustmentId:"draft",versionId:"version",revision:5,coaching:{runId:"run",attemptId:"attempt"},coachAssessmentComplete:false}};
  mount();
  await screen.findByRole("button", {name:"保存"});
  expect(screen.queryByRole("button",{name:"确认"})).toBeNull();
});

it("keeps other courses editable and allows accumulating edits/adds once auto-review returns READY (Item 267)", async () => {
  server = {
    ...initial(),
    stage: "READY",
    review: { adjustmentId: "draft", versionId: "ver-5", revision: 5 },
  };
  api.write.mockImplementation(
    async (d: CalendarWorkingDraft, _action: string, edits: any[]) => {
      const nextRevision = d.revision + 2;
      server = {
        ...server,
        revision: nextRevision,
        stage: "READY",
        edits: [...server.edits, ...(edits ?? [])],
        progress: {
          completed: server.edits.length + (edits?.length ?? 0),
          total: server.edits.length + (edits?.length ?? 0),
        },
        review: {
          adjustmentId: server.id,
          versionId: `ver-${nextRevision}`,
          revision: nextRevision,
        },
      };
      return structuredClone(server);
    },
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CalendarWorkingEditor
          planId="plan"
          initialDate="2099-12-01"
          hideConfirmActions
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const editAnother = await screen.findByRole("button", {
    name: "Edit another course",
  });
  const addAnother = screen.getByRole("button", {
    name: "Add another course",
  });
  expect(editAnother).not.toBeDisabled();
  expect(addAnother).not.toBeDisabled();

  fireEvent.click(editAnother);
  await waitFor(() => expect(api.write).toHaveBeenCalledTimes(1));
  expect(api.write.mock.calls[0]?.[1]).toBe("patch");

  fireEvent.click(addAnother);
  await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
  expect(api.write.mock.calls[1]?.[1]).toBe("patch");
  expect(api.write.mock.calls[1]?.[2]?.[0]).toMatchObject({
    kind: "ADD",
    targetDate: "2099-12-17",
  });
  expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
});

describe("Item 266: Unified /ai-coach preview calendar bottom action bar (Cancel / Save / Ask Trainingload AI)", () => {
  it("renders Cancel, Save, and Ask Trainingload AI in hideConfirmActions EDITING mode; Cancel discards and Ask Coach invokes handler", async () => {
    const onAskCoach = vi.fn();
    api.write.mockImplementation(async (d: CalendarWorkingDraft, action: string) => {
      if (action === "discard") {
        server = { ...server, revision: server.revision + 1, stage: "DISCARDED" };
        return structuredClone(server);
      }
      server = { ...server, revision: server.revision + 1 };
      return structuredClone(server);
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CalendarWorkingEditor
            planId="plan"
            initialDate="2099-12-01"
            hideConfirmActions
            showStatus={false}
            onAskCoach={onAskCoach}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const cancelBtn = await screen.findByRole("button", { name: "取消" });
    const saveBtn = screen.getByRole("button", { name: "保存" });
    const askBtn = screen.getByRole("button", { name: "问 Trainingload AI" });
    expect(cancelBtn).toBeVisible();
    expect(saveBtn).toBeVisible();
    expect(askBtn).toBeVisible();

    // Clicking Ask Trainingload AI passes the active draft to prefill the composer
    fireEvent.click(askBtn);
    expect(onAskCoach).toHaveBeenCalledWith(
      expect.objectContaining({ id: "draft", revision: 5 }),
    );

    // Clicking Cancel discards the working draft cleanly
    fireEvent.click(cancelBtn);
    await waitFor(() => {
      expect(api.write).toHaveBeenCalledWith(
        expect.objectContaining({ id: "draft", revision: 5 }),
        "discard",
        undefined,
        undefined,
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "取消" })).toBeNull();
      expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    });
  });

  it("reviews and confirms (applies) an EDITING draft when clicking Save without onSaveDraft", async () => {
    api.write.mockImplementation(async (d: CalendarWorkingDraft, action: string) => {
      if (action === "review") {
        server = {
          ...server,
          revision: d.revision + 1,
          stage: "READY",
          review: {
            adjustmentId: "adj-1",
            versionId: "ver-1",
            revision: d.revision + 1,
          },
        };
        return structuredClone(server);
      }
      if (action === "confirm") {
        server = { ...server, revision: d.revision + 1, stage: "APPLIED" };
        return structuredClone(server);
      }
      return structuredClone(server);
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CalendarWorkingEditor
            planId="plan"
            initialDate="2099-12-01"
            hideConfirmActions
            showStatus={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const saveBtn = await screen.findByRole("button", { name: "保存" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(api.write).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ id: "draft", revision: 5 }),
        "review",
      );
      expect(api.write).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ id: "draft", revision: 6, stage: "READY" }),
        "confirm",
        undefined,
        undefined,
        undefined,
      );
    });
  });

  it("forwards hideCompactUndo to CalendarMovePreviewCalendar when enabled", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CalendarWorkingEditor
            planId="plan"
            initialDate="2099-12-01"
            hideConfirmActions
            hideCompactUndo
            showStatus={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const calendar = await screen.findByTestId("calendar");
    expect(calendar).toHaveAttribute("data-hide-compact-undo", "true");
  });
});
