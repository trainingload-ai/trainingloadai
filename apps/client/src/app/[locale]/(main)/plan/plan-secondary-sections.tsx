"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { fetchCoachSessionsPage } from "@/api/ai-coach";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { formatShortMonthDay } from "./plan-overview-cards";
import type { PastWeekSummary } from "./plan-overview-model";
import pastWeeksStyles from "./plan-past-weeks.module.css";

export function PlanReviewsSection() {
  const t = useTranslations("V2PlanPage.overview.reviews");
  const coachPanel = useCoachPanel();
  const [scope, setScope] = useState<"all" | "weekly" | "monthly">("all");

  const reviewsQuery = useQuery({
    queryKey: ["ai-coach", "plan-review-digests", scope],
    queryFn: () =>
      fetchCoachSessionsPage(
        0,
        20,
        "review",
        scope === "all" ? undefined : scope,
      ),
    staleTime: 30_000,
  });

  const reviews = reviewsQuery.data?.items ?? [];

  return (
    <section aria-labelledby="plan-reviews-heading" className="flex flex-col">
      <SectionHeader
        title={<span id="plan-reviews-heading">{t("title")}</span>}
        action={
          <div
            role="group"
            aria-label={t("filterAria")}
            className="inline-flex items-center gap-1 rounded-control bg-muted p-1 text-caption"
          >
            {(["all", "weekly", "monthly"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={scope === item}
                onClick={() => setScope(item)}
                className={cn(
                  "rounded-control px-3 py-1 text-caption font-medium transition-colors",
                  scope === item
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(item)}
              </button>
            ))}
          </div>
        }
      />

      <Card className="p-4">
        {reviewsQuery.isLoading ? (
          <div className="flex justify-center py-8 text-muted-foreground">
            <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
          </div>
        ) : reviews.length === 0 ? (
          <p className="py-6 text-center text-caption text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {reviews.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  coachPanel.setSid(item.id);
                  coachPanel.setOpen(true);
                }}
                className="flex w-full flex-col gap-1 rounded-control bg-surface p-3 text-left transition-colors hover:bg-muted"
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant="outline" className="text-muted-foreground">
                      {item.reviewScope === "monthly"
                        ? t("monthly")
                        : t("weekly")}
                    </Badge>
                    <span className="truncate text-body font-semibold text-foreground">
                      {item.title || t("defaultTitle")}
                    </span>
                  </div>
                  <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                    {item.updatedAt.slice(0, 10)}
                  </span>
                </div>
                {item.lastReplyPreview || item.lastMessagePreview ? (
                  <p className="line-clamp-2 text-caption text-muted-foreground">
                    {item.lastReplyPreview || item.lastMessagePreview}
                  </p>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}

export function PlanPastWeeksSection({
  weeks,
  hasEarlier,
  loadingEarlier,
  onLoadEarlier,
}: {
  weeks: PastWeekSummary[];
  hasEarlier: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview.pastWeeks");

  if (weeks.length === 0 && !hasEarlier) {
    return null;
  }

  const totalDone = weeks.reduce((sum, w) => sum + w.completedCount, 0);
  const totalPlanned = weeks.reduce((sum, w) => sum + w.plannedCount, 0);
  const avgPct =
    totalPlanned > 0 ? Math.round((totalDone / totalPlanned) * 100) : 0;

  return (
    <details className={pastWeeksStyles.details}>
      <summary
        className={cn(
          pastWeeksStyles.summary,
          "flex flex-wrap items-center justify-between gap-3 p-4",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown
            className={cn(
              pastWeeksStyles.chevron,
              "size-4 shrink-0 text-muted-foreground",
            )}
            aria-hidden="true"
          />
          <span className="text-body font-semibold text-foreground">
            {t("title")}
          </span>
          {weeks.length > 0 ? (
            <span className="text-caption tabular-nums text-muted-foreground">
              {t("summary", { weeks: weeks.length, pct: avgPct })}
            </span>
          ) : null}
        </span>
        <span className="text-caption text-muted-foreground">
          {t("linkedOnlyHint")}
        </span>
      </summary>

      <div className="flex flex-col gap-3 px-4 pb-4">
        {weeks.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 tablet:grid-cols-3 pc:grid-cols-6">
            {weeks.map((week) => (
              <Link
                key={week.weekStart}
                href={`/calendar?date=${week.weekStart}`}
                className="flex flex-col gap-2 rounded-control bg-surface p-3 text-left tabular-nums transition-colors hover:bg-muted"
              >
                <span className="text-caption text-muted-foreground">
                  {formatShortMonthDay(locale, week.weekStart)} –{" "}
                  {formatShortMonthDay(locale, week.weekEnd)}
                </span>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-subheading font-semibold text-foreground">
                    {week.completedCount}/{week.plannedCount}
                  </span>
                  <span className="text-caption text-muted-foreground">
                    {week.completionRate}%
                  </span>
                </div>
                <div
                  className="h-1 overflow-hidden rounded-badge bg-track"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-badge bg-load"
                    style={{
                      width: `${Math.min(100, Math.max(0, week.completionRate))}%`,
                    }}
                  />
                </div>
                <span className="text-caption text-muted-foreground">
                  {t("loadSummary", {
                    actual: week.actualLoad,
                    planned: week.plannedLoad,
                  })}
                </span>
              </Link>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-caption text-muted-foreground">
            {t("jumpHint")}
          </span>
          {hasEarlier ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={loadingEarlier}
              onClick={onLoadEarlier}
            >
              {loadingEarlier ? t("loadingEarlier") : t("loadEarlier")}
            </Button>
          ) : (
            <span className="text-caption text-muted-foreground">
              {t("allLoaded")}
            </span>
          )}
        </div>
      </div>
    </details>
  );
}
