import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  calendarWorkingDraftQueryOptions,
  calendarWorkingDraftListQueryOptions,
} from "../calendar/components/use-calendar-working-draft";
import { createCoachCourseChangeRefresh } from "./coach-course-change-refresh";

const api = vi.hoisted(() => ({ read: vi.fn(), list: vi.fn() }));
vi.mock("@/api/calendar-working-draft", () => ({
  getCalendarWorkingDraft: api.read,
  listCalendarWorkingDrafts: api.list,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("course draft query lifecycle", () => {
  it("does not repeatedly discover drafts when the list is empty", async () => {
    vi.useFakeTimers();
    api.list.mockResolvedValue([]);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const observer = new QueryObserver(
      client,
      calendarWorkingDraftListQueryOptions(),
    );
    const unsubscribe = observer.subscribe(() => {});
    try {
      await vi.advanceTimersByTimeAsync(10_000);
      expect(api.list).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
      client.clear();
    }
  });
  it.each([null, "READY", "EDITING", "ARRANGING", "CHECKING"])(
    "does not schedule background reads for %s without an update event",
    async (stage) => {
      vi.useFakeTimers();
      api.read.mockResolvedValue(stage ? { stage } : null);
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      });
      const observer = new QueryObserver(
        client,
        calendarWorkingDraftQueryOptions("plan"),
      );
      const unsubscribe = observer.subscribe(() => {});
      try {
        await vi.advanceTimersByTimeAsync(0);
        expect(api.read).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(api.read).toHaveBeenCalledTimes(1);
      } finally {
        unsubscribe();
        client.clear();
      }
    },
  );
  it("ignores ordinary messages and read tools, and batches genuine progress without a recurring timer", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = createCoachCourseChangeRefresh(client);
    refresh.receive({
      type: "data-coach-activity",
      data: { toolName: "plan.day_view", status: "completed" },
    });
    refresh.receive({ type: "data-coach-tool", data: { name: "PlanDayView" } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invalidate).not.toHaveBeenCalled();
    for (let revision = 1; revision <= 20; revision++)
      refresh.receive({
        type: "data-coach-activity",
        data: { calendarEdit: { planId: "plan" }, revision, status: "running" },
      });
    await vi.advanceTimersByTimeAsync(1000);
    expect(invalidate).toHaveBeenCalledTimes(4);
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["calendar-working-draft", "plan"] },
      { cancelRefetch: true },
    );
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["coach-pending-entity-proposals"] },
      { cancelRefetch: true },
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invalidate).toHaveBeenCalledTimes(4);
    refresh.cancel();
    client.clear();
  });
  it("skips invalidation on finishIfDirty when a turn only ran plain Q&A without mutations", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = createCoachCourseChangeRefresh(client);
    refresh.receive({
      type: "data-coach-activity",
      data: { toolName: "plan.day_view", status: "completed" },
    });
    expect(refresh.finishIfDirty()).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();
    refresh.cancel();
    client.clear();
  });
  it("does not trigger a duplicate invalidation on finishIfDirty when terminal mutation already flushed", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = createCoachCourseChangeRefresh(client);
    refresh.receive({
      type: "data-coach-activity",
      data: { toolName: "memory_propose_update", status: "completed" },
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(invalidate).toHaveBeenCalledTimes(4);
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["athlete-memory", "document"] },
      { cancelRefetch: true },
    );
    invalidate.mockClear();

    expect(refresh.finishIfDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidate).not.toHaveBeenCalled();
    refresh.cancel();
    client.clear();
  });
  it("still flushes on finishIfDirty if an in-flight calendar edit never sent a terminal event", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = createCoachCourseChangeRefresh(client);
    refresh.receive({
      type: "data-coach-activity",
      data: { calendarEdit: { planId: "plan" }, status: "running" },
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(invalidate).toHaveBeenCalledTimes(4);
    invalidate.mockClear();

    expect(refresh.finishIfDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidate).toHaveBeenCalledTimes(4);
    refresh.cancel();
    client.clear();
  });
  it("forces a terminal turn-end refresh on finishIfDirty after a completed plan_calendar_edit already flushed mid-turn with coachAssessmentComplete=false", async () => {
    vi.useFakeTimers();
    api.read.mockResolvedValueOnce({
      stage: "READY",
      revision: 4,
      review: {
        revision: 4,
        coaching: { runId: "run-1", attemptId: "att-1" },
        coachAssessmentComplete: false,
      },
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const observer = new QueryObserver(
      client,
      calendarWorkingDraftQueryOptions("plan"),
    );
    const unsubscribe = observer.subscribe(() => {});
    const onCourseChanges = vi.fn();
    window.addEventListener("coach-course-changes", onCourseChanges);
    const refresh = createCoachCourseChangeRefresh(client);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(api.read).toHaveBeenCalledTimes(1);

      // Step 1: plan_calendar_edit completes while the coach is still streaming
      // its explanation, so the server still reports coachAssessmentComplete=false.
      api.read.mockResolvedValueOnce({
        stage: "READY",
        revision: 5,
        review: {
          revision: 5,
          coaching: { runId: "run-1", attemptId: "att-1" },
          coachAssessmentComplete: false,
        },
      });
      refresh.receive({
        type: "data-coach-activity",
        data: {
          toolName: "plan_calendar_edit",
          status: "completed",
          calendarEdit: { planId: "plan" },
        },
      });

      // Step 2: 1000ms debounce timer flushes mid-turn and caches the incomplete state.
      await vi.advanceTimersByTimeAsync(1000);
      expect(invalidate).toHaveBeenCalledTimes(4);
      expect(onCourseChanges).toHaveBeenCalledTimes(1);
      expect(observer.getCurrentResult().data).toMatchObject({
        stage: "READY",
        revision: 5,
        review: { coachAssessmentComplete: false },
      });

      invalidate.mockClear();
      onCourseChanges.mockClear();

      // Step 3: 3 seconds later the coach finishes streaming and onFinish calls finishIfDirty().
      await vi.advanceTimersByTimeAsync(3000);
      api.read.mockResolvedValueOnce({
        stage: "READY",
        revision: 5,
        review: {
          revision: 5,
          coaching: { runId: "run-1", attemptId: "att-1" },
          coachAssessmentComplete: true,
        },
      });

      expect(refresh.finishIfDirty()).toBe(true);
      await vi.advanceTimersByTimeAsync(0);

      expect(invalidate).toHaveBeenCalledTimes(4);
      expect(invalidate).toHaveBeenCalledWith(
        { queryKey: ["calendar-working-draft"] },
        { cancelRefetch: true },
      );
      expect(onCourseChanges).toHaveBeenCalledTimes(1);
      expect(observer.getCurrentResult().data).toMatchObject({
        stage: "READY",
        revision: 5,
        review: { coachAssessmentComplete: true },
      });

      // Subsequent finishIfDirty() in an idle state does not trigger extra invalidations.
      invalidate.mockClear();
      onCourseChanges.mockClear();
      expect(refresh.finishIfDirty()).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(invalidate).not.toHaveBeenCalled();
      expect(onCourseChanges).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("coach-course-changes", onCourseChanges);
      refresh.cancel();
      unsubscribe();
      client.clear();
    }
  });
  it("refreshes the active query after progress and completion, then stops", async () => {
    vi.useFakeTimers();
    api.read.mockResolvedValue(null);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const observer = new QueryObserver(
      client,
      calendarWorkingDraftQueryOptions("plan"),
    );
    const unsubscribe = observer.subscribe(() => {});
    const refresh = createCoachCourseChangeRefresh(client);
    try {
      await vi.advanceTimersByTimeAsync(0);
      api.read.mockResolvedValue({ stage: "ARRANGING" });
      refresh.receive({
        type: "data-coach-activity",
        data: { calendarEdit: { planId: "plan" }, status: "running" },
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(observer.getCurrentResult().data).toEqual({ stage: "ARRANGING" });
      api.read.mockResolvedValue({ stage: "READY" });
      refresh.receive({
        type: "data-coach-tool",
        data: { name: "PlanCalendarEdit", input: { planId: "plan" } },
      });
      refresh.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(observer.getCurrentResult().data).toEqual({ stage: "READY" });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(api.read).toHaveBeenCalledTimes(3);
    } finally {
      refresh.cancel();
      unsubscribe();
      client.clear();
    }
  });
  it.each([
    "CoachDecisionDraft",
    "CoachDecisionApplied",
    "PresentIndependentWorkoutDraft",
    "metric.propose_mutation",
    "calendar.day_markers.propose_update",
  ])("refreshes retained changes when %s is delivered", async (name) => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = createCoachCourseChangeRefresh(client);
    refresh.receive({ type: "data-coach-tool", data: { name, input: {} } });
    refresh.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidate).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invalidate).toHaveBeenCalledTimes(4);
    refresh.cancel();
    client.clear();
  });
  it("cancels queued work on unmount", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = createCoachCourseChangeRefresh(client);
    refresh.receive({
      type: "data-coach-tool",
      data: { name: "CoachDecisionDraft", input: {} },
    });
    refresh.cancel();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invalidate).not.toHaveBeenCalled();
    client.clear();
  });
  it.each([false, true])(
    "does not let a slow %s request hide the final draft version",
    async (hasData) => {
      vi.useFakeTimers();
      let resolveOld!: (value: unknown) => void;
      api.read.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      );
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      });
      if (hasData)
        client.setQueryData(["calendar-working-draft", "plan"], {
          stage: "EDITING",
          revision: 1,
        });
      const observer = new QueryObserver(client, {
        ...calendarWorkingDraftQueryOptions("plan"),
        staleTime: 0,
      });
      const unsubscribe = observer.subscribe(() => {});
      const refresh = createCoachCourseChangeRefresh(client);
      try {
        await vi.advanceTimersByTimeAsync(0);
        api.read.mockResolvedValue({ stage: "READY", revision: 3 });
        refresh.finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(observer.getCurrentResult().data).toEqual({
          stage: "READY",
          revision: 3,
        });
        resolveOld({ stage: "ARRANGING", revision: 2 });
        await vi.advanceTimersByTimeAsync(0);
        expect(observer.getCurrentResult().data).toEqual({
          stage: "READY",
          revision: 3,
        });
      } finally {
        refresh.cancel();
        unsubscribe();
        client.clear();
      }
    },
  );
});
