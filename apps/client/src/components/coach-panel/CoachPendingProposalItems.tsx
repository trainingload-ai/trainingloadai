"use client";

import { useContext } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type {
  ActivityDeleteProposalPayload,
  AthleteMemoryProposalPayload,
  CoachPendingEntityProposal,
  CompetitionProposalPayload,
  DayMarkerProposalPayload,
  FitnessMetricProposalPayload,
} from "@shared/coach-pending-proposal";
import { Button } from "@/components/ui/button";
import {
  CoachActivityPreviewContext,
  CoachLocalPreviewContext,
  type CoachLocalPreviewTarget,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { cn } from "@/lib/utils";

type BadgeTone = "add" | "update" | "delete" | "neutral";

function badgeClassName(tone: BadgeTone): string {
  switch (tone) {
    case "add":
      return "bg-success/15 text-success";
    case "delete":
      return "bg-destructive/15 text-destructive";
    case "update":
      return "bg-palette-amber-500/15 text-palette-amber-700 dark:text-palette-amber-400";
    case "neutral":
      return "bg-muted text-muted-foreground";
  }
}

function formatMetricNumber(
  value: number | null | undefined,
  value2?: number | null,
  unit?: string | null,
): string {
  if (value == null) return "—";
  const base = value2 != null ? `${value} / ${value2}` : String(value);
  return unit ? `${base} ${unit}` : base;
}

function DayMarkerProposalDrawer({
  payload,
  summary,
}: {
  payload: DayMarkerProposalPayload;
  summary: string;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  const schedule = useTranslations("CalendarSchedule.types");
  const typeLabel = payload.type
    ? schedule.has(payload.type)
      ? schedule(payload.type)
      : payload.type
    : t("badgeClear");

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium text-foreground">{summary}</p>
        <p className="text-xs text-muted-foreground">
          {t("proposalAction")}: {typeLabel}
        </p>
      </div>
      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold text-muted-foreground">
          {t("proposalDates")}
        </h4>
        <ul className="flex flex-wrap gap-1.5">
          {payload.dates.map((date) => (
            <li
              key={date}
              className="rounded-control border border-border/60 bg-muted/40 px-2 py-0.5 text-xs tabular-nums"
            >
              <time dateTime={date}>{date}</time>
            </li>
          ))}
        </ul>
      </div>
      {payload.note ? (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-muted-foreground">
            {t("proposalNote")}
          </h4>
          <p className="rounded-md border border-border/60 bg-muted/30 p-2.5 text-xs text-foreground">
            {payload.note}
          </p>
        </div>
      ) : null}
      {payload.existingMarkers?.length ? (
        <div className="space-y-1.5">
          <h4 className="text-xs font-semibold text-muted-foreground">
            {t("proposalBefore")}
          </h4>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {payload.existingMarkers.map((item) => (
              <li
                key={`${item.date}:${item.type}`}
                className="rounded-md border border-border/50 px-2.5 py-1.5"
              >
                <time dateTime={item.date}>{item.date}</time> ·{" "}
                {schedule.has(item.type) ? schedule(item.type) : item.type}
                {item.note ? ` · ${item.note}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function FitnessMetricProposalDrawer({
  payload,
  summary,
}: {
  payload: FitnessMetricProposalPayload;
  summary: string;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium text-foreground">{summary}</p>
        <p className="text-xs text-muted-foreground">
          {payload.metricType} · {payload.sportType} · {payload.effectiveDate}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-border/60 bg-muted/30 p-2.5">
          <dt className="text-xs text-muted-foreground">{t("proposalBefore")}</dt>
          <dd className="mt-1 font-semibold tabular-nums text-foreground">
            {formatMetricNumber(
              payload.previousValue,
              payload.previousValue2,
              payload.unit,
            )}
          </dd>
        </div>
        <div className="rounded-md border border-border/60 bg-muted/30 p-2.5">
          <dt className="text-xs text-muted-foreground">{t("proposalAfter")}</dt>
          <dd className="mt-1 font-semibold tabular-nums text-foreground">
            {payload.action === "DELETE"
              ? t("badgeDelete")
              : formatMetricNumber(payload.value, payload.value2, payload.unit)}
          </dd>
        </div>
      </dl>
      {payload.zoneImpact ? (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-muted-foreground">
            {t("proposalZoneImpact")}
          </h4>
          <p className="rounded-md border border-border/60 bg-muted/30 p-2.5 text-xs text-foreground">
            {payload.zoneImpact}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function CompetitionProposalDrawer({
  payload,
  summary,
}: {
  payload: CompetitionProposalPayload;
  summary: string;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium text-foreground">
          {payload.title || payload.previousTitle || summary}
        </p>
        <p className="text-xs text-muted-foreground">
          {payload.action}
          {payload.sportType ? ` · ${payload.sportType}` : ""}
          {payload.startDate ? ` · ${payload.startDate}` : ""}
          {payload.endDate && payload.endDate !== payload.startDate
            ? ` — ${payload.endDate}`
            : ""}
        </p>
      </div>
      {(payload.previousTitle || payload.previousStartDate) &&
      payload.action === "UPDATE" ? (
        <div className="rounded-md border border-border/60 bg-muted/30 p-2.5 text-xs text-muted-foreground">
          {t("proposalBefore")}: {payload.previousTitle ?? "—"}
          {payload.previousStartDate ? ` · ${payload.previousStartDate}` : ""}
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-2 text-xs">
        {payload.importance ? (
          <div className="rounded-md border border-border/60 bg-muted/20 p-2">
            <dt className="text-muted-foreground">{t("proposalImportance")}</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {payload.importance}
            </dd>
          </div>
        ) : null}
        {payload.location ? (
          <div className="rounded-md border border-border/60 bg-muted/20 p-2">
            <dt className="text-muted-foreground">{t("proposalLocation")}</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {payload.location}
            </dd>
          </div>
        ) : null}
      </dl>
      {payload.notes ? (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-muted-foreground">
            {t("proposalNote")}
          </h4>
          <p className="rounded-md border border-border/60 bg-muted/30 p-2.5 text-xs text-foreground">
            {payload.notes}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function AthleteMemoryProposalDrawer({
  payload,
}: {
  payload: AthleteMemoryProposalPayload;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium text-foreground">{payload.summary}</p>
        <p className="text-xs text-muted-foreground">
          athlete.md ·{" "}
          {t("proposalMemoryVersion", {
            version: payload.expectedDocumentVersion,
          })}
          {payload.section ? ` · ${payload.section}` : ""}
        </p>
      </div>
      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold text-muted-foreground">
          {t("proposalMemoryDiff")}
        </h4>
        <div className="space-y-1 rounded-md border border-border/60 bg-muted/20 p-2.5 font-mono text-xs">
          {payload.removedLines.map((line, index) => (
            <p
              key={`rem:${index}`}
              className="rounded-sm bg-destructive/10 px-1.5 py-0.5 text-destructive break-words"
            >
              - {line}
            </p>
          ))}
          {payload.addedLines.map((line, index) => (
            <p
              key={`add:${index}`}
              className="rounded-sm bg-success/10 px-1.5 py-0.5 text-success break-words"
            >
              + {line}
            </p>
          ))}
          {payload.removedLines.length === 0 &&
          payload.addedLines.length === 0 ? (
            <p className="text-muted-foreground">{payload.afterMarkdown}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ActivityDeleteProposalDrawer({
  payload,
  summary,
}: {
  payload: ActivityDeleteProposalPayload;
  summary: string;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium text-foreground">
          {payload.activityName || summary}
        </p>
        <p className="text-xs text-muted-foreground">
          {[payload.activityDate, payload.sportType].filter(Boolean).join(" · ")}
        </p>
      </div>
      <p
        role="note"
        className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive"
      >
        {t("proposalDeleteWarning")}
      </p>
    </div>
  );
}

function summarizeProposal(
  proposal: CoachPendingEntityProposal,
  t: ReturnType<typeof useTranslations<"CalendarMove.workingDraft">>,
  schedule: ReturnType<typeof useTranslations<"CalendarSchedule.types">>,
): {
  badge: string;
  tone: BadgeTone;
  title: string;
  detail: string;
  drawerTitle: string;
  target: CoachLocalPreviewTarget | null;
} {
  const { payload } = proposal;
  switch (payload.kind) {
    case "day_marker_update": {
      const typeLabel = payload.type
        ? schedule.has(payload.type)
          ? schedule(payload.type)
          : payload.type
        : t("badgeClear");
      const firstDate = payload.dates[0];
      const lastDate = payload.dates[payload.dates.length - 1];
      const dateRange =
        payload.dates.length > 1 && firstDate && lastDate
          ? `${firstDate} – ${lastDate}`
          : (firstDate ?? "");
      return {
        badge: payload.type ? t("badgeUpdate") : t("badgeClear"),
        tone: payload.type ? "update" : "delete",
        title: `${dateRange} · ${typeLabel}`,
        detail: payload.note?.trim() || "",
        drawerTitle: t("groupDayMarkers"),
        target: { kind: "day_markers", date: firstDate },
      };
    }
    case "fitness_metric_mutation": {
      const before = formatMetricNumber(
        payload.previousValue,
        payload.previousValue2,
        payload.unit,
      );
      const after =
        payload.action === "DELETE"
          ? t("badgeDelete")
          : formatMetricNumber(payload.value, payload.value2, payload.unit);
      return {
        badge:
          payload.action === "DELETE"
            ? t("badgeDelete")
            : payload.previousValue != null
              ? t("badgeUpdate")
              : t("badgeAdd"),
        tone:
          payload.action === "DELETE"
            ? "delete"
            : payload.previousValue != null
              ? "update"
              : "add",
        title: `${payload.metricType} (${payload.sportType}) · ${before} → ${after}`,
        detail: payload.zoneImpact?.trim() || payload.effectiveDate,
        drawerTitle: t("groupMetrics"),
        target: { kind: "fitness_metrics" },
      };
    }
    case "competition_event_mutation": {
      const badgeMap: Record<
        CompetitionProposalPayload["action"],
        { label: string; tone: BadgeTone }
      > = {
        CREATE: { label: t("badgeAdd"), tone: "add" },
        UPDATE: { label: t("badgeUpdate"), tone: "update" },
        CANCEL: { label: t("badgeCancel"), tone: "delete" },
        RESTORE: { label: t("badgeRestore"), tone: "add" },
        DELETE: { label: t("badgeDelete"), tone: "delete" },
      };
      const badge = badgeMap[payload.action];
      return {
        badge: badge.label,
        tone: badge.tone,
        title: payload.title || payload.previousTitle || proposal.summary,
        detail: [payload.startDate, payload.sportType, payload.importance]
          .filter(Boolean)
          .join(" · "),
        drawerTitle: t("groupCompetitions"),
        target: { kind: "competitions", eventId: payload.eventId },
      };
    }
    case "athlete_memory_update": {
      const diffCount =
        payload.addedLines.length + payload.removedLines.length;
      return {
        badge:
          payload.operation === "FORGET" ? t("badgeForget") : t("badgeUpdate"),
        tone: payload.operation === "FORGET" ? "delete" : "update",
        title: payload.summary || proposal.summary,
        detail: [
          "athlete.md",
          payload.section,
          diffCount > 0 ? `+${payload.addedLines.length} / -${payload.removedLines.length}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        drawerTitle: t("groupMemory"),
        target: { kind: "athlete_memory" },
      };
    }
    case "activity_delete": {
      return {
        badge: t("badgeDelete"),
        tone: "delete",
        title: payload.activityName || proposal.summary,
        detail: [payload.activityDate, payload.sportType]
          .filter(Boolean)
          .join(" · "),
        drawerTitle: t("groupActivities"),
        target: null,
      };
    }
  }
}

export function CoachPendingProposalList({
  proposals,
  withdrawDisabled = false,
  onWithdraw,
}: {
  proposals: CoachPendingEntityProposal[];
  withdrawDisabled?: boolean;
  onWithdraw: (proposalId: string) => void;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  const schedule = useTranslations("CalendarSchedule.types");
  const openLocal = useContext(CoachLocalPreviewContext);
  const openActivity = useContext(CoachActivityPreviewContext);

  const renderDrawer = (proposal: CoachPendingEntityProposal) => {
    switch (proposal.payload.kind) {
      case "day_marker_update":
        return (
          <DayMarkerProposalDrawer
            payload={proposal.payload}
            summary={proposal.summary}
          />
        );
      case "fitness_metric_mutation":
        return (
          <FitnessMetricProposalDrawer
            payload={proposal.payload}
            summary={proposal.summary}
          />
        );
      case "competition_event_mutation":
        return (
          <CompetitionProposalDrawer
            payload={proposal.payload}
            summary={proposal.summary}
          />
        );
      case "athlete_memory_update":
        return <AthleteMemoryProposalDrawer payload={proposal.payload} />;
      case "activity_delete":
        return (
          <ActivityDeleteProposalDrawer
            payload={proposal.payload}
            summary={proposal.summary}
          />
        );
    }
  };

  return (
    <ul className="space-y-1">
      {proposals.map((proposal) => {
        const info = summarizeProposal(proposal, t, schedule);
        const canInspect =
          proposal.payload.kind === "activity_delete"
            ? Boolean(openActivity || openLocal)
            : Boolean(openLocal);

        const handleOpen = () => {
          if (proposal.payload.kind === "activity_delete") {
            if (openActivity && proposal.payload.hashId) {
              openActivity(
                {
                  kind: "activity_detail",
                  hashId: proposal.payload.hashId,
                  section: "overview",
                },
                info.title,
              );
              return;
            }
            openLocal?.(
              `pending-proposal:${proposal.id}`,
              info.drawerTitle,
              renderDrawer(proposal),
            );
            return;
          }
          openLocal?.(
            `pending-proposal:${proposal.id}`,
            info.drawerTitle,
            renderDrawer(proposal),
            info.target ?? undefined,
          );
        };

        return (
          <li
            key={proposal.id}
            data-pending-proposal-id={proposal.id}
            data-pending-proposal-category={proposal.category}
            className="flex w-full items-center gap-1.5 rounded-md border border-border/50 bg-background/70 px-2 py-1.5 text-xs"
          >
            {canInspect ? (
              <button
                type="button"
                onClick={handleOpen}
                className="flex min-w-0 flex-1 items-center gap-2 text-start transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <span
                  className={cn(
                    "shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-medium",
                    badgeClassName(info.tone),
                  )}
                >
                  {info.badge}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">
                    {info.title}
                  </span>
                  {info.detail ? (
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {info.detail}
                    </span>
                  ) : null}
                </span>
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className={cn(
                    "shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-medium",
                    badgeClassName(info.tone),
                  )}
                >
                  {info.badge}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">
                    {info.title}
                  </span>
                  {info.detail ? (
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {info.detail}
                    </span>
                  ) : null}
                </span>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              disabled={withdrawDisabled}
              aria-label={`${t("undo")} · ${info.title}`}
              className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => onWithdraw(proposal.id)}
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
