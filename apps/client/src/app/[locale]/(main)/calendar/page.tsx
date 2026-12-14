import { Suspense } from "react";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { HydrationBoundary } from "@tanstack/react-query";
import { prefetchCalendarServerState } from "@/server/calendar-server";
import { CalendarPageClient } from "./CalendarPageClient";

function CalendarPageFallback() {
  return (
    <div
      aria-hidden="true"
      className="h-full min-h-80 flex-1 animate-pulse rounded-surface bg-surface"
    />
  );
}

type CalendarSearchParams = Record<string, string | string[] | undefined>;

async function CalendarWithServerData({
  urlDateParam,
}: {
  urlDateParam: string | null;
}) {
  const [requestHeaders, locale] = await Promise.all([
    headers(),
    getLocale(),
  ]);
  const { dehydratedState, anchorDate, initialWindow } =
    await prefetchCalendarServerState(requestHeaders, {
      urlDateParam,
      locale,
    });

  return (
    <HydrationBoundary state={dehydratedState}>
      <CalendarPageClient
        initialAnchorDate={anchorDate}
        initialWindow={initialWindow}
      />
    </HydrationBoundary>
  );
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams?: Promise<CalendarSearchParams>;
}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const rawDate = resolvedSearchParams?.date;
  const urlDateParam = Array.isArray(rawDate) ? (rawDate[0] ?? null) : (rawDate ?? null);

  return (
    <Suspense fallback={<CalendarPageFallback />}>
      <CalendarWithServerData urlDateParam={urlDateParam} />
    </Suspense>
  );
}
