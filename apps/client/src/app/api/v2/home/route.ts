import { NextRequest, NextResponse } from "next/server";
import {
  buildPublicDemoSetCookieHeader,
  type MintedPublicDemoSession,
} from "@/server/public-demo-session-server";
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
    let renewedSession: MintedPublicDemoSession | null = null;
    const response = await fetchV2HomeDirect(request.headers, locale, {
      onDemoSessionRenewed: (session) => {
        renewedSession = session;
      },
    });
    const nextResponse = NextResponse.json(response);
    if (renewedSession) {
      nextResponse.headers.append(
        "set-cookie",
        buildPublicDemoSetCookieHeader(
          (renewedSession as MintedPublicDemoSession).token,
          (renewedSession as MintedPublicDemoSession).expiresAt,
        ),
      );
    }
    return nextResponse;
  } catch (error) {
    if (error instanceof UpstreamUnauthorizedError) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    throw error;
  }
}
