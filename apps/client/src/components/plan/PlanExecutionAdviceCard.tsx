"use client";

import {
  AiChat02Icon,
  BubbleChatIcon,
  Calendar03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { AccessGuardedLink } from "@deployment/managed-ui";
import {
  generatePlanExecutionAdvice,
  type PlanExecutionAdviceSurface,
} from "@/api/ai-plan-execution-advice";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { useDeviceTimezone } from "@/hooks/use-device-timezone";
import { useAiDataConsent } from "@/api/ai-data-consent";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import { featureAllowed, useFeatureAccess } from "@/api/feature-access";
import { isDefaultPlanContainerTitle } from "@shared/ai-coach-schema";

type PlanPresentation = {
  layout: "mobile" | "sidebar";
  planTitle: string;
  metrics: Array<{ label: string; value: string }>;
};

type PlanExecutionAdviceCardProps = {
  title: string;
  askLabel: string;
  askHref: string;
  surface: PlanExecutionAdviceSurface;
  anchorDate?: string;
  planId?: string | null;
  planWorkoutId?: string | null;
  activityId?: string | number | null;
  fallbackSummary: string;
  fallbackTags?: string[];
  className?: string;
  planPresentation?: PlanPresentation;
};

export function PlanExecutionAdviceCard({
  title,
  askLabel,
  askHref,
  surface,
  anchorDate,
  planId,
  planWorkoutId,
  activityId,
  fallbackSummary,
  fallbackTags = [],
  className = "space-y-3",
  planPresentation,
}: PlanExecutionAdviceCardProps) {
  const locale = useLocale();
  const titleId = useId();
  const tShared = useTranslations("SharedUI");
  const deviceTimezone = useDeviceTimezone();
  const consentRequired = useIsAiDataConsentRequired();
  const consent = useAiDataConsent({ enabled: consentRequired });
  const access = useFeatureAccess();
  const hasAiDataConsent = !consentRequired || consent.data?.granted === true;
  const hasPlanAdviceAccess = featureAllowed(access.data, "ai.planAdvice");
  const adviceKey = {
    surface,
    locale,
    anchorDate: anchorDate ?? null,
    planId: planId ?? null,
    planWorkoutId: planWorkoutId ?? null,
    activityId: activityId ?? null,
    fallbackSummary,
    fallbackTags,
    timezone: deviceTimezone,
  };
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.ai.planExecutionAdvice(adviceKey),
    queryFn: () =>
      generatePlanExecutionAdvice({
        surface,
        anchorDate,
        planId,
        planWorkoutId,
        activityId,
        fallbackSummary,
        fallbackTags,
        locale,
        timezone: deviceTimezone ?? undefined,
      }),
    enabled:
      deviceTimezone !== null &&
      (!consentRequired || consent.isFetchedAfterMount) &&
      hasPlanAdviceAccess,
    meta: { errorSurface: "silent" },
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const advicePending = hasAiDataConsent && isLoading;
  const summary = advicePending
    ? tShared("coachThinking")
    : data?.summary?.trim() || fallbackSummary;
  const tags = advicePending
    ? []
    : data?.tags?.length
      ? data.tags
      : fallbackTags;

  const visiblePlanTitle =
    planPresentation && !isDefaultPlanContainerTitle(planPresentation.planTitle)
      ? planPresentation.planTitle.trim()
      : null;

  if (planPresentation?.layout === "sidebar") {
    return (
      <section
        className={cn(
          "overflow-hidden rounded-card bg-card p-4 shadow-card",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-caption font-semibold uppercase text-brand-text">
              {title}
            </div>
            {visiblePlanTitle ? (
              <div className="mt-1 truncate text-caption font-medium text-muted-foreground">
                {visiblePlanTitle}
              </div>
            ) : null}
          </div>
          <AccessGuardedLink
            href={askHref}
            className="flex h-9 shrink-0 items-center justify-center gap-2 rounded-control bg-primary px-4 text-caption font-semibold text-primary-foreground transition-opacity active:opacity-80"
          >
            <HugeIcon icon={BubbleChatIcon} className="size-4" aria-hidden="true" />
            {askLabel}
          </AccessGuardedLink>
        </div>

        <p className="mt-3 line-clamp-3 text-body font-medium leading-5 text-foreground">
          {summary}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {planPresentation.metrics.map((metric) => (
            <div
              key={metric.label}
              className="min-w-0 rounded-control bg-surface px-3 py-2"
            >
              <div className="truncate text-caption font-medium text-muted-foreground">
                {metric.label}
              </div>
              <div className="mt-1 truncate text-caption font-semibold tabular-nums text-foreground">
                {metric.value}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }


  if (planPresentation) {
    return (
      <section
        aria-labelledby={titleId}
        className={cn("flex min-w-0 flex-col gap-3", className)}
      >
        <header className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="flex min-w-0 flex-1 items-center gap-2 text-body font-normal text-muted-foreground">
            <HugeIcon icon={Calendar03Icon} className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate" title={visiblePlanTitle ?? title}>
              {visiblePlanTitle ? `${title} · ${visiblePlanTitle}` : title}
            </span>
          </h2>
          <AccessGuardedLink
            href={askHref}
            className="flex h-9 shrink-0 items-center justify-center gap-2 rounded-control bg-primary px-4 text-caption font-semibold text-primary-foreground transition-opacity active:opacity-80"
          >
            <HugeIcon icon={BubbleChatIcon} className="size-4" aria-hidden="true" />
            {askLabel}
          </AccessGuardedLink>
        </header>
        <div className="flex min-h-[150px] flex-col justify-between gap-3 rounded-card bg-card p-4 shadow-card">
          <p role={advicePending ? "status" : undefined} className="line-clamp-5 text-body font-medium leading-5 text-foreground">
            {summary}
          </p>
          <dl className="grid grid-cols-3 gap-2">
            {planPresentation.metrics.map((metric) => (
              <div key={metric.label} className="min-w-0 rounded-control bg-surface px-3 py-2">
                <dt className="truncate text-caption font-medium text-muted-foreground">
                  {metric.label}
                </dt>
                <dd className="mt-1 truncate text-caption font-semibold tabular-nums text-foreground">
                  {metric.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    );
  }

  return (
    <section className={className}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-body font-semibold">
          <HugeIcon icon={AiChat02Icon} className="h-4 w-4 shrink-0 text-brand-text" />
          <span className="truncate">{title}</span>
        </div>
        <p className="mt-1 line-clamp-5 indent-[2em] text-body leading-5 text-muted-foreground">
          {summary}
        </p>
        {tags.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {tags.map((tag) => (
              <span
                key={tag}
                className="rounded-badge bg-muted px-2 py-1 text-caption text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <AccessGuardedLink
        href={askHref}
        className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-control bg-secondary px-4 text-body font-medium text-secondary-foreground transition-colors hover:bg-muted"
      >
        <HugeIcon icon={BubbleChatIcon} className="h-4 w-4" />
        {askLabel}
      </AccessGuardedLink>
    </section>
  );
}
