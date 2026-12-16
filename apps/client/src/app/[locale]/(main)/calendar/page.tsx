import { Suspense } from "react";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { HydrationBoundary } from "@tanstack/react-query";
import { prefetchCalendarServerState } from "@/server/calendar-server";
import { CalendarPageSkeleton } from "@/components/layout/MainPageSkeleton";
import { CalendarPageClient } from "./CalendarPageClient";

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
    <Suspense fallback={<CalendarPageSkeleton />}>
      <CalendarWithServerData urlDateParam={urlDateParam} />
    </Suspense>
  );
}
