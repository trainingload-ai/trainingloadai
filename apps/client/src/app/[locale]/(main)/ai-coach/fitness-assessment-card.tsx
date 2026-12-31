"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { CoachCard } from "./cards/CoachCard";
import {
  isFitnessResult,
  fitnessMessageKey,
  fitnessAdoptionMessageKey,
  fitnessMetricLabel,
  canRecomputeFitnessResult,
} from "@shared/fitness-assessment";

const PACE_SEC_UNIT_SUFFIX: Record<string, string> = {
  "s/km": "/km",
  "s/mi": "/mi",
  "s/100m": "/100m",
  "s/100yd": "/100yd",
};

function formatPaceSeconds(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

function formatFitnessChangePill(
  label: string,
  currentValue: number | null,
  value: number,
  unit: string,
): string {
  const unitTrimmed = unit.trim();
  const paceSuffix = PACE_SEC_UNIT_SUFFIX[unitTrimmed];
  if (paceSuffix) {
    const prev =
      currentValue != null && Number.isFinite(currentValue)
        ? formatPaceSeconds(currentValue)
        : "—";
    return `${label} ${prev} → ${formatPaceSeconds(value)}${paceSuffix}`;
  }
  const prev =
    currentValue != null && Number.isFinite(currentValue)
      ? String(currentValue)
      : "—";
  return `${label} ${prev} → ${value}${unitTrimmed ? ` ${unitTrimmed}` : ""}`;
}

export function FitnessAssessmentCard({
  input,
  disabled,
  onAction,
}: {
  input: unknown;
  disabled?: boolean;
  onAction?: (text: string, content: unknown) => void | Promise<void>;
}) {
  const t = useTranslations("AiCoachPage.fitnessAssessment");
  const metricText = useTranslations("dashboard.fitnessStatus");
  const metricLabel = (metric: Parameters<typeof fitnessMetricLabel>[0]) =>
    fitnessMetricLabel(metric, metricText("vo2Max.title"));
  const [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState(false),
    [checkedAt, setCheckedAt] = useState<number | null>(null);
  useEffect(() => {
    setCheckedAt(Date.now());
  }, []);
  if (!isFitnessResult(input)) return null;
  const r = input;
  if (
    (r.status !== "ESTIMATED" && r.status !== "OBSERVATION_ONLY") ||
    (r.candidates.length === 0 && r.observations.length === 0)
  ) {
    return null;
  }
  const send = async (text: string, content: unknown) => {
    if (!onAction || busy || disabled) return;
    setBusy(true);
    setError(false);
    try {
      await onAction(text, content);
      setSent(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const locked = !!disabled || busy || sent || !onAction;
  const canRecompute =
    checkedAt !== null && canRecomputeFitnessResult(r, checkedAt);
  const canOfferWorkout = r.nextActions.includes("OFFER_WORKOUT");
  const hasActions = canRecompute || canOfferWorkout;
  const sportLabel = t(`sports.${r.sport}`);
  const effectiveDate = r.applyOptions[0]?.effectiveDate;

  const pills: Array<{ key: string; label: string }> =
    r.applyOptions.length > 0
      ? r.applyOptions.flatMap((o) =>
          o.changes.map((c) => ({
            key: `${o.id}:${c.metric}`,
            label: formatFitnessChangePill(
              metricLabel(c.metric),
              c.currentValue,
              c.value,
              c.unit,
            ),
          })),
        )
      : r.candidates.length > 0
        ? r.candidates.map((c) => ({
            key: c.metric,
            label: formatFitnessChangePill(
              metricLabel(c.metric),
              c.currentValue,
              c.value,
              c.unit,
            ),
          }))
        : r.observations.map((o) => ({
            key: o.metric,
            label: `${
              fitnessMessageKey("observations", o.metric)
                ? t(fitnessMessageKey("observations", o.metric)!)
                : o.metric
            }: ${o.value.toFixed(1)} ${o.unit}`,
          }));

  const showObservedCaution =
    r.status === "OBSERVATION_ONLY" &&
    !r.application &&
    r.applyOptions.length > 0;

  return (
    <article
      data-fitness-assessment-card=""
      className="not-prose w-full min-w-0 space-y-2 rounded-card bg-card px-4 py-3 text-sm shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-foreground">
              {sportLabel}
            </span>
            {effectiveDate ? (
              <span className="text-xs tabular-nums text-muted-foreground">
                {effectiveDate}
              </span>
            ) : null}
            {r.application ? (
              <span className="text-xs text-muted-foreground">
                {t("adopted")}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {pills.map((pill) => (
              <span
                key={pill.key}
                className="inline-flex items-center rounded-full bg-surface px-3 py-1 text-xs font-medium tabular-nums text-foreground"
              >
                {pill.label}
              </span>
            ))}
          </div>
          {showObservedCaution ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {t(fitnessAdoptionMessageKey(r))}
            </p>
          ) : null}
          {r.applyOptions.length === 0 && r.reasonCode ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {t(`reasons.${r.reasonCode}`)}
            </p>
          ) : null}
        </div>

        {hasActions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {canRecompute ? (
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full px-4"
                disabled={locked}
                onClick={() =>
                  void send(t("recompute"), {
                    kind: "fitness_recompute",
                    taskId: r.taskId,
                    calculationId: r.calculationId,
                  })
                }
              >
                {t("recompute")}
              </Button>
            ) : null}
            {canOfferWorkout ? (
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full px-4"
                disabled={locked}
                onClick={() =>
                  void send(t("testDraft"), {
                    kind: "fitness_workout_request",
                    taskId: r.taskId,
                  })
                }
              >
                {t("testDraft")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {sent ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("sent")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {t("failure")}
        </p>
      ) : null}
    </article>
  );
}

export function FitnessTrackingCard({
  input,
  onAction,
  disabled,
}: {
  input: unknown;
  disabled?: boolean;
  onAction?: (text: string, content: unknown) => void | Promise<void>;
}) {
  const t = useTranslations("AiCoachPage.fitnessAssessment");
  const [sent, setSent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const r = input as {
    kind?: string;
    taskId?: string;
    workoutId?: string;
    workoutName?: string;
  };
  if (r?.kind !== "fitness_tracking_offer" || !r.taskId || !r.workoutId)
    return null;
  const send = async (action: "START" | "STOP") => {
    if (disabled || sent || busy) return;
    setBusy(true);
    setError(false);
    try {
      await onAction?.(
        t(
          action === "START" ? "tracking.startMessage" : "tracking.stopMessage",
        ),
        {
          kind: "fitness_tracking_reply",
          taskId: r.taskId,
          workoutId: r.workoutId,
          action,
        },
      );
      setSent(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <CoachCard title={r.workoutName ?? t("tracking.title")}>
      <p className="mb-3 text-sm">{t("tracking.description")}</p>
      <div className="flex gap-2">
        <Button
          disabled={disabled || sent || busy || !onAction}
          onClick={() => void send("START")}
        >
          {t("tracking.start")}
        </Button>
        <Button
          variant="outline"
          disabled={disabled || sent || busy || !onAction}
          onClick={() => void send("STOP")}
        >
          {t("tracking.stop")}
        </Button>
      </div>
      {error && <p role="alert">{t("failure")}</p>}
    </CoachCard>
  );
}
