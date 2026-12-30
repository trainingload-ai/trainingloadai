import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import {
  readStrengthHistory,
  strengthChunks,
  strengthCalendarReads,
  volumeWindows,
  strengthHistoryBatches,
  validateStrengthSummary,
} from "@shared/home-trend";
import { chartRetryAction, fetchChartData, fetchChartRows } from "./chart-read";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
const request = vi.mocked(apiFetch);

afterEach(() => {
  request.mockReset();
  vi.useRealTimers();
});

it("limits concurrent chart reads and skips queued and active cancellations", async () => {
  const finish: Array<() => void> = [];
  request.mockImplementation(
    (url) => new Promise((resolve) => finish.push(() => resolve(url))),
  );
  const controllers = Array.from({ length: 7 }, () => new AbortController());
  const reads = Promise.allSettled(
    controllers.map(({ signal }, i) => fetchChartData(String(i), { signal })),
  );
  expect(request).toHaveBeenCalledTimes(4);
  controllers[4].abort();
  controllers[0].abort();
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "0",
    "1",
    "2",
    "3",
    "5",
  ]);
  // Late completion of the cancelled request must not release a second slot.
  finish[0]();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(request).toHaveBeenCalledTimes(5);
  finish[1]();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(6));
  finish.forEach((done) => done());
  expect((await reads).map((r) => r.status)).toEqual([
    "rejected",
    "fulfilled",
    "fulfilled",
    "fulfilled",
    "rejected",
    "fulfilled",
    "fulfilled",
  ]);
});

it("times out unresponsive reads, releases capacity and never sends pre-cancelled reads", async () => {
  vi.useFakeTimers();
  const stopped = new AbortController();
  stopped.abort();
  await expect(
    fetchChartData("cancelled", { signal: stopped.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
  request.mockImplementation((url) =>
    url === "next" ? Promise.resolve(20) : new Promise(() => {}),
  );
  const stalled = Promise.allSettled(
    Array.from({ length: 4 }, () => fetchChartData("slow", {})),
  );
  const next = fetchChartData("next", {});
  expect(request).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(15_000);
  for (const result of await stalled) {
    expect(result).toMatchObject({
      status: "rejected",
      reason: { status: 408 },
    });
  }
  await expect(next).resolves.toBe(20);
  expect(vi.getTimerCount()).toBe(0);
});

it("reads two full years of strength in two requests including the leap day", async () => {
  const batches = strengthHistoryBatches(
    strengthChunks("2023-01-01", "2024-12-31"),
  );
  const mock = vi.fn(async (end: string, earlier: number) => {
    const date = (offset: number) => ({
      date: new Date(Date.parse(end) - offset * 86_400_000)
        .toISOString()
        .slice(0, 10),
    });
    return {
      daily: Array.from({ length: 30 }, (_, i) => date(29 - i)),
      earlierDaily: Array.from({ length: earlier }, (_, i) =>
        date(29 + earlier - i),
      ),
    };
  });
  const pages = await Promise.all(
    batches.map((ends) =>
      readStrengthHistory(ends, new AbortController().signal, mock),
    ),
  );
  expect(mock).toHaveBeenCalledTimes(2);
  const dates = pages
    .flatMap((p) => p.daily.map((d) => d.date))
    .filter((s) => s >= "2023-01-01");
  expect(dates).toHaveLength(731);
  expect(new Set(dates).size).toBe(731);
  expect(dates).toContain("2024-02-29");
});

it("pages older servers sequentially and stops on cancellation or a malformed response", async () => {
  const ends = ["2026-12-31", "2026-12-01", "2026-11-01"];
  const controller = new AbortController();
  const { signal } = controller;
  const legacy = vi.fn(async (date: string) => ({ daily: [{ date }] }));
  const result = await readStrengthHistory(ends, signal, legacy);
  expect(result.daily.map((r) => r.date)).toEqual([...ends].reverse());
  expect(legacy).toHaveBeenCalledTimes(3);
  await expect(
    readStrengthHistory(ends, signal, async () => null),
  ).rejects.toThrow("Missing daily");
  const cancel = vi.fn(async () => {
    controller.abort();
    return { daily: [] };
  });
  await expect(readStrengthHistory(ends, signal, cancel)).rejects.toMatchObject(
    { name: "AbortError" },
  );
  expect(cancel).toHaveBeenCalledOnce();
});

it("reuses a single week read and skips unobserved months in year comparisons", () => {
  const today = "2026-01-05";
  const week = volumeWindows("week", today, today);
  expect(strengthCalendarReads(week, true)).toEqual({
    currentEnds: [today],
    previousEnds: [],
    reuseCurrent: true,
  });
  const year = volumeWindows("year", today, today);
  expect(strengthCalendarReads(year, true)).toEqual({
    currentEnds: [today],
    previousEnds: ["2025-01-05"],
    reuseCurrent: false,
  });
  expect(strengthCalendarReads(year, false).previousEnds).toHaveLength(0);
});

it("distinguishes no rows from malformed successful responses", async () => {
  request
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ zones: [null] }])
    .mockResolvedValueOnce({});
  await expect(fetchChartRows("empty", {})).resolves.toEqual([]);
  await expect(fetchChartRows("invalid-zones", {})).rejects.toThrow(
    "Invalid chart series",
  );
  await expect(fetchChartRows("invalid-curve", {})).rejects.toThrow(
    "Invalid chart series",
  );
});

it("distinguishes an empty strength period from an invalid total or comparison", () => {
  const totals = { sessions: 0, totalSets: 0, totalVolumeKg: 0 };
  const summary = { current: totals, previous: totals, daily: [] };
  expect(validateStrengthSummary(null)).toBeNull();
  expect(validateStrengthSummary(summary)).toEqual(summary);
  expect(() => validateStrengthSummary({
    ...summary, current: { ...totals, totalVolumeKg: NaN },
  })).toThrow("Invalid strength summary");
  expect(() => validateStrengthSummary({
    ...summary, earlierDaily: [null as never],
  })).toThrow("Invalid strength summary");
});

it("retries failed dependencies without reloading usable cached or paused series", () => {
  const read = (status: number) => ({
    data: [{ value: 1 }],
    isError: true,
    isFetching: false,
    isPaused: false,
    isPlaceholderData: false,
    error: Object.assign(new Error(), { status }),
    refetch: vi.fn(),
  });
  const cached = read(503);
  const denied = read(403);
  const paused = { ...read(503), data: undefined, isPaused: true };
  const missing = { ...read(503), isPlaceholderData: true };
  expect(chartRetryAction([cached])).toBeUndefined();
  expect(chartRetryAction([paused])?.offline).toBe(true);
  expect(chartRetryAction([{ ...denied, isFetching: true }])?.retrying).toBe(true);
  const action = chartRetryAction([cached, denied, paused, missing]);
  expect(action?.offline).toBe(false);
  action?.onRetry();
  expect(denied.refetch).toHaveBeenCalledOnce();
  expect(missing.refetch).toHaveBeenCalledOnce();
  expect(cached.refetch).not.toHaveBeenCalled();
  expect(paused.refetch).not.toHaveBeenCalled();
});
