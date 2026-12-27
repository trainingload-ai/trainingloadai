import type {
  TodaySuggestionAccessState,
  TodaySuggestionRefreshState,
} from "./ai-today-suggestion-contract";

const GENERATING_BACKOFF_MS = [4_000, 8_000, 12_000, 20_000, 30_000] as const;
const MAX_GENERATING_POLLS = GENERATING_BACKOFF_MS.length;
const MIN_POLL_MS = 2_000;
const MAX_POLL_MS = 30_000;

/**
 * Shared Web/App polling scheduler for Today Suggestion v3 responses:
 * - Reads explicit `accessState` and `refreshState` directly (never parses `evidence`).
 * - Never polls on `IDLE`, `SYNCING`, `ERROR`, or non-enabled access states.
 * - Bounded stepped backoff polling ONLY while `refreshState === "GENERATING"`.
 */
export function createTodaySuggestionRefetchInterval() {
  let updatedAt = 0;
  let generatingPolls = 0;

  return (query: {
    state: { data?: unknown; dataUpdatedAt: number; status?: string };
  }): number | false => {
    if (query.state.status === "error") {
      generatingPolls = 0;
      updatedAt = query.state.dataUpdatedAt;
      return false;
    }
    const data = query.state.data as
      | {
          accessState?: TodaySuggestionAccessState;
          refreshState?: TodaySuggestionRefreshState;
          retryAfter?: string | null;
        }
      | undefined;
    if (!data || data.accessState !== "ENABLED") {
      generatingPolls = 0;
      updatedAt = query.state.dataUpdatedAt;
      return false;
    }

    if (data.refreshState !== "GENERATING") {
      generatingPolls = 0;
      updatedAt = query.state.dataUpdatedAt;
      return false;
    }

    if (query.state.dataUpdatedAt !== updatedAt) {
      updatedAt = query.state.dataUpdatedAt;
      generatingPolls += 1;
    }
    if (generatingPolls > MAX_GENERATING_POLLS) {
      return false;
    }

    const backoff =
      GENERATING_BACKOFF_MS[
        Math.min(
          GENERATING_BACKOFF_MS.length - 1,
          Math.max(0, generatingPolls - 1),
        )
      ];
    const retryAfterMs = data.retryAfter ? Date.parse(data.retryAfter) : Number.NaN;
    if (Number.isFinite(retryAfterMs)) {
      const delta = retryAfterMs - Date.now();
      if (delta > 0) {
        return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, delta));
      }
    }
    return backoff;
  };
}
