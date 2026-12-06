import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useStrengthLogCourseAssociation } from "./use-strength-log-course-association";

const api = vi.hoisted(() => ({ scheduled: vi.fn(), detail: vi.fn() }));
vi.mock("@/api/plans", () => ({
  getScheduledWorkouts: api.scheduled,
  getPlanWorkoutDetail: api.detail,
  getIndependentWorkoutDetail: api.detail,
}));
const workout = (id: string, date = "2026-12-06") => ({
  id,
  planId: "plan",
  name: id,
  status: "PLANNED",
  structureKind: "STRENGTH",
  links: [],
  scheduledDate: date,
  summary: { durationSeconds: 1800 },
  structure: { kind: "STRENGTH", version: 1, exercises: [] },
});
const response = (id: string, date = "2026-12-06") => ({
  inPlan: [workout(id, date)],
  independent: [],
});

beforeEach(() => {
  api.scheduled.mockReset();
  api.detail.mockReset();
});

describe("strength log course association requests", () => {
  it("ignores a previous date's discovery response", async () => {
    let finish!: (value: unknown) => void;
    api.scheduled.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    api.scheduled.mockResolvedValueOnce(response("new-date", "2026-12-07"));
    const onLinked = vi.fn();
    const view = renderHook(
      ({ date }) =>
        useStrengthLogCourseAssociation({
          open: true,
          date,
          onLinked,
          onUnlinked: vi.fn(),
        }),
      { initialProps: { date: "2026-12-06" } },
    );
    view.rerender({ date: "2026-12-07" });
    await waitFor(() =>
      expect(view.result.current.course?.workoutId).toBe("new-date"),
    );
    await act(async () => {
      finish(response("old-date"));
    });
    expect(view.result.current.course?.workoutId).toBe("new-date");
    expect(onLinked).toHaveBeenCalledOnce();
  });

  it("ignores details returned after the dialog closes", async () => {
    let finish!: (value: unknown) => void;
    api.scheduled.mockResolvedValue({
      inPlan: [{ ...workout("late"), structure: undefined }],
      independent: [],
    });
    api.detail.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onLinked = vi.fn();
    const view = renderHook(
      ({ open }) =>
        useStrengthLogCourseAssociation({
          open,
          date: "2026-12-06",
          onLinked,
          onUnlinked: vi.fn(),
        }),
      { initialProps: { open: true } },
    );
    await waitFor(() => expect(api.detail).toHaveBeenCalledOnce());
    view.rerender({ open: false });
    await act(async () => {
      finish(workout("late"));
    });
    expect(onLinked).not.toHaveBeenCalled();
    expect(view.result.current.course).toBeNull();
  });

  it("keeps saving blocked after a lookup error until retry succeeds", async () => {
    api.scheduled.mockRejectedValueOnce(new Error("Network unavailable"));
    api.scheduled.mockResolvedValueOnce(response("retried"));
    const view = renderHook(() =>
      useStrengthLogCourseAssociation({
        open: true,
        date: "2026-12-06",
        onLinked: vi.fn(),
        onUnlinked: vi.fn(),
      }),
    );
    await waitFor(() => expect(view.result.current.phase).toBe("error"));
    expect(view.result.current.blocked).toBe(true);
    act(() => view.result.current.retry());
    await waitFor(() =>
      expect(view.result.current.course?.workoutId).toBe("retried"),
    );
    expect(view.result.current.blocked).toBe(false);
  });

  it("counts only eligible courses on the selected calendar date", async () => {
    api.scheduled.mockResolvedValue({
      inPlan: [
        workout("yesterday", "2026-12-05T00:00:00.000Z"),
        workout("today", "2026-12-06T00:00:00.000Z"),
        workout("tomorrow", "2026-12-07T00:00:00.000Z"),
        { ...workout("run"), structureKind: "RUN" },
        { ...workout("completed"), status: "COMPLETED" },
        {
          ...workout("linked"),
          links: [{ role: "PRIMARY", unlinkedAt: null }],
        },
      ],
      independent: [],
    });
    const view = renderHook(() =>
      useStrengthLogCourseAssociation({
        open: true,
        date: "2026-12-06",
        onLinked: vi.fn(),
        onUnlinked: vi.fn(),
      }),
    );
    await waitFor(() =>
      expect(view.result.current.course?.workoutId).toBe("today"),
    );
    expect(
      view.result.current.candidates.map((course) => course.workoutId),
    ).toEqual(["today"]);
    expect(api.scheduled).toHaveBeenCalledWith("2026-12-06", "2026-12-06", {
      suppressErrorToast: true,
    });
  });
  it("can choose a course again after skipping repeated lookup failures", async () => {
    api.scheduled.mockRejectedValueOnce(new Error("Offline"));
    api.scheduled.mockRejectedValueOnce(new Error("Still offline"));
    api.scheduled.mockResolvedValueOnce(response("back-online"));
    const view = renderHook(() =>
      useStrengthLogCourseAssociation({
        open: true,
        date: "2026-12-06",
        onLinked: vi.fn(),
        onUnlinked: vi.fn(),
      }),
    );
    await waitFor(() => expect(view.result.current.phase).toBe("error"));
    act(() => view.result.current.skip());
    await waitFor(() => expect(api.scheduled).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.result.current.phase).toBe("error"));
    expect(view.result.current.declined).toBe(true);
    act(() => view.result.current.showChoices());
    await waitFor(() => expect(view.result.current.phase).toBe("ready"));
    expect(view.result.current.choosing).toBe(true);
    expect(view.result.current.course).toBeNull();
    await act(async () =>
      view.result.current.select(view.result.current.candidates[0]),
    );
    expect(view.result.current.course?.workoutId).toBe("back-online");
    expect(view.result.current.blocked).toBe(false);
  });

  it("leaves multiple courses unselected without opening or requiring the chooser", async () => {
    api.scheduled.mockResolvedValue({
      inPlan: [workout("a"), workout("b")],
      independent: [],
    });
    const onLinked = vi.fn();
    const view = renderHook(() =>
      useStrengthLogCourseAssociation({
        open: true,
        date: "2026-12-06",
        onLinked,
        onUnlinked: vi.fn(),
      }),
    );
    await waitFor(() => expect(view.result.current.phase).toBe("ready"));
    expect(view.result.current.course).toBeNull();
    expect(view.result.current.choosing).toBe(false);
    expect(view.result.current.blocked).toBe(false);
    expect(onLinked).not.toHaveBeenCalled();
  });

  it("keeps a cancelled chooser unlinked when a pending retry returns one course", async () => {
    let finish!: (value: unknown) => void;
    api.scheduled.mockRejectedValueOnce(new Error("Offline"));
    api.scheduled.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onLinked = vi.fn();
    const onUnlinked = vi.fn();
    const view = renderHook(() =>
      useStrengthLogCourseAssociation({
        open: true,
        date: "2026-12-06",
        onLinked,
        onUnlinked,
      }),
    );
    await waitFor(() => expect(view.result.current.phase).toBe("error"));
    act(() => view.result.current.showChoices());
    await waitFor(() => expect(api.scheduled).toHaveBeenCalledTimes(2));
    act(() => view.result.current.hideChoices());
    await act(async () => finish(response("late")));
    expect(view.result.current.choosing).toBe(false);
    expect(view.result.current.course).toBeNull();
    expect(view.result.current.blocked).toBe(false);
    expect(onLinked).not.toHaveBeenCalled();
    expect(onUnlinked).not.toHaveBeenCalled();
  });
});
