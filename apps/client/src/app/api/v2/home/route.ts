import { NextRequest, NextResponse } from "next/server";
import {
  fetchV2HomeDirect,
  hasSupportedSessionCookie,
  UpstreamUnauthorizedError,
} from "@/server/v2-home-server";

export async function GET(request: NextRequest) {
  if (!hasSupportedSessionCookie(request.headers)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const locale =
    request.nextUrl.searchParams.get("locale")?.trim() ||
    request.headers.get("x-lang")?.trim() ||
    "en";

  try {
    const response = await fetchV2HomeDirect(request.headers, locale);
    return NextResponse.json(response);
  } catch (error) {
    if (error instanceof UpstreamUnauthorizedError) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    throw error;
  }
}
