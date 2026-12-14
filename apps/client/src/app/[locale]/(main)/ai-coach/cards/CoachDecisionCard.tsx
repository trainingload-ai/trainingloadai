"use client";

import { formatWorkoutDuration } from "@/lib/workout-display-utils";

import dynamic from "next/dynamic";
import * as React from "react";
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  CalendarAdd01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  GitBranchIcon,
  Loading03Icon,
  RefreshIcon,
  ShieldAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import {
  Confirmation,
  ConfirmationActions,
  ConfirmationAction,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
} from "@/components/ai-elements/confirmation";
import { CoachCard } from "./CoachCard";
import { coachDecisionPreviewRows } from "@shared/coach-decision-preview";
import {
  isCalendarDate,
  parseScheduleConstraints,
} from "@shared/plan-calendar";
import {
  calendarAdjustmentRecoveryKeys,
  CalendarAdjustmentState,
  planProposalComparisonKind,
  type PlanProposalPresentation,
} from "@shared/plan-proposal";
import { parsePlanQualityContract } from "@shared/plan-quality";
import { safeParseCoachPlanDraftData } from "@shared/ai-coach-schema";
import { CoachSchedulePreviewContext } from "../coach-preview-panel";
import {
  CalendarAdjustmentControls,
  CalendarAdjustmentUnavailableNotice,
} from "../../calendar/components/calendar-adjustment-controls";
import { useCalendarAdjustment } from "../../calendar/components/use-calendar-adjustments";
import { CoachScheduleReview } from "./coach-schedule-comparison";
import { CoachPlanChangeComparison } from "./coach-plan-change-comparison";
import { CoachPlanProposalContext } from "./coach-plan-proposal-context";
import { CoachPlanReviewCard } from "./coach-plan-review-card";
import { getRestoredStartDecisionApply } from "../coach-plan-decision-state";

const CoachPlanDraftCalendarPreview = dynamic(
  () =>
    import("../coach-plan-draft-calendar-preview").then(
      (module) => module.CoachPlanDraftCalendarPreview,
    ),
  { ssr: false },
);
import { rejectCoachDecision } from "@/api/ai-coach";
import { parseRollingStartSettings } from "@shared/rolling-plan";
import { RollingStartSummary } from "@/components/plan/rolling-start-summary";
import { DraftWorkoutPreview } from "../coach-independent-workout-draft";
import { PendingWorkoutCard } from "@/components/coach-panel/PendingWorkoutCard";
import type { IndependentWorkoutDraft } from "@/api/plans";
import { getSportDisplayName } from "@/api/sports";

export type CoachDecisionDraftToolResult = {
  kind: "coach_decision_draft";
  decisionId: string;
  branchId: string;
  state: string;
  riskTier: string;
  decisionType: string;
  payload?: Record<string, unknown>;
  rationale?: string | null;
  confidence?: number | null;
  options?: Array<{
    optionKey: string;
    title?: string | null;
    pros?: unknown;
    cons?: unknown;
    impact?: unknown;
    isSelected?: boolean;
  }>;
};

export type CoachDecisionApplyToolResult = {
  receipt?: unknown;
  kind: "coach_decision_apply";
  decisionId: string;
  result: string;
  commitId?: string | null;
  branchId?: string | null;
  conflict?: {
    expectedBaseEventSeq: number;
    currentHeadEventSeq: number;
  } | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseRollingPresentation(
  value: unknown,
  startDate: string,
): PlanProposalPresentation["rolling"] {
  if (value == null) return undefined;
  const record = asRecord(value);
  if (
    !isCalendarDate(record.generatedFrom) ||
    !isCalendarDate(record.generatedThrough)
  )
    return undefined;
  try {
    return {
      ...parseRollingStartSettings(value, startDate || record.generatedFrom),
      generatedFrom: record.generatedFrom,
      generatedThrough: record.generatedThrough,
    };
  } catch {
    return undefined;
  }
}

function getPlanProposalPresentation(
  result: CoachDecisionDraftToolResult,
): PlanProposalPresentation | null {
  if (
    result.decisionType !== "PLAN_ADAPTATION" &&
    result.decisionType !== "PLAN_SUPERSESSION" &&
    result.decisionType !== "PLAN_START" &&
    result.decisionType !== "PLAN_SCHEDULE"
  )
    return null;
  const value = asRecord(asRecord(result.payload).presentation);
  const counts = asRecord(value.counts);
  const mode = asText(value.mode);
  if (
    !asText(value.title) ||
    !asText(value.summary) ||
    (mode !== "ADAPT" &&
      mode !== "SUPERSEDE" &&
      mode !== "START" &&
      mode !== "SCHEDULE") ||
    !Array.isArray(value.rows)
  )
    return null;
  let scheduleConstraints: PlanProposalPresentation["scheduleConstraints"];
  let qualityContract: PlanProposalPresentation["qualityContract"];
  let rolling: PlanProposalPresentation["rolling"];
  try {
    scheduleConstraints = parseScheduleConstraints(value.scheduleConstraints);
    qualityContract = parsePlanQualityContract(
      value.qualityContract ?? undefined,
    );
    rolling = parseRollingPresentation(value.rolling, asText(value.startDate));
  } catch {
    return null;
  }
  return {
    title: asText(value.title),
    summary: asText(value.summary),
    rolling,
    mode,
    effectiveFrom: asText(value.effectiveFrom) || undefined,
    ...(mode === "SCHEDULE"
      ? {
          range: {
            from: asText(asRecord(value.range).from),
            to: asText(asRecord(value.range).to),
          },
        }
      : {}),
    ...(mode === "START" || mode === "SCHEDULE"
      ? {
          startDate: asText(value.startDate),
          calendarDraftStartDate: isCalendarDate(value.calendarDraftStartDate)
            ? value.calendarDraftStartDate
            : undefined,
          calendarTimeZone: asText(value.calendarTimeZone),
          calendarDraft:
            safeParseCoachPlanDraftData(value.calendarDraft) ?? undefined,
          scheduleConstraints,
          qualityContract,
        }
      : {}),
    relatedCalendarConflicts: Array.isArray(value.relatedCalendarConflicts)
      ? value.relatedCalendarConflicts.flatMap((item) => {
          const conflict = asRecord(item);
          if (conflict.managed !== false || !isCalendarDate(conflict.date))
            return [];
          return [
            {
              code: asText(conflict.code),
              date: conflict.date,
              workoutId: asText(conflict.workoutId),
              planId: asText(conflict.planId) || null,
              name: asText(conflict.name) || undefined,
              managed: false as const,
            },
          ];
        })
      : [],
    facts: Array.isArray(value.facts)
      ? value.facts.flatMap((item) => {
          const fact = asRecord(item);
          const label = asText(fact.label);
          return label
            ? [
                {
                  type: asText(fact.type),
                  label,
                  value:
                    typeof fact.value === "number" ||
                    typeof fact.value === "string"
                      ? fact.value
                      : null,
                },
              ]
            : [];
        })
      : [],
    counts: {
      total: asNumber(counts.total) ?? value.rows.length,
      changed: asNumber(counts.changed) ?? 0,
      preserved: asNumber(counts.preserved) ?? 0,
      skipped: asNumber(counts.skipped) ?? 0,
      ...(mode === "START" || mode === "SCHEDULE"
        ? {
            protected: asNumber(counts.protected) ?? 0,
            added: asNumber(counts.added) ?? 0,
            deleted: asNumber(counts.deleted) ?? 0,
          }
        : {}),
    },
    estimatedLoadDelta: asNumber(value.estimatedLoadDelta),
    syncImpact: asText(value.syncImpact),
    rows: value.rows.flatMap((item) => {
      const row = asRecord(item);
      const disposition = asText(row.disposition);
      const name = asText(row.name);
      if (!name || (disposition !== "APPLY" && disposition !== "PRESERVE"))
        return [];
      return [
        {
          name,
          beforeName: asText(row.beforeName) || undefined,
          beforeSportType: asText(row.beforeSportType) || undefined,
          workoutId: asText(row.workoutId) || undefined,
          candidateKey: asText(row.candidateKey) || undefined,
          beforeScheduledDate: isCalendarDate(row.beforeScheduledDate)
            ? row.beforeScheduledDate
            : undefined,
          ...(["CHANGED", "ADDED", "DELETED", "PRESERVED"].includes(
            asText(row.changeKind),
          )
            ? {
                changeKind: asText(row.changeKind) as NonNullable<
                  PlanProposalPresentation["rows"][number]["changeKind"]
                >,
              }
            : {}),
          protectedReason: asText(row.protectedReason) || undefined,
          scheduledDate: asText(row.scheduledDate) || null,
          sportType: asText(row.sportType),
          disposition,
          before: asText(row.before),
          after: asText(row.after),
          rationale: asText(row.rationale),
        },
      ];
    }),
    warnings: Array.isArray(value.warnings)
      ? value.warnings.map(asText).filter(Boolean)
      : [],
  };
}

export function hasCoachPlanReview(result: CoachDecisionDraftToolResult) {
  const proposal = getPlanProposalPresentation(result);
  return Boolean(proposal && proposal.mode !== "START");
}

function CoachScheduleRules({
  proposal,
}: {
  proposal: Pick<
    PlanProposalPresentation,
    "range" | "calendarTimeZone" | "scheduleConstraints" | "qualityContract"
  >;
}) {
  const t = useTranslations("AiCoachPage.decision");
  const locale = useLocale();
  const rules = proposal.scheduleConstraints;
  const budget = proposal.qualityContract;
  const days = rules?.fixedRestWeekdays
    .map((day) =>
      new Intl.DateTimeFormat(locale, {
        weekday: "long",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(2024, 0, day))),
    )
    .join(locale.startsWith("zh") || locale.startsWith("ja") ? "、" : ", ");
  const rows: Array<[string, string]> = [
    ...(proposal.range
      ? [
          [
            t("scheduleRange"),
            `${proposal.range.from} — ${proposal.range.to}`,
          ] as [string, string],
        ]
      : []),
    ...(proposal.calendarTimeZone
      ? [[t("scheduleTimezone"), proposal.calendarTimeZone] as [string, string]]
      : []),
    ...(budget?.maxDailyMinutes !== undefined
      ? [
          [
            t("scheduleMaxDailyMinutes"),
            new Intl.NumberFormat(locale, {
              style: "unit",
              unit: "minute",
              unitDisplay: "long",
              maximumFractionDigits: 20,
            }).format(budget.maxDailyMinutes),
          ] as [string, string],
        ]
      : []),
    ...(budget?.maxTrainingDaysPerWeek !== undefined
      ? [
          [
            t("scheduleMaxTrainingDaysPerWeek"),
            new Intl.NumberFormat(locale, {
              style: "unit",
              unit: "day",
              unitDisplay: "long",
            }).format(budget.maxTrainingDaysPerWeek),
          ] as [string, string],
        ]
      : []),
    ...(rules
      ? ([
          [t("fixedRestWeekdays"), days || t("noScheduleDates")],
          [
            t("unavailableDates"),
            rules.unavailableDates.join(", ") || t("noScheduleDates"),
          ],
          [
            t("availableDateOverrides"),
            rules.availableDateOverrides.join(", ") || t("noScheduleDates"),
          ],
          [t("rulesEffectiveFrom"), rules.effectiveFrom],
          [t("rulesEffectiveTo"), rules.effectiveUntil || t("noEndDate")],
        ] as Array<[string, string]>)
      : []),
  ];
  if (!rows.length) return null;
  return (
    <dl className="flex min-w-0 flex-col gap-2 rounded-md bg-muted px-3 py-3 text-xs">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function formatStatusValue(
  t: ReturnType<typeof useTranslations>,
  value: string,
): string {
  switch (value) {
    case "PLANNED":
      return t("statusValue.PLANNED");
    case "IN_PROGRESS":
      return t("statusValue.IN_PROGRESS");
    case "DONE":
      return t("statusValue.DONE");
    case "SKIPPED":
      return t("statusValue.SKIPPED");
    case "MOVED":
      return t("statusValue.MOVED");
    default:
      return value;
  }
}

function formatDecisionFieldValue(
  t: ReturnType<typeof useTranslations>,
  labelKey: string,
  value: unknown,
): string {
  const text = asText(value);
  if (!text) return "";
  if (labelKey === "status") return formatStatusValue(t, text);
  return text;
}

function getApplyResultLabel(
  t: ReturnType<typeof useTranslations>,
  result: string,
): string {
  switch (result) {
    case "APPLIED":
      return t("applyResult.APPLIED");
    case "REBASE_REQUIRED":
      return t("applyResult.REBASE_REQUIRED");
    case "FAILED":
      return t("applyResult.FAILED");
    case "SKIPPED":
      return t("applyResult.SKIPPED");
    default:
      return result;
  }
}

function formatPosition(
  t: ReturnType<typeof useTranslations>,
  dto: Record<string, unknown>,
) {
  const week = asNumber(dto.weekIndex);
  const day = asNumber(dto.dayIndex);
  const session = asNumber(dto.sessionIndex);
  if (week == null && day == null && session == null) return "";
  return t("position", {
    week: week ?? "-",
    day: day ?? "-",
    session: session ?? 1,
  });
}

function buildDecisionPreviewRows(
  t: ReturnType<typeof useTranslations>,
  result: CoachDecisionDraftToolResult,
): Array<{ label: string; value: string }> {
  const payload = asRecord(result.payload);
  const verified = coachDecisionPreviewRows(payload);
  if (verified.length)
    return verified.map((row) => ({
      label: `${row.position} · ${t(({ name: "workoutName", text: "workoutText", notes: "notes", sportType: "sportType" } as Record<string, string>)[row.field] ?? "positionLabel")}`,
      value: row.value,
    }));
  // Workout additions have their own structured preview below. Rendering the
  // DTO again as key/value rows would expose the workout DSL and duplicate the
  // same proposal. A composite schedule may still have verified update rows.
  if (result.decisionType === "PLAN_WORKOUT_ADD") return [];
  const dto = asRecord(payload.dto ?? payload.change);
  const rows: Array<{ label: string; value: string }> = [];
  const add = (labelKey: string, value: unknown) => {
    const text = formatDecisionFieldValue(t, labelKey, value);
    if (text) rows.push({ label: t(labelKey), value: text });
  };

  if (result.decisionType === "PLAN_WORKOUT_UPDATE") {
    const position = formatPosition(t, dto);
    if (position) rows.push({ label: t("positionLabel"), value: position });
    add("sportType", dto.sportType);
    add("workoutName", dto.name);
    add("workoutText", dto.text);
    add("notes", dto.notes);
    add("reason", dto.reason);
    return rows.slice(0, 6);
  }

  if (result.decisionType === "PLAN_WORKOUT_POSTPONE") {
    const position = formatPosition(t, payload);
    if (position) rows.push({ label: t("newPosition"), value: position });
    add("reason", payload.reason);
    return rows.slice(0, 4);
  }

  if (result.decisionType === "PLAN_WORKOUT_STATUS") {
    add("status", payload.status);
    add("reason", payload.reason);
    return rows.slice(0, 4);
  }

  if (result.decisionType === "PLAN_LIFECYCLE") {
    add("action", payload.action);
    add("startDate", payload.startDate);
    add("reason", payload.reason);
    return rows.slice(0, 4);
  }

  if (result.decisionType === "ACTIVITY_PLAN_LINK") {
    add("activity", payload.hashId);
    add("workout", payload.workoutId);
    return rows.slice(0, 4);
  }

  const keys = Object.keys(payload).slice(0, 4);
  for (const key of keys) {
    const raw = payload[key];
    const value =
      typeof raw === "string" ||
      typeof raw === "number" ||
      typeof raw === "boolean"
        ? String(raw)
        : "";
    if (value) rows.push({ label: key, value });
  }
  return rows;
}

function getWorkoutDrafts(result: CoachDecisionDraftToolResult) {
  const payload = asRecord(result.payload);
  if (result.decisionType === "PLAN_WORKOUT_ADD") {
    const dto = asRecord(payload.dto ?? payload.change);
    return Object.keys(dto).length ? [dto] : [];
  }
  if (result.decisionType === "PLAN_WORKOUT_SCHEDULE") {
    const additions = Array.isArray(payload.additions) ? payload.additions : [];
    return additions
      .map((item) => asRecord(asRecord(item).dto ?? item))
      .filter((item) => Object.keys(item).length > 0);
  }
  return [];
}

function WorkoutDraftPreview({
  dto,
  pending,
  compact = false,
  side = "after",
  number = 1,
  workoutId,
}: {
  dto: Record<string, unknown>;
  pending: boolean;
  compact?: boolean;
  side?: "before" | "after";
  number?: number;
  workoutId?: string;
}) {
  const t = useTranslations("AiCoachPage.decision");
  const sports = useTranslations("SportCatalog");
  const sportRaw = asText(dto.sportType) || "RUN";

  const sportLabel = getSportDisplayName(
    [],
    {
      sportType: sportRaw,
      sportDefinitionCode: asText(dto.sportDefinitionCode),
    },
    sports,
  );
  const name = asText(dto.name) || sportLabel;
  const position = formatPosition(t, dto);
  const notes = asText(dto.notes);
  if (compact)
    return (
      <PendingWorkoutCard
        workout={dto as Partial<IndependentWorkoutDraft["workout"]>}
        side={side}
        number={number}
        workoutId={workoutId || asText(dto.workoutId) || asText(dto.id)}
        label={pending ? t("willAdd") : undefined}
        action={pending ? "add" : "move"}
      />
    );

  return (
    <div className="rounded-control bg-card p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">
            {name}
          </div>
          <div className="mt-1 text-mobile-caption pc:text-xs text-muted-foreground">
            {[sportLabel, position].filter(Boolean).join(" · ")}
          </div>
        </div>
        {pending && (
          <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-mobile-caption pc:text-caption font-medium text-muted-foreground">
            {t("willAdd")}
          </span>
        )}
      </div>
      {dto.definition || asText(dto.text) ? (
        <DraftWorkoutPreview
          workout={dto as unknown as IndependentWorkoutDraft["workout"]}
        />
      ) : null}
      {notes ? (
        <p className="mt-2 whitespace-pre-line text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
          {notes}
        </p>
      ) : null}
    </div>
  );
}

function getDecisionSummary(
  t: ReturnType<typeof useTranslations>,
  result: CoachDecisionDraftToolResult,
  previewRows: Array<{ label: string; value: string }>,
): string {
  const selectedOption = (result.options ?? []).find(
    (option) => option.isSelected,
  );
  const selectedTitle = asText(selectedOption?.title);
  if (selectedTitle) return selectedTitle;

  const namedPreview = previewRows.find((row) =>
    [t("workoutName"), t("workoutText"), t("action")].includes(row.label),
  );
  if (namedPreview?.value) return namedPreview.value;

  const workoutName = getWorkoutDrafts(result)
    .map((draft) => asText(draft.name))
    .find(Boolean);
  if (workoutName) return workoutName;

  return t("suggestionTitle");
}

export function CoachDecisionDraftCard({
  result,
  dense,
  isApplied,
  confirmDisabled,
  showConfirmControls = true,
  inlinePreview = false,
  pendingCalendarWorkouts,
  pendingCalendarVersions,
  onConfirm,
}: {
  result: CoachDecisionDraftToolResult;
  dense?: boolean;
  isApplied?: boolean;
  confirmDisabled?: boolean;
  showConfirmControls?: boolean;
  inlinePreview?: boolean;
  pendingCalendarWorkouts?: import("@/api/plans").PlanWorkout[];
  pendingCalendarVersions?: import("@/api/ai-coach").PendingCoachDecision["calendarCourseVersions"];
  onConfirm?: (decisionId: string) => void;
}) {
  const t = useTranslations("AiCoachPage.decision");
  const schedulePreview = React.useContext(CoachSchedulePreviewContext);
  const [showAllProposalRows, setShowAllProposalRows] =
    React.useState(inlinePreview);
  const [isCancelling, setIsCancelling] = React.useState(false);
  const [isCancelled, setIsCancelled] = React.useState(false);
  const [cancelFailed, setCancelFailed] = React.useState(false);
  const actionLockRef = React.useRef(false);
  React.useEffect(() => {
    if (!confirmDisabled && !isCancelling) {
      actionLockRef.current = false;
    }
  }, [confirmDisabled, isCancelling]);
  const moveCopy = useTranslations("CalendarMove");
  const workspaceCopy = useTranslations("AiCoachPage.workspace");
  const schedulePlanId =
    result.decisionType === "PLAN_SCHEDULE"
      ? asText(result.payload?.planId)
      : "";
  const adjustmentId =
    asText(result.payload?.calendarAdjustmentId) || result.decisionId;
  const latestVersion = useCalendarAdjustment(
    schedulePlanId,
    schedulePlanId && schedulePreview ? adjustmentId : undefined,
  ).data;
  const historical = Boolean(
    latestVersion?.decisionId && latestVersion.decisionId !== result.decisionId,
  );
  const historicalVersionId = historical
    ? asText(result.payload?.previewId)
    : undefined;
  const historicalVersion = useCalendarAdjustment(
    schedulePlanId,
    historicalVersionId ? adjustmentId : undefined,
    historicalVersionId,
  ).data;
  const version = historical ? historicalVersion : latestVersion;
  const applied = Boolean(
    isApplied ||
    result.state === "APPLIED" ||
    (!historical && version?.state === CalendarAdjustmentState.Applied),
  );
  const restoredApply = !isApplied
    ? getRestoredStartDecisionApply(result)
    : null;
  const superseded = !applied && result.state === "SUPERSEDED";
  const rejected =
    !applied &&
    (isCancelled ||
      result.state === "REJECTED" ||
      (!historical && version?.state === CalendarAdjustmentState.Discarded) ||
      schedulePreview?.cancelledDecisionId === result.decisionId);
  const approved = !rejected && (applied || result.state === "APPROVED");
  const isHighRisk = result.riskTier === "HIGH";
  const proposal = getPlanProposalPresentation(result);
  const workoutDrafts = getWorkoutDrafts(result);
  const previewRows = buildDecisionPreviewRows(t, result);
  const summary = proposal?.title ?? getDecisionSummary(t, result, previewRows);
  const selectedOptions = (result.options ?? []).filter(
    (option) => option.isSelected,
  );
  const proposalRows = proposal
    ? [...proposal.rows]
        .filter(
          (row) =>
            !inlinePreview ||
            planProposalComparisonKind(
              row,
              proposal.mode,
              proposal.effectiveFrom,
            ) !== "PRESERVED",
        )
        .sort(
          (left, right) =>
            Number(
              planProposalComparisonKind(
                left,
                proposal.mode,
                proposal.effectiveFrom,
              ) === "PRESERVED",
            ) -
            Number(
              planProposalComparisonKind(
                right,
                proposal.mode,
                proposal.effectiveFrom,
              ) === "PRESERVED",
            ),
        )
    : [];
  const latestBlocked =
    latestVersion &&
    calendarAdjustmentRecoveryKeys(latestVersion)?.length === 0;
  const openScheduleDate =
    proposal?.rows.find((row) => row.changeKind === "CHANGED")?.scheduledDate ??
    proposal?.range?.from;
  const openSchedule = schedulePreview
    ? () => schedulePreview.open(result.decisionId, openScheduleDate)
    : undefined;
  if (historical && !inlinePreview) {
    const proposalVersion = historicalVersion?.presentation ?? proposal;
    if (proposalVersion)
      return (
        <CoachPlanReviewCard
          proposal={proposalVersion}
          status={t("supersededTitle")}
          footer={
            !latestBlocked && openSchedule ? (
              <DialogClose asChild>
                <Button size="sm" variant="secondary" onClick={openSchedule}>
                  {moveCopy("viewLatestAdjustment")}
                </Button>
              </DialogClose>
            ) : undefined
          }
        >
          <CoachScheduleReview proposal={proposalVersion} />
        </CoachPlanReviewCard>
      );
  }
  const recoveryKeys = version ? calendarAdjustmentRecoveryKeys(version) : null;
  if (!inlinePreview && version && (version.isVersioned || recoveryKeys)) {
    if (recoveryKeys?.length === 0)
      return (
        <CalendarAdjustmentUnavailableNotice
          adjustment={version}
          onViewSchedule={openSchedule}
        />
      );
    return (
      <CoachPlanReviewCard
        proposal={version.presentation}
        status={moveCopy(`adjustmentStates.${version.state}`)}
        footer={(close) => (
          <>
            {openSchedule ? (
              <DialogClose asChild>
                <Button size="sm" variant="secondary" onClick={openSchedule}>
                  {workspaceCopy("openCalendar")}
                </Button>
              </DialogClose>
            ) : null}
            {showConfirmControls ? (
              <CalendarAdjustmentControls
                adjustment={version}
                onOpenRecovery={
                  openSchedule
                    ? () => {
                        close();
                        openSchedule();
                      }
                    : undefined
                }
                disabled={
                  confirmDisabled ||
                  schedulePreview?.isEditingAdjustment?.(version.id)
                }
              />
            ) : null}
          </>
        )}
      >
        <CoachScheduleReview proposal={version.presentation} />
      </CoachPlanReviewCard>
    );
  }

  const scheduleProposal =
    proposal?.mode === "SCHEDULE" && schedulePreview
      ? (version?.presentation ?? proposal)
      : undefined;
  const canOpenSchedule =
    scheduleProposal &&
    openSchedule &&
    !applied &&
    !rejected &&
    !superseded &&
    scheduleProposal.rows.some(
      (row) => row.changeKind && row.changeKind !== "PRESERVED",
    );
  const readyVersion =
    scheduleProposal &&
    !applied &&
    !rejected &&
    !superseded &&
    version?.state === CalendarAdjustmentState.Ready
      ? version
      : undefined;
  const proposalStatus = applied
    ? t("appliedBadge")
    : superseded
      ? t("supersededTitle")
      : rejected
        ? t("rejectedTitle")
        : approved
          ? t("approvedTitle")
          : moveCopy("adjustmentStates.READY");

  const confirmation = superseded ? (
    <p role="status" className="text-xs text-muted-foreground">
      {t("supersededTitle")}
    </p>
  ) : showConfirmControls && (onConfirm || approved || rejected) ? (
    <Confirmation
      approval={{
        id: result.decisionId,
        approved: rejected ? false : approved ? true : undefined,
      }}
      state={
        rejected
          ? "output-denied"
          : applied
            ? "output-available"
            : approved
              ? "approval-responded"
              : "approval-requested"
      }
      className="w-full bg-transparent p-0 dark:bg-transparent"
      aria-label={t("suggestionTitle")}
    >
      <ConfirmationRequest>
        <p className="text-xs leading-5 text-muted-foreground">
          {t("confirmHint")}
        </p>
      </ConfirmationRequest>
      <ConfirmationAccepted>
        <p
          role="status"
          className="flex items-center gap-2 text-xs leading-5 text-muted-foreground"
        >
          <HugeIcon icon={CheckmarkCircle02Icon} className="size-3.5 shrink-0" />
          {applied ? t("appliedTitle") : t("approvedHint")}
        </p>
      </ConfirmationAccepted>
      <ConfirmationRejected>
        <p
          role="status"
          className="flex items-center gap-2 text-xs leading-5 text-muted-foreground"
        >
          <HugeIcon icon={CancelCircleIcon} className="size-3.5 shrink-0" />
          {t("rejectedHint")}
        </p>
      </ConfirmationRejected>
      {cancelFailed && (
        <p role="alert" className="text-xs text-destructive">
          {t("rejectFailed")}
        </p>
      )}
      <ConfirmationActions>
        {proposal ? (
          <ConfirmationAction
            type="button"
            size="sm"
            variant="ghost"
            disabled={
              confirmDisabled ||
              isCancelling ||
              schedulePreview?.isEditingAdjustment?.(result.decisionId)
            }
            onClick={() => {
              if (actionLockRef.current) return;
              actionLockRef.current = true;
              setIsCancelling(true);
              setCancelFailed(false);
              void rejectCoachDecision(
                result.decisionId,
                "user_cancelled_plan_proposal",
              )
                .then(() => setIsCancelled(true))
                .catch(() => setCancelFailed(true))
                .finally(() => {
                  actionLockRef.current = false;
                  setIsCancelling(false);
                });
            }}
          >
            {t("cancelButton")}
          </ConfirmationAction>
        ) : null}
        <ConfirmationAction
          type="button"
          size="sm"
          disabled={
            confirmDisabled ||
            isCancelling ||
            schedulePreview?.isEditingAdjustment?.(result.decisionId)
          }
          onClick={() => {
            if (actionLockRef.current) return;
            actionLockRef.current = true;
            onConfirm?.(result.decisionId);
          }}
        >
          {proposal?.mode === "SCHEDULE"
            ? t("applyScheduleButton")
            : proposal?.mode === "START"
              ? t("applyStartButton")
              : proposal?.mode === "SUPERSEDE"
                ? t("applySupersessionButton")
                : proposal
                  ? t("applyAdaptationButton")
                  : t("confirmButton")}
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  ) : null;
  const verifiedChanges = Array.isArray(result.payload?.verifiedChanges)
    ? result.payload.verifiedChanges.map(asRecord)
    : [];
  const details = (
    <div className="space-y-3">
      {inlinePreview && !proposal
        ? verifiedChanges.map((change, index) => {
            const versions =
              pendingCalendarVersions?.[asText(change.workoutId)];
            const before = { ...asRecord(change.before), ...versions?.before };
            const after = {
              ...before,
              ...asRecord(change.dto),
              ...versions?.after,
            };
            return (
              <div
                key={asText(change.workoutId) || index}
                className="@container"
              >
                <div className="grid grid-cols-1 gap-2 @min-[26rem]:grid-cols-2">
                  {(
                    [
                      { side: "before", dto: before },
                      { side: "after", dto: after },
                    ] as const
                  ).map(({ side, dto }) => (
                    <section
                      key={side}
                      role="group"
                      aria-label={moveCopy(side)}
                      className="min-w-0 space-y-1"
                    >
                      <p className="text-xs font-medium text-muted-foreground">
                        {moveCopy(side)}
                      </p>
                      <WorkoutDraftPreview
                        dto={dto}
                        pending={false}
                        compact
                        side={side}
                        number={index + 1}
                        workoutId={asText(change.workoutId)}
                      />
                    </section>
                  ))}
                </div>
              </div>
            );
          })
        : null}
      {inlinePreview && proposal ? (
        <CoachPlanChangeComparison
          rows={proposalRows.map((row) => {
            const version =
              pendingCalendarVersions?.[
                row.workoutId || row.candidateKey || ""
              ];
            return {
              ...row,
              before: version?.before
                ? formatWorkoutDuration(version.before.summary.durationSeconds)
                : "",
              after: version?.after
                ? formatWorkoutDuration(version.after.summary.durationSeconds)
                : "",
              rationale: "",
            };
          })}
          mode={proposal.mode}
          effectiveFrom={proposal.effectiveFrom}
        />
      ) : scheduleProposal ? (
        <CoachScheduleReview
          proposal={scheduleProposal}
          initialMove={schedulePreview?.initialMove}
        />
      ) : proposal ? (
        <>
          {proposal.rolling ? (
            <RollingStartSummary
              rolling={proposal.rolling}
              pending={!applied}
            />
          ) : null}
          {(proposal.mode === "START" || proposal.mode === "SCHEDULE") &&
          proposal.calendarDraft &&
          proposal.startDate &&
          proposal.calendarTimeZone ? (
            <CoachPlanDraftCalendarPreview
              windowOnly={Boolean(proposal.rolling)}
              generationWindow={
                proposal.rolling
                  ? {
                      from: proposal.rolling.generatedFrom,
                      through: proposal.rolling.generatedThrough,
                    }
                  : undefined
              }
              draft={proposal.calendarDraft}
              startDate={proposal.calendarDraftStartDate ?? proposal.startDate}
              calendarTimeZone={proposal.calendarTimeZone}
              scheduleConstraints={proposal.scheduleConstraints}
            />
          ) : null}
          <CoachScheduleRules proposal={proposal} />
          {proposal.relatedCalendarConflicts?.length ? (
            <div className="flex min-w-0 flex-col gap-2 rounded-md bg-muted px-3 py-3">
              <CoachCard.SectionTitle>
                {t("relatedCalendarConflicts")}
              </CoachCard.SectionTitle>
              <p className="text-xs leading-5 text-muted-foreground">
                {t("relatedCalendarUnmanaged")}
              </p>
              <ul className="flex min-w-0 list-disc flex-col gap-1 pl-4 text-xs leading-5">
                {proposal.relatedCalendarConflicts.map((conflict, index) => (
                  <li
                    key={`${conflict.workoutId}:${conflict.code}:${index}`}
                    className="min-w-0 break-words"
                  >
                    <time dateTime={conflict.date}>{conflict.date}</time>
                    {" · "}
                    <span>{conflict.name || t("workoutName")}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(proposal.mode === "START" || proposal.mode === "SCHEDULE"
              ? ([
                  "total",
                  "changed",
                  "added",
                  "deleted",
                  "preserved",
                  "protected",
                ] as const)
              : (["total", "changed", "preserved", "skipped"] as const)
            ).map((key) => (
              <div
                key={key}
                className="rounded-control bg-card px-3 py-2"
              >
                <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                  {t(key)}
                </div>
                <div className="mt-1 text-sm font-semibold tabular-nums text-foreground">
                  {proposal.counts[key]}
                </div>
              </div>
            ))}
          </div>
          {proposalRows.length ? (
            <div className="space-y-3">
              <CoachCard.SectionTitle>
                {t("changePreview")}
              </CoachCard.SectionTitle>
              <CoachPlanChangeComparison
                rows={
                  showAllProposalRows ? proposalRows : proposalRows.slice(0, 10)
                }
                mode={proposal.mode}
                effectiveFrom={proposal.effectiveFrom}
                footer={
                  proposalRows.length > 10 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-expanded={showAllProposalRows}
                      onClick={() => setShowAllProposalRows((value) => !value)}
                    >
                      {showAllProposalRows ? <HugeIcon icon={ArrowUp01Icon} /> : <HugeIcon icon={ArrowDown01Icon} />}
                      {showAllProposalRows ? t("showLess") : t("showAll")}
                    </Button>
                  ) : null
                }
              />
            </div>
          ) : null}
          <CoachPlanProposalContext proposal={proposal} />
          {proposal.warnings.map((warning) => (
            <div
              key={warning}
              className="rounded-control bg-warning-soft px-3 py-2 text-xs text-warning"
            >
              {warning}
            </div>
          ))}
        </>
      ) : null}
      {workoutDrafts.map((draft, index) => (
        <WorkoutDraftPreview
          key={`${asText(draft.name)}:${asNumber(draft.weekIndex)}:${asNumber(draft.dayIndex)}:${index}`}
          dto={{
            ...draft,
            ...pendingCalendarWorkouts?.find(
              (workout) =>
                workout.id === `coach-decision:${result.decisionId}:${index}`,
            ),
          }}
          pending={!approved && !rejected}
          compact={inlinePreview}
          number={index + 1}
          workoutId={`coach-decision:${result.decisionId}:${index}`}
        />
      ))}
      {!proposal &&
      previewRows.length > 0 &&
      (!inlinePreview || (!verifiedChanges.length && !workoutDrafts.length)) ? (
        <div className="space-y-2 rounded-control bg-card px-3 py-3">
          <CoachCard.SectionTitle>{t("changePreview")}</CoachCard.SectionTitle>
          {previewRows.map((row) => (
            <CoachCard.MetaRow
              key={`${row.label}:${row.value}`}
              label={row.label}
            >
              {row.value}
            </CoachCard.MetaRow>
          ))}
        </div>
      ) : null}
      {!inlinePreview && !proposal && selectedOptions.length > 0 ? (
        <div className="space-y-2 rounded-control bg-card px-3 py-3">
          <CoachCard.SectionTitle>{t("selectedOption")}</CoachCard.SectionTitle>
          {selectedOptions.map((option) => (
            <div
              key={option.optionKey}
              className="text-mobile-caption pc:text-xs leading-5 text-foreground"
            >
              {option.title || option.optionKey}
            </div>
          ))}
        </div>
      ) : null}
      {!inlinePreview && result.rationale ? (
        <div className="px-1 pt-1 text-xs leading-5 text-muted-foreground">
          <CoachCard.SectionTitle className="mb-1">
            {t("whyThis")}
          </CoachCard.SectionTitle>
          <p>{result.rationale}</p>
        </div>
      ) : null}
    </div>
  );
  const reviewConfirmation =
    !scheduleProposal || !schedulePreview?.confirmInPreview
      ? confirmation
      : null;
  if (inlinePreview) return details;
  const draftCard =
    proposal && proposal.mode !== "START" ? (
      <CoachPlanReviewCard
        proposal={scheduleProposal ?? proposal}
        status={proposalStatus}
        footer={
          canOpenSchedule || readyVersion || reviewConfirmation ? (
            <>
              {canOpenSchedule ? (
                <DialogClose asChild>
                  <Button size="sm" variant="secondary" onClick={openSchedule}>
                    {workspaceCopy("openCalendar")}
                  </Button>
                </DialogClose>
              ) : null}
              {readyVersion ? (
                <CalendarAdjustmentControls
                  adjustment={readyVersion}
                  disabled={
                    confirmDisabled ||
                    schedulePreview?.isEditingAdjustment?.(readyVersion.id)
                  }
                />
              ) : (
                reviewConfirmation
              )}
            </>
          ) : undefined
        }
      >
        {details}
      </CoachPlanReviewCard>
    ) : (
      <CoachCard
        tone={
          workoutDrafts.length ? "neutral" : isHighRisk ? "warning" : "info"
        }
        icon={
          workoutDrafts.length ? (
            <HugeIcon icon={CalendarAdd01Icon} className="h-4 w-4" />
          ) : isHighRisk ? (
            <HugeIcon icon={ShieldAlertIcon} className="h-4 w-4" />
          ) : (
            <HugeIcon icon={GitBranchIcon} className="h-4 w-4" />
          )
        }
        title={summary}
        subtitle={
          applied || rejected || approved || superseded
            ? undefined
            : (proposal?.summary ??
              (workoutDrafts.length
                ? t("workoutDraftSubtitle")
                : t("draftSubtitle")))
        }
        headerRight={
          applied ? (
            <span className="text-xs text-muted-foreground">
              {t("appliedBadge")}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {superseded
                ? t("supersededTitle")
                : rejected
                  ? t("rejectedTitle")
                  : approved
                    ? t("approvedTitle")
                    : isHighRisk
                      ? t("reviewBadge")
                      : t("draftBadge")}
            </span>
          )
        }
        dense={dense}
        footer={confirmation}
      >
        {details}
      </CoachCard>
    );
  return (
    <>
      {draftCard}
      {restoredApply ? (
        <CoachDecisionAppliedCard result={restoredApply} dense={dense} />
      ) : null}
    </>
  );
}

export function CoachDecisionAppliedCard({
  result,
  dense,
  rebasePending,
  onReanalyze,
}: {
  result: CoachDecisionApplyToolResult;
  dense?: boolean;
  rebasePending?: boolean;
  onReanalyze?: (decisionId: string) => void;
}) {
  const t = useTranslations("AiCoachPage.decision");
  const applied = result.result === "APPLIED";
  const receipt = asRecord(result.receipt);
  const rolling = parseRollingPresentation(
    asRecord(receipt.presentation).rolling,
    asText(receipt.startDate),
  );
  const range = asRecord(receipt.range);
  const scheduleRange =
    isCalendarDate(range.from) && isCalendarDate(range.to)
      ? { from: range.from, to: range.to }
      : undefined;
  const startReceipt =
    applied &&
    (receipt.mode === "START" || receipt.mode === "SCHEDULE") &&
    receipt.readbackVerified === true;
  const rebaseRequired = result.result === "REBASE_REQUIRED";
  return (
    <CoachCard
      tone={applied ? "success" : "warning"}
      icon={
        applied ? (
          <HugeIcon icon={CheckmarkCircle02Icon} className="h-4 w-4" />
        ) : (
          <HugeIcon icon={Alert02Icon} className="h-4 w-4" />
        )
      }
      title={
        applied
          ? t("appliedTitle")
          : rebaseRequired
            ? t("rebaseTitle")
            : t("applyResultTitle")
      }
      subtitle={getApplyResultLabel(t, result.result)}
      dense={dense}
      footer={
        rebaseRequired && onReanalyze ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={rebasePending}
            onClick={() => onReanalyze(result.decisionId)}
          >
            {rebasePending ? (
              <HugeIcon icon={Loading03Icon} className="mr-2 size-4 animate-spin" />
            ) : (
              <HugeIcon icon={RefreshIcon} className="mr-2 size-4" />
            )}
            {rebasePending ? t("rebaseStarting") : t("rebaseButton")}
          </Button>
        ) : null
      }
    >
      <div className="space-y-2">
        {startReceipt ? (
          <>
            {rolling ? <RollingStartSummary rolling={rolling} /> : null}
            <CoachScheduleRules
              proposal={{
                calendarTimeZone: asText(receipt.calendarTimeZone),
                range: scheduleRange,
                qualityContract: (() => {
                  try {
                    return parsePlanQualityContract(
                      receipt.qualityContract ?? undefined,
                    );
                  } catch {
                    return undefined;
                  }
                })(),
                scheduleConstraints: (() => {
                  try {
                    return parseScheduleConstraints(
                      receipt.scheduleConstraints,
                    );
                  } catch {
                    return undefined;
                  }
                })(),
              }}
            />
            <p role="status" className="text-xs text-muted-foreground">
              {t("readbackVerified")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("scheduleSyncImpact")}
            </p>
            <CoachCard.MetaRow label={t("startDate")}>
              {[asText(receipt.startDate), asText(receipt.calendarTimeZone)]
                .filter(Boolean)
                .join(" · ")}
            </CoachCard.MetaRow>
            {(
              [
                ["changed", "changedWorkoutCount"],
                ["added", "addedWorkoutCount"],
                ["deleted", "deletedWorkoutCount"],
                ["preserved", "preservedWorkoutCount"],
                ...(receipt.mode === "SCHEDULE"
                  ? [["protected", "protectedWorkoutCount"] as const]
                  : []),
              ] as const
            ).map(([label, key]) => (
              <CoachCard.MetaRow key={key} label={t(label)}>
                {asNumber(receipt[key]) ?? "—"}
              </CoachCard.MetaRow>
            ))}
          </>
        ) : null}
        {applied
          ? coachDecisionPreviewRows(result.receipt).map((row) => (
              <CoachCard.MetaRow
                key={row.key}
                label={`${row.position} · ${t(({ name: "workoutName", text: "workoutText", notes: "notes", sportType: "sportType" } as Record<string, string>)[row.field] ?? "positionLabel")}`}
              >
                {row.value}
              </CoachCard.MetaRow>
            ))
          : null}
        {rebaseRequired ? (
          <div className="rounded-control bg-card px-3 py-2 text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
            {t("rebaseNoChange")}
          </div>
        ) : null}
      </div>
    </CoachCard>
  );
}
