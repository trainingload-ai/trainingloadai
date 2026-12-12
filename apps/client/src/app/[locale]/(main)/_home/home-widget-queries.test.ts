import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { isHomeWidgetQuery } from "./home-widget-queries";

it("refreshes the visible range once and expires cached home ranges only", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const visible = ["health-data", "overview", "35", "2026-12-12"];
  const inactive = [
    ["metric-history-weekDuration", "2026-11-01", "2026-12-13", "RUN"],
    ["fitness-metric-manual-history", "ftp", "CYCLING"],
    ["health-data", "intraday", "stress"],
    ["charts", "strength-summary", 7],
    ["charts-summary-rows", "distance", "day"],
    ["power/duration-curve", "CYCLING"],
    ["pmc", "vdot-forecast", "user"],
    queryKeys.pmc.data(),
    queryKeys.user.settings(),
  ];
  const unrelated = [["pmc", "other"], ["charts", "other"], ["calendar"]];
  for (const key of [visible, ...inactive, ...unrelated]) client.setQueryData(key, 1);
  const queryFn = vi.fn(async () => 2);
  const observer = new QueryObserver(client, { queryKey: visible, queryFn });
  const unsubscribe = observer.subscribe(() => {});
  try {
    await client.invalidateQueries({ predicate: isHomeWidgetQuery });
    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(visible)).toBe(2);
    for (const key of inactive) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of unrelated) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  } finally {
    unsubscribe();
    client.clear();
  }
});
