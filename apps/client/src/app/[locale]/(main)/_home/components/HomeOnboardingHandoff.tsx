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

/**
 * Pure eligibility predicate for replacing the Today Suggestion slot with the
 * Zero-Activity Starter Card:
 * - Lifetime history check (`recentActivity` comes from all-time latest activity,
 *   unbounded by 7/30d windows — any historical activity ever => false).
 * - Plan check (any active plan or scheduled training workout => false).
 */
export function shouldShowHomeZeroActivityStarter({
  publicDemoActive,
  recentActivity,
  hasTrainingPlan,
  isActivePlanError = false,
  isRecentActivityError = false,
  isHomeVerificationError = false,
  isVerifyingEmptyInitialData = false,
}: {
  publicDemoActive: boolean;
  recentActivity: V2HomeRecentActivity | null;
  hasTrainingPlan: boolean;
  isActivePlanError?: boolean;
  isRecentActivityError?: boolean;
  isHomeVerificationError?: boolean;
  isVerifyingEmptyInitialData?: boolean;
}): boolean {
  if (publicDemoActive) return false;
  if (isActivePlanError) return false;
  if (isRecentActivityError) return false;
  if (isHomeVerificationError) return false;
  if (isVerifyingEmptyInitialData) return false;
  if (recentActivity != null) return false;
  if (hasTrainingPlan) return false;
  return true;
}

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

/**
 * Rendered directly inside the Today Suggestion card slot (`HomeSuggestionCardStack`
 * `replacementCard`) when the user has 0 historical activities and no training plan.
 */
export function HomeOnboardingStarterSlot({
  recentActivity,
  hasTrainingPlan,
  isRecentActivityError = false,
  isHomeVerificationError = false,
  isVerifyingEmptyInitialData = false,
  onRefresh,
}: {
  recentActivity: V2HomeRecentActivity | null;
  hasTrainingPlan: boolean;
  isRecentActivityError?: boolean;
  isHomeVerificationError?: boolean;
  isVerifyingEmptyInitialData?: boolean;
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

  if (
    !shouldShowHomeZeroActivityStarter({
      publicDemoActive: publicDemo.active,
      recentActivity,
      hasTrainingPlan,
      isRecentActivityError,
      isHomeVerificationError,
      isVerifyingEmptyInitialData,
    })
  ) {
    return null;
  }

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

  const providerList = formatProviderNames(
    handoff?.connectedProviders.filter(
      (p) => p !== "garmin" && p !== "garmin_china" && p !== "garmin-china",
    ) ?? [],
  );

  if (syncWindowActive) {
    return (
      <article
        role="status"
        aria-live="polite"
        data-testid="home-onboarding-sync-banner"
        className="flex min-h-[132px] w-full min-w-0 flex-1 flex-col justify-between gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <HugeIcon
              icon={Loading03Icon}
              className="size-4 shrink-0 animate-spin text-muted-foreground"
              aria-hidden="true"
            />
            <span className="text-body font-medium text-foreground">
              {providerList
                ? t("syncingProviders", { providers: providerList })
                : t("syncingUpload")}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-8 rounded-control px-3 text-caption font-medium"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              <HugeIcon
                icon={RefreshIcon}
                className={
                  refreshing ? "mr-1 size-4 animate-spin" : "mr-1 size-4"
                }
              />
              {t("refresh")}
            </Button>
            <button
              type="button"
              aria-label={t("dismiss")}
              onClick={dismissSyncBanner}
              className="rounded-control p-2 text-muted-foreground/60 transition-colors hover:text-foreground"
            >
              <HugeIcon icon={Cancel01Icon} className="size-4" />
            </button>
          </div>
        </div>
        <p className="text-caption text-muted-foreground">
          {t("starterDescription")}
        </p>
      </article>
    );
  }

  const goalLabels = (handoff?.primaryGoals ?? [])
    .map((goal) => t(`goals.${goal}`))
    .join(" · ");

  const starterPrompt = t("starterCoachPrompt", {
    goalSummary: goalLabels || t("defaultGoalSummary"),
  });

  const showConnectBanner = !handoff?.dismissedConnectBanner;

  return (
    <article
      data-testid="home-zero-activity-starter-card"
      className="flex min-h-[132px] w-full min-w-0 flex-1 flex-col justify-between gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-subheading font-semibold tracking-tight text-foreground">
              {t("starterTitle")}
            </h3>
            {goalLabels ? (
              <span className="inline-flex items-center gap-1 rounded-control bg-brand-soft px-2 py-1 text-caption font-medium text-brand-text">
                <HugeIcon
                  icon={Brain02Icon}
                  className="size-3.5 text-brand-text"
                  aria-hidden="true"
                />
                <span>{goalLabels}</span>
              </span>
            ) : null}
          </div>
          <p className="text-body text-muted-foreground">
            {t("starterDescription")}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            asChild
            variant="default"
            className="h-8 rounded-control px-3 text-caption font-medium"
          >
            <Link
              href={`/ai-coach?prompt=${encodeURIComponent(starterPrompt)}`}
            >
              {t("generateFirstPlanCta")}
              <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Link>
          </Button>
          <Button
            asChild
            variant="ghost"
            className="h-8 rounded-control px-3 text-caption font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          >
            <Link href="/account/athlete-memory">{t("editMemoryCta")}</Link>
          </Button>
        </div>
      </div>

      {showConnectBanner ? (
        <div
          data-testid="home-lightweight-connect-banner"
          className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground"
        >
          <div className="flex min-w-0 items-center gap-2">
            <HugeIcon
              icon={Link02Icon}
              className="size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">{t("connectBannerText")}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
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
              className="rounded-control p-1 text-muted-foreground/60 transition-colors hover:text-foreground"
            >
              <HugeIcon icon={Cancel01Icon} className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

/**
 * Lightweight post-onboarding first-activity arrival banner rendered only when
 * the user already has an activity (and therefore sees the normal Today
 * Suggestion card, not the Zero-Activity Starter slot).
 */
export function HomeOnboardingHandoff({
  recentActivity,
}: {
  recentActivity: V2HomeRecentActivity | null;
  hasActivePlan?: boolean;
  onRefresh?: () => Promise<unknown>;
}) {
  const t = useTranslations("HomeOnboardingHandoff");
  const publicDemo = usePublicDemo();
  const session = useViewerSession();
  const userId = session.data?.user?.id ?? null;
  const [handoff, setHandoff] = useState<OnboardingHomeHandoff | null>(null);

  useEffect(() => {
    if (!userId || publicDemo.active) {
      setHandoff(null);
      return;
    }
    setHandoff(readOnboardingHomeHandoff(userId));
  }, [publicDemo.active, userId]);

  if (publicDemo.active || !recentActivity) return null;

  const syncWindowActive =
    handoff != null &&
    !handoff.dismissedSyncBanner &&
    hasBackgroundBackfillSource(handoff) &&
    Date.now() - Date.parse(handoff.completedAt) <= SYNC_BANNER_WINDOW_MS;

  if (!syncWindowActive) return null;

  const dismissSyncBanner = () => {
    updateOnboardingHomeHandoff(userId, { dismissedSyncBanner: true });
    setHandoff((prev) =>
      prev ? { ...prev, dismissedSyncBanner: true } : prev,
    );
  };

  return (
    <div className="mb-4 pc:mb-5">
      <div
        role="status"
        aria-live="polite"
        data-testid="home-onboarding-first-activity-banner"
        className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-card p-3 text-body shadow-card sm:p-4 pc:px-5 pc:py-4"
      >
        <div className="flex min-w-0 items-center gap-2">
          <HugeIcon
            icon={Tick02Icon}
            className="size-4 shrink-0 text-brand-text"
            aria-hidden="true"
          />
          <span className="truncate text-foreground">
            {t("syncReadyTitle")}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            asChild
            variant="default"
            className="h-8 rounded-control px-3 text-caption font-medium"
          >
            <Link href={`/activities/${recentActivity.hashId}`}>
              {t("viewFirstActivityReview")}
              <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Link>
          </Button>
          <button
            type="button"
            aria-label={t("dismiss")}
            onClick={dismissSyncBanner}
            className="rounded-control p-2 text-muted-foreground/60 transition-colors hover:text-foreground"
          >
            <HugeIcon icon={Cancel01Icon} className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
