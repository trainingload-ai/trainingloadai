import { NextRequest, NextResponse } from "next/server";
import { fetchActivityTimelineDirect } from "@/server/activities-server";

export async function GET(request: NextRequest) {
  const source = new URL(request.url).searchParams;
  const limitParam = source.get("limit");
  const result = await fetchActivityTimelineDirect(request.headers, {
    q: source.get("q") ?? undefined,
    sportType: source.get("sportType") ?? undefined,
    provider: source.get("provider") ?? undefined,
    cursor: source.get("cursor") ?? undefined,
    limit: limitParam !== null ? Number(limitParam) : undefined,
    startDate: source.get("startDate") ?? undefined,
    endDate: source.get("endDate") ?? undefined,
    minDuration: source.get("minDuration") ?? undefined,
    maxDuration: source.get("maxDuration") ?? undefined,
    minDistance: source.get("minDistance") ?? undefined,
    maxDistance: source.get("maxDistance") ?? undefined,
    timeZone: source.get("timeZone") ?? undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { message: result.errorMessage },
      { status: result.status },
    );
  }

  return NextResponse.json(result.data);
}
