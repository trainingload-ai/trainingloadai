import { NextRequest, NextResponse } from "next/server";
import { fetchActivitiesFeedDirect } from "@/server/activities-server";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const pageParam = url.searchParams.get("page");
  const perPageParam = url.searchParams.get("perPage");
  const result = await fetchActivitiesFeedDirect(request.headers, {
    q: url.searchParams.get("q") ?? undefined,
    sportType: url.searchParams.get("sportType") ?? undefined,
    provider: url.searchParams.get("provider") ?? undefined,
    startDate: url.searchParams.get("startDate") ?? undefined,
    endDate: url.searchParams.get("endDate") ?? undefined,
    minDuration: url.searchParams.get("minDuration") ?? undefined,
    maxDuration: url.searchParams.get("maxDuration") ?? undefined,
    minDistance: url.searchParams.get("minDistance") ?? undefined,
    maxDistance: url.searchParams.get("maxDistance") ?? undefined,
    orderBy: url.searchParams.get("orderBy") ?? undefined,
    orderDirection:
      (url.searchParams.get("orderDirection") as "asc" | "desc" | null) ??
      undefined,
    timeZone: url.searchParams.get("timeZone") ?? undefined,
    page: pageParam !== null ? Number(pageParam) : undefined,
    perPage: perPageParam !== null ? Number(perPageParam) : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { message: result.errorMessage },
      { status: result.status },
    );
  }

  return NextResponse.json(result.data);
}
