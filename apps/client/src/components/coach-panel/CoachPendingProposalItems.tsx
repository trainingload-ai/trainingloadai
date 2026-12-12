"use client";

import { useContext, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowUpRight01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { ActivityDetailSection } from "@/lib/activity-detail-policy";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  ActivityDeleteProposalPayload,
  ActivityPlanLinkProposalPayload,
  ActivityPlanUnlinkProposalPayload,
  AthleteMemoryProposalPayload,
  CoachPendingEntityProposal,
  CompetitionProposalPayload,
  DayMarkerProposalPayload,
  FitnessMetricProposalPayload,
} from "@shared/coach-pending-proposal";
import { Button } from "@/components/ui/button";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
  type CoachLocalPreviewTarget,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { resolveSidePanelLocalHref } from "./CoachSidePanelRuntime";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";
import { cn } from "@/lib/utils";

const ActivityPreview = dynamic(() =>
  import("@/app/[locale]/(main)/ai-coach/coach-activity-preview").then(
    (module) => module.CoachActivityPreview,
  ),
);

type BadgeTone = "add" | "update" | "delete" | "neutral";

function badgeClassName(tone: BadgeTone): string {
  switch (tone) {
    case "add":
      return "bg-success-soft text-success";
    case "delete":
      return "bg-destructive-soft text-destructive";
    case "update":
      return "bg-info-soft text-info";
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
      <div className="space-y-2">
        <h4 className="text-caption font-semibold text-muted-foreground">
          {t("proposalDates")}
        </h4>
        <ul className="flex flex-wrap gap-2">
          {payload.dates.map((date) => (
            <li
              key={date}
              className="rounded-control bg-muted px-2 py-1 text-caption tabular-nums"
            >
              <time dateTime={date}>{date}</time>
            </li>
          ))}
        </ul>
      </div>
      {payload.note ? (
        <div className="space-y-1">
          <h4 className="text-caption font-semibold text-muted-foreground">
            {t("proposalNote")}
          </h4>
          <p className="rounded-control bg-surface p-3 text-caption text-foreground">
            {payload.note}
          </p>
        </div>
      ) : null}
      {payload.existingMarkers?.length ? (
        <div className="space-y-2">
          <h4 className="text-caption font-semibold text-muted-foreground">
            {t("proposalBefore")}
          </h4>
          <ul className="space-y-1 text-caption text-muted-foreground">
            {payload.existingMarkers.map((item) => (
              <li
                key={`${item.date}:${item.type}`}
                className="rounded-control bg-surface px-3 py-2"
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
        <div className="rounded-control bg-surface p-3">
          <dt className="text-caption text-muted-foreground">{t("proposalBefore")}</dt>
          <dd className="mt-1 font-semibold tabular-nums text-foreground">
            {formatMetricNumber(
              payload.previousValue,
              payload.previousValue2,
              payload.unit,
            )}
          </dd>
        </div>
        <div className="rounded-control bg-surface p-3">
          <dt className="text-caption text-muted-foreground">{t("proposalAfter")}</dt>
          <dd className="mt-1 font-semibold tabular-nums text-foreground">
            {payload.action === "DELETE"
              ? t("badgeDelete")
              : formatMetricNumber(payload.value, payload.value2, payload.unit)}
          </dd>
        </div>
      </dl>
      {payload.zoneImpact ? (
        <div className="space-y-1">
          <h4 className="text-caption font-semibold text-muted-foreground">
            {t("proposalZoneImpact")}
          </h4>
          <p className="rounded-control bg-surface p-3 text-caption text-foreground">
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
        <div className="rounded-control bg-surface p-3 text-caption text-muted-foreground">
          {t("proposalBefore")}: {payload.previousTitle ?? "—"}
          {payload.previousStartDate ? ` · ${payload.previousStartDate}` : ""}
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-2 text-caption">
        {payload.importance ? (
          <div className="rounded-control bg-surface p-3">
            <dt className="text-muted-foreground">{t("proposalImportance")}</dt>
            <dd className="mt-1 font-medium text-foreground">
              {payload.importance}
            </dd>
          </div>
        ) : null}
        {payload.location ? (
          <div className="rounded-control bg-surface p-3">
            <dt className="text-muted-foreground">{t("proposalLocation")}</dt>
            <dd className="mt-1 font-medium text-foreground">
              {payload.location}
            </dd>
          </div>
        ) : null}
      </dl>
      {payload.notes ? (
        <div className="space-y-1">
          <h4 className="text-caption font-semibold text-muted-foreground">
            {t("proposalNote")}
          </h4>
          <p className="rounded-control bg-surface p-3 text-caption text-foreground">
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
      <div className="space-y-2">
        <h4 className="text-caption font-semibold text-muted-foreground">
          {t("proposalMemoryDiff")}
        </h4>
        <div className="space-y-1 rounded-control bg-surface p-3 font-mono text-caption">
          {payload.removedLines.map((line, index) => (
            <p
              key={`rem:${index}`}
              className="rounded-control bg-destructive-soft px-2 py-1 text-destructive break-words"
            >
              - {line}
            </p>
          ))}
          {payload.addedLines.map((line, index) => (
            <p
              key={`add:${index}`}
              className="rounded-control bg-success-soft px-2 py-1 text-success break-words"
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

function ActivityPlanLinkProposalDrawer({
  payload,
  summary,
}: {
  payload: ActivityPlanLinkProposalPayload;
  summary: string;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium text-foreground">{summary}</p>
        <p className="text-xs text-muted-foreground">
          {[payload.activityDate, payload.sportType]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-control bg-surface p-3">
          <dt className="text-caption text-muted-foreground">
            {t("proposalActivity")}
          </dt>
          <dd className="mt-1 font-semibold text-foreground">
            {payload.activityName || payload.hashId}
          </dd>
          {payload.activityDate ? (
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {payload.activityDate}
            </p>
          ) : null}
        </div>
        <div className="rounded-control bg-surface p-3">
          <dt className="text-caption text-muted-foreground">
            {t("proposalLinkedWorkout")}
          </dt>
          <dd className="mt-1 font-semibold text-foreground">
            {payload.workoutName || payload.workoutId}
          </dd>
          {payload.workoutDate ? (
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {payload.workoutDate}
            </p>
          ) : null}
        </div>
      </dl>
      {payload.previousWorkoutName || payload.previousWorkoutId ? (
        <div className="rounded-control bg-surface p-3 text-caption text-muted-foreground">
          {t("proposalPreviousWorkout")}:{" "}
          {payload.previousWorkoutName || payload.previousWorkoutId}
        </div>
      ) : null}
    </div>
  );
}

function ActivityPlanUnlinkProposalDrawer({
  payload,
  summary,
}: {
  payload: ActivityPlanUnlinkProposalPayload;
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
          {[payload.activityDate, payload.sportType]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      {payload.linkedWorkouts?.length ? (
        <div className="space-y-2">
          <h4 className="text-caption font-semibold text-muted-foreground">
            {t("proposalLinkedWorkout")}
          </h4>
          <ul className="space-y-2 text-caption">
            {payload.linkedWorkouts.map((wk) => (
              <li
                key={wk.workoutId}
                className="rounded-control bg-surface px-3 py-2 text-foreground"
              >
                <span className="font-medium">
                  {wk.workoutName || wk.workoutId}
                </span>
                {wk.workoutDate ? (
                  <span className="ml-2 tabular-nums text-muted-foreground">
                    {wk.workoutDate}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
  const [section, setSection] = useState<ActivityDetailSection>("overview");
  const hashId = payload.hashId?.trim();
  return (
    <div className="space-y-4 text-sm">
      <p
        role="alert"
        data-activity-delete-warning=""
        className="rounded-control bg-destructive-soft p-3 text-caption font-medium text-destructive"
      >
        {t("proposalDeleteWarning")}
      </p>
      {hashId ? (
        <ActivityPreview
          view={{ kind: "activity_detail", hashId, section }}
          onSectionChange={setSection}
        />
      ) : (
        <div className="space-y-1">
          <p className="font-medium text-foreground">
            {payload.activityName || summary}
          </p>
          <p className="text-xs text-muted-foreground">
            {[payload.activityDate, payload.sportType]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}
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
        target: {
          kind: "competitions",
          eventId: payload.eventId,
          year:
            typeof payload.startDate === "string" &&
            /^\d{4}-/.test(payload.startDate)
              ? payload.startDate.slice(0, 4)
              : undefined,
        },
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
        target: {
          kind: "activities",
          hashId: payload.hashId?.trim() || undefined,
        },
      };
    }
    case "activity_plan_link": {
      const actTitle = payload.activityName?.trim() || payload.hashId;
      const workoutLabel = [payload.workoutDate, payload.workoutName?.trim()]
        .filter(Boolean)
        .join(" ");
      return {
        badge: t("badgeLink"),
        tone: payload.previousWorkoutId ? "update" : "add",
        title: workoutLabel
          ? `${actTitle} → ${workoutLabel}`
          : proposal.summary || actTitle,
        detail: [payload.activityDate, payload.sportType]
          .filter(Boolean)
          .join(" · "),
        drawerTitle: t("groupActivities"),
        target: {
          kind: "activities",
          hashId: payload.hashId?.trim() || undefined,
        },
      };
    }
    case "activity_plan_unlink": {
      const actTitle = payload.activityName?.trim() || payload.hashId;
      const firstLinked = payload.linkedWorkouts?.[0];
      const workoutLabel = firstLinked
        ? [firstLinked.workoutDate, firstLinked.workoutName?.trim()]
            .filter(Boolean)
            .join(" ")
        : "";
      return {
        badge: t("badgeUnlink"),
        tone: "update",
        title: workoutLabel
          ? `${actTitle} ↔ ${workoutLabel}`
          : proposal.summary || actTitle,
        detail: [payload.activityDate, payload.sportType]
          .filter(Boolean)
          .join(" · "),
        drawerTitle: t("groupActivities"),
        target: {
          kind: "activities",
          hashId: payload.hashId?.trim() || undefined,
        },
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
  const workspaceT = useTranslations("AiCoachPage.workspace");
  const schedule = useTranslations("CalendarSchedule.types");
  const variant = useContext(CoachConversationVariantContext);
  const openLocal = useContext(CoachLocalPreviewContext);
  const openActivity = useContext(CoachActivityPreviewContext);
  const [dialogProposalId, setDialogProposalId] = useState<string | null>(null);
  const activeDialogProposal = dialogProposalId
    ? proposals.find((proposal) => proposal.id === dialogProposalId) ?? null
    : null;
  const activeDialogInfo = activeDialogProposal
    ? summarizeProposal(activeDialogProposal, t, schedule)
    : null;
  const activeDialogLink = activeDialogInfo?.target
    ? resolveSidePanelLocalHref(activeDialogInfo.target)
    : null;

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
      case "activity_plan_link":
        return (
          <ActivityPlanLinkProposalDrawer
            payload={proposal.payload}
            summary={proposal.summary}
          />
        );
      case "activity_plan_unlink":
        return (
          <ActivityPlanUnlinkProposalDrawer
            payload={proposal.payload}
            summary={proposal.summary}
          />
        );
    }
  };

  return (
    <>
    <ul className="space-y-2">
      {proposals.map((proposal) => {
        const info = summarizeProposal(proposal, t, schedule);
        const isHeavyActivityDelete =
          proposal.payload.kind === "activity_delete" &&
          Boolean(proposal.payload.hashId?.trim());
        const useCompactDialog =
          variant === "page" && !isHeavyActivityDelete;
        const canInspect = useCompactDialog || Boolean(openLocal);

        const handleOpen = () => {
          if (useCompactDialog) {
            setDialogProposalId(proposal.id);
            return;
          }
          openLocal?.(
            `pending-proposal:${proposal.id}`,
            proposal.payload.kind === "activity_delete"
              ? info.title
              : info.drawerTitle,
            renderDrawer(proposal),
            info.target ?? undefined,
          );
        };

        return (
          <li
            key={proposal.id}
            data-pending-proposal-id={proposal.id}
            data-pending-proposal-category={proposal.category}
            className="group/proposal flex w-full items-center gap-2 rounded-control bg-surface p-3 text-caption transition-colors hover:bg-muted dark:bg-card dark:hover:bg-muted"
          >
            {canInspect ? (
              <button
                type="button"
                onClick={handleOpen}
                className="flex min-w-0 flex-1 items-center gap-2 text-start transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={cn(
                    "shrink-0 rounded-badge px-2 py-1 text-caption font-medium leading-none",
                    badgeClassName(info.tone),
                  )}
                >
                  {info.badge}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium leading-5 text-foreground">
                    {info.title}
                  </span>
                  {info.detail ? (
                    <span className="block truncate text-caption text-muted-foreground">
                      {info.detail}
                    </span>
                  ) : null}
                </span>
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className={cn(
                    "shrink-0 rounded-badge px-2 py-1 text-caption font-medium leading-none",
                    badgeClassName(info.tone),
                  )}
                >
                  {info.badge}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium leading-5 text-foreground">
                    {info.title}
                  </span>
                  {info.detail ? (
                    <span className="block truncate text-caption text-muted-foreground">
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
              className="size-6 shrink-0 text-muted-foreground opacity-40 transition-opacity hover:text-foreground group-hover/proposal:opacity-100 group-focus-within/proposal:opacity-100 focus-visible:opacity-100 sm:opacity-20"
              onClick={() => onWithdraw(proposal.id)}
            >
              <HugeIcon icon={Cancel01Icon} aria-hidden="true" className="size-3.5" />
            </Button>
          </li>
        );
      })}
    </ul>
    {variant === "page" ? (
      <Dialog
        open={Boolean(activeDialogProposal)}
        onOpenChange={(open) => {
          if (!open) setDialogProposalId(null);
        }}
      >
        <DialogContent
          desktopLayout="workspace"
          aria-describedby={undefined}
          data-coach-proposal-dialog=""
          className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-popover bg-popover p-0 pb-safe shadow-popover pc:max-w-lg pc:rounded-overlay pc:pb-0"
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-1 mt-3 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25 pc:hidden"
          />
          {activeDialogProposal && activeDialogInfo ? (
            <>
              <DialogHeader className="shrink-0 px-5 pb-3 pt-4 pr-12 text-left">
                <DialogTitle className="text-base font-semibold">
                  {activeDialogInfo.drawerTitle}
                </DialogTitle>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
                {renderDrawer(activeDialogProposal)}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 bg-popover px-5 py-3 shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)] dark:shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.32)]">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={withdrawDisabled}
                  onClick={() => {
                    onWithdraw(activeDialogProposal.id);
                    setDialogProposalId(null);
                  }}
                >
                  {t("undo")}
                </Button>
                {activeDialogInfo.target?.kind === "activities" &&
                activeDialogInfo.target.hashId &&
                openActivity ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="gap-2"
                    data-coach-proposal-open-activity-split=""
                    onClick={() => {
                      const hashId = activeDialogInfo.target?.kind === "activities"
                        ? activeDialogInfo.target.hashId
                        : undefined;
                      if (!hashId) return;
                      const tabTitle =
                        (activeDialogProposal.payload.kind === "activity_plan_link" ||
                          activeDialogProposal.payload.kind === "activity_plan_unlink" ||
                          activeDialogProposal.payload.kind === "activity_delete")
                          ? activeDialogProposal.payload.activityName?.trim() || hashId
                          : hashId;
                      setDialogProposalId(null);
                      openActivity(
                        { kind: "activity_detail", hashId, section: "overview" },
                        tabTitle,
                      );
                    }}
                  >
                    <span>{t("proposalViewActivity")}</span>
                    <HugeIcon
                      icon={ArrowUpRight01Icon}
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  </Button>
                ) : activeDialogLink ? (
                  <Button
                    asChild
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="gap-2"
                  >
                    <Link
                      href={activeDialogLink.href}
                      onClick={() => {
                        if (activeDialogLink.focusDate) {
                          coachWorkspaceBridge.setFocusDate(
                            activeDialogLink.focusDate,
                          );
                        }
                        setDialogProposalId(null);
                      }}
                    >
                      <span>{workspaceT("openFullPage")}</span>
                      <HugeIcon
                        icon={ArrowUpRight01Icon}
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    ) : null}
    </>
  );
}
