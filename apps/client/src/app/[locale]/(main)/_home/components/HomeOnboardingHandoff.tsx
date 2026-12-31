"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight01Icon,
  Brain02Icon,
  Cancel01Icon,
  Link02Icon,
  Loading03Icon,
  RefreshIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { Button } from "@/components/ui/button";
import type { V2HomeRecentActivity } from "@/api/v2-home";
import {
  readOnboardingHomeHandoff,
  updateOnboardingHomeHandoff,
  type OnboardingHomeHandoff,
} from "@/app/[locale]/onboarding/onboarding-draft-storage";

const SYNC_BANNER_WINDOW_MS = 15 * 60 * 1000;

function formatProviderNames(providers: string[]): string {
  return providers
    .map((p) => {
      switch (p) {
        case "intervals_icu":
        case "intervals-icu":
          return "Intervals.icu";
        case "strava":
          return "Strava";
        case "garmin":
          return "Garmin";
        case "garmin_china":
        case "garmin-china":
          return "Garmin China";
        case "suunto":
          return "Suunto";
        case "wahoo":
          return "Wahoo";
        default:
          return p;
      }
    })
    .join(", ");
}

function hasBackgroundBackfillSource(handoff: OnboardingHomeHandoff): boolean {
  if (handoff.sourceMode === "file_upload" && handoff.uploadedFileCount > 0) {
    return true;
  }
  return handoff.connectedProviders.some(
    (p) =>
      p === "strava" ||
      p === "suunto" ||
      p === "wahoo" ||
      p === "intervals_icu" ||
      p === "intervals-icu",
  );
}

export function HomeOnboardingHandoff({
  recentActivity,
  hasActivePlan,
  onRefresh,
}: {
  recentActivity: V2HomeRecentActivity | null;
  hasActivePlan: boolean;
  onRefresh: () => Promise<unknown>;
}) {
  const t = useTranslations("HomeOnboardingHandoff");
  const publicDemo = usePublicDemo();
  const session = useViewerSession();
  const userId = session.data?.user?.id ?? null;

  const [handoff, setHandoff] = useState<OnboardingHomeHandoff | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!userId || publicDemo.active) {
      setHandoff(null);
      return;
    }
    setHandoff(readOnboardingHomeHandoff(userId));
  }, [publicDemo.active, userId]);

  if (publicDemo.active) return null;

  const syncWindowActive =
    handoff != null &&
    !handoff.dismissedSyncBanner &&
    hasBackgroundBackfillSource(handoff) &&
    Date.now() - Date.parse(handoff.completedAt) <= SYNC_BANNER_WINDOW_MS;

  const dismissSyncBanner = () => {
    updateOnboardingHomeHandoff(userId, { dismissedSyncBanner: true });
    setHandoff((prev) =>
      prev ? { ...prev, dismissedSyncBanner: true } : prev,
    );
  };

  const dismissConnectBanner = () => {
    updateOnboardingHomeHandoff(userId, { dismissedConnectBanner: true });
    setHandoff((prev) =>
      prev ? { ...prev, dismissedConnectBanner: true } : prev,
    );
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const goalLabels = (handoff?.primaryGoals ?? [])
    .map((goal) => t(`goals.${goal}`))
    .join(" · ");
  const daysText =
    handoff?.weeklyTrainingDays != null
      ? t("weeklyDays", { days: handoff.weeklyTrainingDays })
      : null;

  const starterPrompt = t("starterCoachPrompt", {
    goalSummary: goalLabels || t("defaultGoalSummary"),
    daysSummary: daysText || t("defaultDaysSummary"),
  });

  const showZeroActivityStarter = !recentActivity && !hasActivePlan;
  const showConnectBanner =
    showZeroActivityStarter && !handoff?.dismissedConnectBanner;

  if (!syncWindowActive && !showZeroActivityStarter) {
    return null;
  }

  const providerList = formatProviderNames(
    handoff?.connectedProviders.filter(
      (p) => p !== "garmin" && p !== "garmin_china" && p !== "garmin-china",
    ) ?? [],
  );

  return (
    <div className="mb-3 flex flex-col gap-2.5 sm:mb-4">
      {syncWindowActive ? (
        recentActivity ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="home-onboarding-first-activity-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card px-4 py-3 text-sm"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <HugeIcon
                icon={Tick02Icon}
                className="size-4 shrink-0 text-foreground"
                aria-hidden="true"
              />
              <span className="truncate text-foreground">
                {t("syncReadyTitle")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="default">
                <Link href={`/activities/${recentActivity.hashId}`}>
                  {t("viewFirstActivityReview")}
                  <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
                </Link>
              </Button>
              <button
                type="button"
                aria-label={t("dismiss")}
                onClick={dismissSyncBanner}
                className="rounded-control p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <HugeIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>
          </div>
        ) : (
          <div
            role="status"
            aria-live="polite"
            data-testid="home-onboarding-sync-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-muted/50 px-4 py-3 text-xs sm:text-sm"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <HugeIcon
                icon={Loading03Icon}
                className="size-4 shrink-0 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
              <span className="text-foreground">
                {providerList
                  ? t("syncingProviders", { providers: providerList })
                  : t("syncingUpload")}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
              >
                <HugeIcon
                  icon={RefreshIcon}
                  className={refreshing ? "mr-1.5 size-3.5 animate-spin" : "mr-1.5 size-3.5"}
                />
                {t("refresh")}
              </Button>
              <button
                type="button"
                aria-label={t("dismiss")}
                onClick={dismissSyncBanner}
                className="rounded-control p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <HugeIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>
          </div>
        )
      ) : null}

      {showZeroActivityStarter ? (
        <section
          data-testid="home-zero-activity-starter-card"
          className="rounded-card border border-border bg-card p-4 sm:p-5"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  {t("starterTitle")}
                </h2>
                {goalLabels || daysText ? (
                  <span className="inline-flex items-center gap-1 rounded-control border border-border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">
                    <HugeIcon icon={Brain02Icon} className="size-3.5" aria-hidden="true" />
                    <span>
                      {[goalLabels, daysText].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                ) : null}
              </div>
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
                {t("starterDescription")}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="default">
                <Link
                  href={`/ai-coach?prompt=${encodeURIComponent(starterPrompt)}`}
                >
                  {t("generateFirstPlanCta")}
                  <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/account/athlete-memory">
                  {t("editMemoryCta")}
                </Link>
              </Button>
            </div>
          </div>

          {showConnectBanner ? (
            <div
              data-testid="home-lightweight-connect-banner"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground"
            >
              <div className="flex items-center gap-2">
                <HugeIcon icon={Link02Icon} className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("connectBannerText")}</span>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/account#third-party-connections"
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {t("connectBannerAction")}
                </Link>
                <button
                  type="button"
                  aria-label={t("dismiss")}
                  onClick={dismissConnectBanner}
                  className="rounded-control p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <HugeIcon icon={Cancel01Icon} className="size-3.5" />
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
