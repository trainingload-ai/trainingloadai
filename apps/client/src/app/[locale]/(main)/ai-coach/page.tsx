import { Suspense } from "react";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import {
  dehydrate,
  HydrationBoundary,
  QueryClient,
} from "@tanstack/react-query";
import {
  AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
  queryKeys,
} from "@/lib/query-keys";
import { isAiDataConsentRequired } from "@/api/runtime-capabilities-shared";
import { fetchAiCoachPageServerData } from "@/server/ai-coach-server";
import { AiCoachClientLoader } from "./ai-coach-client-loader";
import { AiCoachPageSkeleton } from "./coach-page-skeleton";

type AiCoachSearchParams = {
  sid?: string | string[];
};

function firstSearchParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

async function AiCoachWithServerData({
  params,
  searchParams,
}: {
  params?: Promise<{ locale?: string }>;
  searchParams?: Promise<AiCoachSearchParams>;
}) {
  const [resolvedParams, resolvedSearchParams, requestHeaders] =
    await Promise.all([
      params ?? Promise.resolve(undefined),
      searchParams ?? Promise.resolve(undefined),
      headers(),
    ]);
  const locale = resolvedParams?.locale ?? (await getLocale());
  const rawSid = firstSearchParam(resolvedSearchParams?.sid);
  const serverData = await fetchAiCoachPageServerData(requestHeaders, {
    sid: rawSid,
    locale,
  });

  const queryClient = new QueryClient();
  const updatedAt = Date.now();

  if (serverData.runtimeCapabilities) {
    queryClient.setQueryData(
      ["runtime-capabilities"],
      serverData.runtimeCapabilities,
      { updatedAt },
    );
  }
  if (serverData.aiDataConsent) {
    queryClient.setQueryData(
      queryKeys.ai.dataConsent(),
      serverData.aiDataConsent,
      { updatedAt },
    );
  }
  if (serverData.sessions) {
    queryClient.setQueryData(
      AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
      serverData.sessions,
      { updatedAt },
    );
  }
  const consentRequired = isAiDataConsentRequired(
    serverData.runtimeCapabilities,
  );
  const hasAiDataConsent =
    !consentRequired || serverData.aiDataConsent?.granted === true;

  if (hasAiDataConsent && serverData.sid && serverData.messages !== undefined) {
    queryClient.setQueryData(
      queryKeys.aiCoach.messages(serverData.sid),
      serverData.messages,
      { updatedAt },
    );
  }

  const initialPreviewMessages =
    hasAiDataConsent &&
    Array.isArray(serverData.messages) &&
    serverData.messages.length > 0
      ? serverData.messages
      : undefined;

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AiCoachClientLoader
        initialRuntimeCapabilities={serverData.runtimeCapabilities}
        initialMessages={initialPreviewMessages}
      />
    </HydrationBoundary>
  );
}

/**
 * Streams the coach skeleton immediately while prefetching runtime
 * capabilities, AI consent, sidebar sessions, and active `?sid` messages in
 * parallel on the server.
 */
export default function AiCoachPage({
  params,
  searchParams,
}: {
  params?: Promise<{ locale?: string }>;
  searchParams?: Promise<AiCoachSearchParams>;
}) {
  return (
    <Suspense fallback={<AiCoachPageSkeleton />}>
      <AiCoachWithServerData params={params} searchParams={searchParams} />
    </Suspense>
  );
}
