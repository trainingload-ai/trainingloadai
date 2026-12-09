import { afterEach, describe, expect, it, vi } from "vitest";
import { createTodaySuggestionRefetchInterval } from "./today-suggestion-refresh";

describe("today guidance transport refresh", () => {
  afterEach(() => vi.useRealTimers());

  it("waits until server validUntil instead of polling every 120s in steady state", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-11-18T12:00:00Z"));
    const interval = createTodaySuggestionRefetchInterval();
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: Date.now(),
          data: {
            suggestionId: "steady-1",
            validUntil: "2026-11-18T16:00:00Z",
            delivery: { state: "READY" },
          },
        },
      }),
    ).toBe(4 * 60 * 60 * 1000);
  });

  it("stops polling transient fallbacks after five deliveries and never polls on errors", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-11-18T12:00:00Z"));
    const interval = createTodaySuggestionRefetchInterval();
    for (let delivery = 1; delivery <= 4; delivery++) {
      expect(
        interval({
          state: {
            status: "success",
            dataUpdatedAt: delivery * 1000,
            data: {
              suggestionId: "fallback-1",
              validUntil: "2026-11-18T12:00:30Z",
              delivery: { state: "FACT_FALLBACK" },
            },
          },
        }),
      ).toBe(30_000);
    }
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 5000,
          data: {
            suggestionId: "fallback-1",
            validUntil: "2026-11-18T12:00:30Z",
            delivery: { state: "FACT_FALLBACK" },
          },
        },
      }),
    ).toBe(false);
    expect(
      interval({ state: { status: "error", dataUpdatedAt: 6000 } }),
    ).toBe(false);
  });
});
