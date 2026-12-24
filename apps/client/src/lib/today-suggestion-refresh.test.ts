import { afterEach, describe, expect, it, vi } from "vitest";
import { createTodaySuggestionRefetchInterval } from "./today-suggestion-refresh";

describe("today suggestion v3 refresh scheduler", () => {
  afterEach(() => vi.useRealTimers());

  it("never polls on IDLE, SYNCING, ERROR, or non-enabled access states (never 30s blind polling)", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-24T12:00:00Z"));
    const interval = createTodaySuggestionRefetchInterval();

    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 1000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "IDLE",
            suggestion: {
              generationToken: "tok-1",
              date: "2026-12-24",
              triggerReason: "DAY_ROLLOVER",
              generatedAt: "2026-12-24T08:00:00Z",
              hasUnreadUpdate: false,
              headline: "Steady",
              summary: "Steady",
              evidence: [{ code: "ACTIVITY_PROCESSING_PENDING", label: "ignored" }],
              primaryIntent: null,
            },
          },
        },
      }),
    ).toBe(false);

    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 2000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "SYNCING",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);

    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 3000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "ERROR",
            suggestion: null,
            retryAfter: "2026-12-24T12:01:00Z",
          },
        },
      }),
    ).toBe(false);

    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 4000,
          data: {
            version: 3,
            accessState: "ACCESS_DENIED",
            refreshState: "IDLE",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);

    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 5000,
          data: {
            version: 3,
            accessState: "AI_DISABLED",
            refreshState: "IDLE",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);

    expect(
      interval({ state: { status: "error", dataUpdatedAt: 6000 } }),
    ).toBe(false);
  });

  it("polls with bounded backoff ONLY while refreshState is GENERATING and resets on IDLE", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-24T12:00:00Z"));
    const interval = createTodaySuggestionRefetchInterval();
    const expectedDelays = [4_000, 8_000, 12_000, 20_000, 30_000];

    for (let i = 0; i < expectedDelays.length; i += 1) {
      expect(
        interval({
          state: {
            status: "success",
            dataUpdatedAt: (i + 1) * 1_000,
            data: {
              version: 3,
              accessState: "ENABLED",
              refreshState: "GENERATING",
              suggestion: null,
            },
          },
        }),
      ).toBe(expectedDelays[i]);
    }

    // 6th consecutive GENERATING delivery exhausts the retry budget
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 6_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "GENERATING",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);

    // An IDLE response resets the budget cleanly for a future refresh cycle
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 7_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "IDLE",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);

    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 8_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "GENERATING",
            suggestion: null,
            retryAfter: "2026-12-24T12:00:10Z",
          },
        },
      }),
    ).toBe(10_000);
  });

  it("resets generatingPolls on error, ERROR, or SYNCING so retrying after exhaustion resumes bounded polling", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-24T12:00:00Z"));
    const interval = createTodaySuggestionRefetchInterval();

    // Exhaust all 5 GENERATING polls
    for (let i = 1; i <= 6; i += 1) {
      interval({
        state: {
          status: "success",
          dataUpdatedAt: i * 1_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "GENERATING",
            suggestion: null,
          },
        },
      });
    }
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 7_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "GENERATING",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);

    // Transitioning through ERROR resets the poll counter
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 8_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "ERROR",
            suggestion: null,
          },
        },
      }),
    ).toBe(false);
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 9_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "GENERATING",
            suggestion: null,
          },
        },
      }),
    ).toBe(4_000);

    // Query error also resets the poll counter
    expect(
      interval({ state: { status: "error", dataUpdatedAt: 10_000 } }),
    ).toBe(false);
    expect(
      interval({
        state: {
          status: "success",
          dataUpdatedAt: 11_000,
          data: {
            version: 3,
            accessState: "ENABLED",
            refreshState: "GENERATING",
            suggestion: null,
          },
        },
      }),
    ).toBe(4_000);
  });
});
