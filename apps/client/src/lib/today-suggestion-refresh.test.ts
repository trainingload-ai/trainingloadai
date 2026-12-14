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

  it("AS07: respects server retryAt cooldown and does not reset retry budget when suggestionId flips between fallback and cooldown", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-13T12:00:00Z"));
    const interval = createTodaySuggestionRefetchInterval();

    // 1. Initial fallback
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 1000,
          data: {
            suggestionId: "fallback-a",
            validUntil: "2026-12-13T12:01:00Z",
            delivery: { state: "FACT_FALLBACK", reasonCode: "UPSTREAM_ERROR" },
          },
        },
      }),
    ).toBe(60_000);

    // 2. Cooldown with suggestionId change and 14-minute retryAt (> 60s validUntil)
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 2000,
          data: {
            suggestionId: "cooldown-b",
            validUntil: "2026-12-13T12:01:00Z",
            retryAt: "2026-12-13T12:14:00Z",
            delivery: { state: "FACT_FALLBACK", reasonCode: "RETRY_COOLDOWN" },
          },
        },
      }),
    ).toBe(14 * 60_000);

    // 3 & 4: Alternating IDs still count toward the same 5-delivery budget
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 3000,
          data: {
            suggestionId: "fallback-c",
            validUntil: "2026-12-13T12:01:00Z",
            retryAt: "2026-12-13T12:05:00Z",
            delivery: { state: "FACT_FALLBACK", reasonCode: "UPSTREAM_ERROR" },
          },
        },
      }),
    ).toBe(5 * 60_000);
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 4000,
          data: {
            suggestionId: "cooldown-d",
            validUntil: "2026-12-13T12:01:00Z",
            retryAt: "2026-12-13T12:10:00Z",
            delivery: { state: "FACT_FALLBACK", reasonCode: "RETRY_COOLDOWN" },
          },
        },
      }),
    ).toBe(10 * 60_000);

    // 5. Budget exhausted on 5th transient delivery regardless of new suggestionId
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 5000,
          data: {
            suggestionId: "fallback-e",
            validUntil: "2026-12-13T12:01:00Z",
            retryAt: "2026-12-13T12:15:00Z",
            delivery: { state: "FACT_FALLBACK", reasonCode: "RETRY_COOLDOWN" },
          },
        },
      }),
    ).toBe(false);

    // A healthy delivery resets the transient budget
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 6000,
          data: {
            suggestionId: "steady-ok",
            validUntil: "2026-12-13T15:00:00Z",
            delivery: { state: "GENERATED", reasonCode: "GENERATED" },
          },
        },
      }),
    ).toBe(3 * 60 * 60_000);
  });
});
