import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { connectCoachCourseChangeSync } from "./coach-course-change-sync";
import { createCoachCourseChangeRefresh } from "./coach-course-change-refresh";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("refreshes the same global draft at midnight once, then schedules the next date", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-09T15:59:59Z"));
  const client = new QueryClient();
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      revision: 1,
      edits: [1, 2],
      timeContext: { refreshAt: "2026-12-09T16:00:00Z" },
    })
    .mockResolvedValue({
      revision: 2,
      edits: [],
      timeContext: { refreshAt: "2026-12-10T16:00:00Z" },
    });
  client.setQueryData(["calendar-working-draft", "plan"], {
    revision: 1,
    edits: [1, 2],
    timeContext: { refreshAt: "2026-12-09T16:00:00Z" },
  });
  const observer = new QueryObserver(client, {
    queryKey: ["calendar-working-draft", "plan"],
    queryFn: read,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  const close = connectCoachCourseChangeSync(client, "owner");
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(50);
    expect(observer.getCurrentResult().data).toMatchObject({
      revision: 2,
      edits: [],
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    close();
    unsubscribe();
    client.clear();
  }
});

it("updates another conversation tab without replaying its old snapshot or broadcasting a loop", async () => {
  vi.useFakeTimers();
  const channels: Array<{
    onmessage: ((event: { data: unknown }) => void) | null;
    close: () => void;
  }> = [];
  let broadcasts = 0;
  class Channel {
    onmessage = null;
    constructor(_name: string) {
      channels.push(this);
    }
    postMessage(data: unknown) {
      broadcasts++;
      for (const other of channels)
        if (other !== this) other.onmessage?.({ data });
    }
    close() {}
  }
  vi.stubGlobal("BroadcastChannel", Channel);
  const a = new QueryClient();
  const b = new QueryClient();
  b.setQueryData(["calendar-working-draft", "plan"], {
    revision: 1,
    edits: [1, 2, 3, 4],
  });
  const read = vi
    .fn()
    .mockResolvedValueOnce({ revision: 1, edits: [1, 2, 3, 4] })
    .mockResolvedValue({ revision: 2, edits: [1, 2] });
  const observer = new QueryObserver(b, {
    queryKey: ["calendar-working-draft", "plan"],
    queryFn: read,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  const closeA = connectCoachCourseChangeSync(a, "owner");
  const closeB = connectCoachCourseChangeSync(b, "owner");
  try {
    await vi.advanceTimersByTimeAsync(0);
    createCoachCourseChangeRefresh(a).finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(observer.getCurrentResult().data).toEqual({
      revision: 2,
      edits: [1, 2],
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(broadcasts).toBe(2); // Two runtimes in one test window announce once each; receivers never echo.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(2);
    // A failed command can still have committed date cleanup or a partial batch.
    const command = a.getMutationCache().build(a, {
      mutationKey: ["coach-pending-course-changes"],
      mutationFn: async () => {
        throw new Error("stale revision after rollover");
      },
    });
    await command.execute(undefined).catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(3);
    expect(broadcasts).toBe(3);
  } finally {
    closeA();
    closeB();
    unsubscribe();
    a.clear();
    b.clear();
  }
});
