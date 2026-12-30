import type { UseQueryResult } from "@tanstack/react-query";
import { errorHttpStatus, runChartRead } from "@shared/runtime-reliability";
import { apiFetch, type ApiFetchOptions } from "@/lib/api";
import { ApiFetchError } from "@/lib/api-error";

export function fetchChartData<T = unknown>(
  url: string,
  options: ApiFetchOptions,
): Promise<T | undefined> {
  // Server requests belong to different users. Only queue in a browser.
  if (typeof window === "undefined") return apiFetch<T>(url, options);
  return runChartRead(
    options.signal,
    (signal) =>
      apiFetch<T>(url, { suppressErrorToast: true, ...options, signal }),
    15_000,
    () =>
      new ApiFetchError(
        "Chart request timed out",
        408,
        "TIMEOUT",
        undefined,
        true,
      ),
  );
}

// A failed background refresh may keep the same period's cached values,
// unless the server has explicitly revoked access.
export function chartReadDenied(error: unknown) {
  const status = errorHttpStatus(error);
  return status === 401 || status === 403;
}

type ChartRead = Pick<UseQueryResult,
  "data" | "error" | "isError" | "isPaused" | "isFetching" | "isPlaceholderData" | "refetch"
>;

// A multi-source card must retry all failed reads, leaving usable siblings alone.
export function chartRetryAction(reads: readonly ChartRead[]) {
  const failed = reads.filter((read) =>
    chartReadDenied(read.error) ||
    ((read.isError || read.isPaused) && (read.data == null || read.isPlaceholderData)),
  );
  if (!failed.length) return undefined;
  const online = failed.filter((read) => !read.isPaused);
  return {
    offline: !online.length,
    retrying: online.some((read) => read.isFetching),
    onRetry() {
      for (const read of online) {
        if (!read.isFetching) void read.refetch({ cancelRefetch: false });
      }
    },
  };
}

// Reject malformed successes at the query boundary. Rendering them as empty
// would conceal the failure and skip the chart's retry action.
export async function fetchChartRows<T extends object[] = object[]>(
  url: string,
  options: ApiFetchOptions,
): Promise<T | []> {
  const rows = await fetchChartData<T>(url, options);
  if (rows == null) return [];
  if (
    !isRowList(rows) ||
    rows.some((row) => "zones" in row && !isRowList(row.zones))
  ) {
    throw new Error("Invalid chart series");
  }
  return rows;
}

function isRowList(value: unknown): value is object[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item != null && typeof item === "object" && !Array.isArray(item),
    )
  );
}
