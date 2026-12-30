"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { AlertCircleIcon, RefreshIcon } from "@hugeicons/core-free-icons";
import type { CoachMessageRow } from "@/api/ai-coach";
import { HugeIcon } from "@/components/ui/huge-icon";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import { AiCoachPageSkeleton } from "./coach-page-skeleton";
import { CoachInitialTranscriptPreview } from "./coach-initial-transcript-preview";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
  type RuntimeCapabilitySnapshot,
} from "@/api/runtime-capabilities";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";
import { DesktopCoachCapabilityState } from "./desktop-coach-capability-state";

const CoachInitialPreviewContext = createContext<
  CoachMessageRow[] | undefined
>(undefined);

function CoachDynamicFallback() {
  const initialMessages = useContext(CoachInitialPreviewContext);
  if (initialMessages?.length) {
    return <CoachInitialTranscriptPreview rows={initialMessages} />;
  }
  return <AiCoachPageSkeleton />;
}

const subscribeNoop = () => () => {};
const getClientHydratedSnapshot = () => true;
const getServerHydratedSnapshot = () => false;

const loadAiCoachClient = () =>
  import("./coach-client").then((module) => module.AiCoachClient);

let coachClientPreloadPromise: Promise<unknown> | null = null;

/**
 * Starts downloading the `coach-client` chunk without waiting for client-side
 * `/api/runtime/capabilities` resolution to complete.
 */
export function preloadAiCoachClientChunk(
  loader: () => Promise<unknown> = loadAiCoachClient,
): Promise<unknown> | null {
  if (typeof window === "undefined") return null;
  if (!coachClientPreloadPromise) {
    coachClientPreloadPromise = Promise.resolve(loader()).catch(() => {
      coachClientPreloadPromise = null;
    });
  }
  return coachClientPreloadPromise;
}

/** Test-only helper to reset the module-level preload memo. */
export function resetAiCoachClientPreloadForTests() {
  coachClientPreloadPromise = null;
}

const AiCoachClient = dynamic(loadAiCoachClient, {
  ssr: false,
  loading: CoachDynamicFallback,
});

export function AiCoachClientLoader({
  initialRuntimeCapabilities,
  initialMessages,
  preloadChunk = preloadAiCoachClientChunk,
}: {
  initialRuntimeCapabilities?: RuntimeCapabilitySnapshot;
  initialMessages?: CoachMessageRow[];
  preloadChunk?: () => Promise<unknown> | null;
} = {}) {
  const runtime = useRuntimeCapabilities();
  const effectiveRuntimeData = runtime.data ?? initialRuntimeCapabilities;
  const capability = effectiveRuntimeData?.capabilities.ai;
  const { isDesktopSelfHost } = useRuntimeEnvironment();
  const t = useTranslations("AiCoachPage.transcript");
  const tSetup = useTranslations("AiCoachPage.setup");

  // Streaming SSR shell components (e.g. PersonalFocusSync) can populate the
  // shared QueryClient runtime-capabilities cache before ai-coach's async
  // RouteIntlProvider subtree hydrates. Keep SSR and the initial hydration pass
  // locked to the same deterministic tree (either prefetched transcript preview
  // or skeleton) so client hydration never diverges (React #418).
  const isClientHydrated = useSyncExternalStore(
    subscribeNoop,
    getClientHydratedSnapshot,
    getServerHydratedSnapshot,
  );

  // Kick off the `coach-client` dynamic chunk fetch immediately unless AI is
  // already confirmed unavailable (or the runtime capability request errored).
  const shouldPreloadCoachChunk =
    !runtime.isError &&
    (!capability || runtimeCapabilityAvailable(capability));

  useEffect(() => {
    if (!shouldPreloadCoachChunk) return;
    void preloadChunk();
  }, [preloadChunk, shouldPreloadCoachChunk]);

  const initialCapability = initialRuntimeCapabilities?.capabilities.ai;
  const canShowInitialPreview =
    Boolean(initialMessages?.length) &&
    (!initialCapability || runtimeCapabilityAvailable(initialCapability));
  const pendingFallback = canShowInitialPreview ? (
    <CoachInitialTranscriptPreview rows={initialMessages!} />
  ) : (
    <AiCoachPageSkeleton />
  );

  const capabilitiesPending =
    !isClientHydrated ||
    (Boolean(runtime.isPending) && !effectiveRuntimeData && !runtime.isError);
  if (isDesktopSelfHost && !runtimeCapabilityAvailable(capability)) {
    return (
      <DesktopCoachCapabilityState
        capability={capability}
        loading={runtime.isPending && !effectiveRuntimeData}
        onRetry={() => void runtime.refetch()}
      />
    );
  }
  if (capabilitiesPending) {
    return pendingFallback;
  }
  if (!runtimeCapabilityAvailable(capability)) {
    const selfHosted =
      effectiveRuntimeData?.deployment === "self-host" ||
      (!runtime.isError &&
        isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE));
    const confirmedDisabled = !runtime.isError && Boolean(capability);
    return (
      <main className="flex h-full min-h-[24rem] items-center justify-center p-6">
        <section
          className="w-full max-w-xl rounded-card bg-card p-4 text-body shadow-card"
          role="status"
          aria-live="polite"
        >
          <div className="flex gap-2">
            <HugeIcon
              icon={AlertCircleIcon}
              aria-hidden="true"
              className="mt-1 h-4 w-4 shrink-0 text-warning"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="text-sm font-medium text-foreground">
                {selfHosted && confirmedDisabled
                  ? t("titleAccessRequired")
                  : t("titleModelUnavailable")}
              </h1>
              <p className="text-sm leading-6 text-muted-foreground">
                {selfHosted && confirmedDisabled
                  ? t("reasonAccessRequired")
                  : t("reasonServer")}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            {selfHosted && confirmedDisabled ? (
              <Button asChild size="sm">
                <Link href="/settings#self-host-ai">
                  {tSetup("configure")}
                </Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              disabled={runtime.isFetching}
              onClick={() => void runtime.refetch()}
            >
              <HugeIcon
                icon={RefreshIcon}
                aria-hidden="true"
                className={
                  runtime.isFetching
                    ? "h-3.5 w-3.5 animate-spin"
                    : "h-3.5 w-3.5"
                }
              />
              {t("retry")}
            </Button>
          </div>
        </section>
      </main>
    );
  }
  return (
    <CoachInitialPreviewContext.Provider
      value={canShowInitialPreview ? initialMessages : undefined}
    >
      <AiCoachClient />
    </CoachInitialPreviewContext.Provider>
  );
}
