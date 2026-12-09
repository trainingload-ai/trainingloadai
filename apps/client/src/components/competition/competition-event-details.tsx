"use client";

import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  getCurrentCompetitionImpact,
  type CompetitionEvent,
  type CompetitionEventImpactAssessment,
  type CompetitionImpactResponse,
} from "@/api/competition-events";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { competitionImportanceGrade } from "@/components/calendar/calendar-schedule-model";

function localTodayYmd() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function parseLocalYmd(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function DetailItem({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <div className={cn("border-b border-border/60 pb-2", className)}>
      <dt className="text-mobile-caption pc:text-xs text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}

function CompetitionImpactSummary({
  className,
  eventImpact,
  impactResponse,
  isError,
  isPending,
}: {
  className?: string;
  eventImpact?: CompetitionEventImpactAssessment;
  impactResponse?: CompetitionImpactResponse;
  isError: boolean;
  isPending: boolean;
}) {
  const t = useTranslations("CompetitionEvents");
  const locale = useLocale();
  const isFallback = impactResponse?.status === "FALLBACK";
  const confidence = eventImpact?.confidence ?? impactResponse?.confidence ?? 0;
  const impactLevel =
    eventImpact?.currentImpactLevel ??
    impactResponse?.result.combinedImpact.overallLevel;
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
  });
  const formatYmd = (value: string) => {
    const date = parseLocalYmd(value);
    return date ? dateFormatter.format(date) : value;
  };
  const summary =
    eventImpact?.relevant === false
      ? t(isFallback ? "impact.fallbackNotRelevant" : "impact.notRelevant")
      : isFallback
        ? t("impact.fallbackSummary")
        : eventImpact?.reasoningSummary ||
          impactResponse?.result.combinedImpact.strategySummary;

  return (
    <section className={cn("border-t border-border pt-4", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold">{t("impact.title")}</h3>
        {impactResponse ? (
          <span className="text-mobile-caption text-muted-foreground pc:text-xs">
            {isFallback ? t("impact.fallbackLabel") : t("impact.automatic")}
          </span>
        ) : null}
      </div>

      {isPending ? (
        <p
          aria-live="polite"
          className="mt-2 text-mobile-caption text-muted-foreground pc:text-xs"
        >
          {t("impact.loading")}
        </p>
      ) : isError || !impactResponse ? (
        <p className="mt-2 text-mobile-caption leading-5 text-muted-foreground pc:text-xs">
          {t("impact.unavailable")}
        </p>
      ) : (
        <div className="mt-3 rounded-md bg-neutral-100 px-3 py-3 dark:bg-muted/45">
          <p className="break-words text-sm leading-6">
            {summary || t("impact.unavailable")}
          </p>

          {impactLevel || eventImpact?.influenceWindow || confidence > 0 ? (
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-border/70 pt-3">
              {impactLevel ? (
                <div>
                  <dt className="text-mobile-caption text-muted-foreground pc:text-xs">
                    {t("impact.currentLevel")}
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium">
                    {t(`importance.${impactLevel}.label`)}
                  </dd>
                </div>
              ) : null}
              {eventImpact?.influenceWindow ? (
                <div>
                  <dt className="text-mobile-caption text-muted-foreground pc:text-xs">
                    {t("impact.window")}
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium">
                    {formatYmd(eventImpact.influenceWindow.startDate)} –{" "}
                    {formatYmd(eventImpact.influenceWindow.endDate)}
                  </dd>
                </div>
              ) : null}
              {!isFallback && confidence > 0 ? (
                <div>
                  <dt className="text-mobile-caption text-muted-foreground pc:text-xs">
                    {t("impact.confidenceLabel")}
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium">
                    {Math.round(confidence * 100)}%
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
      )}
    </section>
  );
}

export function CompetitionEventDetails({
  event,
  impactEnabled = true,
}: {
  event: CompetitionEvent;
  impactEnabled?: boolean;
}) {
  const t = useTranslations("CompetitionEvents");
  const scheduleT = useTranslations("CalendarSchedule");
  const locale = useLocale();
  const impactQuery = useQuery({
    queryKey: queryKeys.competitionImpact.current(
      "CALENDAR_RANGE",
      event.startDate,
      event.endDate || event.startDate,
      localTodayYmd(),
      locale,
    ),
    queryFn: () =>
      getCurrentCompetitionImpact({
        scopeType: "CALENDAR_RANGE",
        scopeStartDate: event.startDate,
        scopeEndDate: event.endDate || event.startDate,
        anchorDate: localTodayYmd(),
        locale,
      }),
    enabled: impactEnabled,
    staleTime: 60_000,
    retry: false,
  });
  const impactResponse = impactQuery.data;
  const eventImpact = impactResponse?.result.eventAssessments.find(
    (assessment) => assessment.eventId === event.id,
  );
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
  });
  const formatYmd = (value: string) => {
    const date = parseLocalYmd(value);
    return date ? dateFormatter.format(date) : "—";
  };
  const daysUntil = Math.round(
    (Date.parse(`${event.startDate}T00:00:00Z`) -
      Date.parse(`${localTodayYmd()}T00:00:00Z`)) /
      86_400_000,
  );
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{event.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(`sports.${event.sportType}`)} · {t(`status.${event.status}`)} ·{" "}
          {daysUntil === 0
            ? t("countdown.today")
            : daysUntil > 0
              ? t("countdown.future", { days: daysUntil })
              : t("countdown.past", { days: Math.abs(daysUntil) })}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <DetailItem label={scheduleT("fields.startDate")}>
          {formatYmd(event.startDate)}
        </DetailItem>
        <DetailItem label={scheduleT("fields.endDate")}>
          {formatYmd(event.endDate || event.startDate)}
        </DetailItem>
        <DetailItem label={t("form.importance")}>
          {competitionImportanceGrade(event.importance)}
          {` ${scheduleT(`importance.${event.importance}`)}`}
        </DetailItem>
        <DetailItem label={t("form.sport")}>
          {t(`sports.${event.sportType}`)}
        </DetailItem>
        {event.notes ? (
          <DetailItem
            label={scheduleT("fields.description")}
            className="col-span-2"
          >
            <span className="whitespace-pre-wrap font-normal">
              {event.notes}
            </span>
          </DetailItem>
        ) : null}
      </dl>
      {impactEnabled ? (
        <CompetitionImpactSummary
          eventImpact={eventImpact}
          impactResponse={impactResponse}
          isError={impactQuery.isError}
          isPending={impactQuery.isPending}
        />
      ) : null}
    </div>
  );
}
