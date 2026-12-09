"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Flag,
  MessageSquare,
  Target,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { addCalendarDays } from "@shared/plan-calendar";
import { fetchAthleteMemoryDocument } from "@/api/athlete-memory";
import {
  getCompetitionEvents,
  getCurrentCompetitionImpact,
} from "@/api/competition-events";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useUserProfile } from "@/hooks/useUserProfile";
import { Link } from "@/i18n/navigation";
import {
  getNaturalWeekDateKeys,
  resolveLocalTodayDateKey,
} from "@/lib/linked-workout-metrics";
import {
  extractAthleteMemorySummary,
  selectPrimaryUpcomingCompetition,
} from "@/lib/training-goals-summary";
import { resolveUserDisplayTimezone } from "@/lib/user-timezone";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

export function HomeGoalsBanner() {
  const t = useTranslations("V2HomePage.goalsBanner");
  const locale = useLocale();
  const coachPanel = useCoachPanel();
  const publicDemo = usePublicDemo();
  const [expanded, setExpanded] = useState(false);

  const { data: profile } = useUserProfile();
  const userTimeZone = resolveUserDisplayTimezone(profile?.timezone);
  const todayKey = useMemo(
    () => resolveLocalTodayDateKey(userTimeZone),
    [userTimeZone],
  );
  const thisWeekStart = useMemo(
    () => getNaturalWeekDateKeys(todayKey)[0] ?? todayKey,
    [todayKey],
  );
  const nextWeekEnd = useMemo(
    () => addCalendarDays(thisWeekStart, 13),
    [thisWeekStart],
  );
  const competitionRangeEnd = useMemo(
    () => addCalendarDays(todayKey, 365),
    [todayKey],
  );

  const enabled = !publicDemo.active;

  const competitionsQuery = useQuery({
    queryKey: ["home-goals", "competitions", todayKey, competitionRangeEnd],
    queryFn: () =>
      getCompetitionEvents(todayKey, competitionRangeEnd, "PLANNED"),
    enabled,
    staleTime: 60_000,
    retry: false,
  });

  const primaryCompetition = useMemo(
    () => selectPrimaryUpcomingCompetition(competitionsQuery.data, todayKey),
    [competitionsQuery.data, todayKey],
  );

  const competitionImpactQuery = useQuery({
    queryKey: [
      "home-goals",
      "competition-impact",
      thisWeekStart,
      nextWeekEnd,
      todayKey,
      locale,
    ],
    queryFn: () =>
      getCurrentCompetitionImpact({
        scopeType: "PLAN_EXECUTION",
        scopeStartDate: thisWeekStart,
        scopeEndDate: nextWeekEnd,
        anchorDate: todayKey,
        locale,
      }),
    enabled: enabled && Boolean(primaryCompetition),
    staleTime: 60_000,
    retry: false,
  });

  const impactSummary = useMemo(() => {
    const response = competitionImpactQuery.data;
    if (!response || response.status === "FAILED") return null;
    const strategy = response.result?.combinedImpact?.strategySummary?.trim();
    if (strategy) return strategy;
    const matched = primaryCompetition
      ? response.result?.eventAssessments?.find(
          (a) => a.eventId === primaryCompetition.event.id && a.relevant,
        )
      : null;
    return matched?.reasoningSummary?.trim() || null;
  }, [competitionImpactQuery.data, primaryCompetition]);

  const athleteMemoryQuery = useQuery({
    queryKey: ["athlete-memory", "document"],
    queryFn: fetchAthleteMemoryDocument,
    enabled,
    staleTime: 60_000,
    retry: false,
  });

  const memoryItems = useMemo(
    () => extractAthleteMemorySummary(athleteMemoryQuery.data?.markdown, 3),
    [athleteMemoryQuery.data?.markdown],
  );

  if (!enabled) return null;

  const isInitialLoading =
    (competitionsQuery.isPending && !competitionsQuery.data) ||
    (athleteMemoryQuery.isPending && !athleteMemoryQuery.data);
  if (isInitialLoading) return null;

  const handleTellCoachGoals = () => {
    coachPanel?.openWithPrompt({
      prompt: t("coachPrefill"),
      intent: "plan-goals",
      openReason: "home_goals_banner",
    });
  };

  // Empty state: single light prompt row
  if (!primaryCompetition && memoryItems.length === 0) {
    return (
      <Card
        data-testid="home-goals-banner-empty"
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
      >
        <div className="flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
          <Target className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{t("emptyPrompt")}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleTellCoachGoals}
            className="h-7 gap-1 px-2 text-caption text-foreground"
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            <span>{t("tellCoachCta")}</span>
          </Button>
          <Link
            href="/account/athlete-memory"
            className="rounded-control px-2 py-1 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {t("fillInCta")}
          </Link>
        </div>
      </Card>
    );
  }

  const countdownText = primaryCompetition
    ? primaryCompetition.countdownDays === 0
      ? t("raceToday")
      : t("countdownDays", { days: primaryCompetition.countdownDays })
    : null;

  return (
    <Card
      data-testid="home-goals-banner"
      className="flex flex-col gap-2 px-4 py-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-caption">
          {primaryCompetition ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Flag
                className="size-3.5 shrink-0 text-brand-text"
                aria-hidden="true"
              />
              <Link
                href="/competitions"
                className="truncate text-body font-semibold text-foreground hover:underline"
              >
                {primaryCompetition.event.title}
              </Link>
              <Badge variant="brand">
                {t(`importance.${primaryCompetition.event.importance}`)}
              </Badge>
              <span className="tabular-nums text-muted-foreground">
                {primaryCompetition.event.startDate.slice(0, 10)} ·{" "}
                {countdownText}
              </span>
              {impactSummary && !expanded ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="hidden max-w-xs truncate text-muted-foreground pc:inline">
                      · {impactSummary}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-sm">
                    {impactSummary}
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          ) : null}

          {primaryCompetition && memoryItems.length > 0 ? (
            <span
              aria-hidden="true"
              className="hidden h-3.5 w-px bg-track tablet:inline-block"
            />
          ) : null}

          {memoryItems.length > 0 ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {!primaryCompetition ? (
                <Target
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              ) : null}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="max-w-xs truncate text-foreground">
                    {memoryItems[0]}
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-sm">
                  {memoryItems[0]}
                </TooltipContent>
              </Tooltip>
              {memoryItems.length > 1 && !expanded ? (
                <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                  +{memoryItems.length - 1}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            aria-label={expanded ? t("collapse") : t("expand")}
            onClick={() => setExpanded((prev) => !prev)}
            className="h-7 gap-1 px-2 text-caption text-muted-foreground hover:text-foreground"
          >
            {expanded ? (
              <ChevronUp className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {expanded ? (
        <div
          data-testid="home-goals-banner-details"
          className="flex flex-col gap-2 rounded-control bg-surface p-3 text-caption"
        >
          {impactSummary ? (
            <p className="text-muted-foreground">{impactSummary}</p>
          ) : null}
          {memoryItems.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {memoryItems.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-foreground"
                >
                  <span
                    className="mt-2 size-1 shrink-0 rounded-badge bg-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">{item}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/competitions"
              className="text-caption font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {t("manageCompetitions")}
            </Link>
            <Link
              href="/account/athlete-memory"
              className="text-caption font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {t("editPreferences")}
            </Link>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
