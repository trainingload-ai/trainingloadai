"use client";

import { useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { AlertCircleIcon, RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { AiCoachPageSkeleton } from "./coach-page-skeleton";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { Button } from "@/components/ui/button";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";
import { DesktopCoachCapabilityState } from "./desktop-coach-capability-state";

const subscribeNoop = () => () => {};
const getClientHydratedSnapshot = () => true;
const getServerHydratedSnapshot = () => false;

const AiCoachClient = dynamic(
  () => import("./coach-client").then((module) => module.AiCoachClient),
  {
    ssr: false,
    loading: AiCoachPageSkeleton,
  },
);

export function AiCoachClientLoader() {
  const runtime = useRuntimeCapabilities();
  const capability = runtime.data?.capabilities.ai;
  const { isDesktopSelfHost } = useRuntimeEnvironment();
  const t = useTranslations("AiCoachPage.transcript");
  // Streaming SSR shell components (e.g. PersonalFocusSync) can populate the
  // shared QueryClient runtime-capabilities cache before ai-coach's async
  // RouteIntlProvider subtree hydrates. Keep SSR and the initial hydration pass
  // locked to the same skeleton so client hydration never diverges (React #418).
  const isClientHydrated = useSyncExternalStore(
    subscribeNoop,
    getClientHydratedSnapshot,
    getServerHydratedSnapshot,
  );
  const capabilitiesPending =
    !isClientHydrated ||
    (Boolean(runtime.isPending) && !runtime.data && !runtime.isError);
  if (isDesktopSelfHost && !runtimeCapabilityAvailable(capability)) {
    return (
      <DesktopCoachCapabilityState
        capability={capability}
        loading={runtime.isPending}
        onRetry={() => void runtime.refetch()}
      />
    );
  }
  if (capabilitiesPending) {
    return <AiCoachPageSkeleton />;
  }
  if (!runtimeCapabilityAvailable(capability)) {
    const selfHosted =
      runtime.data?.deployment === "self-host" ||
      (!runtime.isError && Boolean(process.env.NEXT_PUBLIC_SELF_HOST_MODE));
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
          <div className="mt-3 flex justify-end">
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
  return <AiCoachClient />;
}
