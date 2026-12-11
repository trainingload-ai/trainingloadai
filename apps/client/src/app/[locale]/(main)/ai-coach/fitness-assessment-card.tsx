"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { CoachCard } from "./cards/CoachCard";
import {
  isFitnessResult,
  fitnessMessageKey,
  fitnessAdoptionMessageKey,
  fitnessMetricLabel,
  canRecomputeFitnessResult,
  isFitnessApplyOptionExpired,
} from "@shared/fitness-assessment";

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
    [checkedAt, setCheckedAt] = useState(Date.now);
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
  const canRecompute = canRecomputeFitnessResult(r, checkedAt);
  const canOfferWorkout = r.nextActions.includes("OFFER_WORKOUT");
  const hasActions =
    r.applyOptions.length > 0 || canRecompute || canOfferWorkout;
  const sportLabel = t(`sports.${r.sport}`);

  return (
    <article
      data-fitness-assessment-card=""
      className="not-prose w-full min-w-0 space-y-2 rounded-card bg-card p-4 text-sm shadow-card"
    >
      {r.applyOptions.length > 0 ? (
        <div className="space-y-3">
          {r.applyOptions.map((o) => (
            <div key={o.id} className="space-y-1">
              <p className="text-xs tabular-nums text-muted-foreground">
                {[o.effectiveDate, sportLabel].filter(Boolean).join(" · ")}
              </p>
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {o.changes
                  .map(
                    (c) =>
                      `${metricLabel(c.metric)} ${c.currentValue ?? "—"} → ${c.value} ${c.unit}`,
                  )
                  .join(" · ")}
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                {r.application ? t("adopted") : t(fitnessAdoptionMessageKey(r))}
              </p>
              {!r.application ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("zoneImpact")}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : r.candidates.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{sportLabel}</p>
          {r.candidates.map((c) => (
            <p
              key={c.metric}
              className="text-sm font-semibold tabular-nums text-foreground"
            >
              {metricLabel(c.metric)} {c.currentValue ?? "—"} → {c.value}{" "}
              {c.unit}
            </p>
          ))}
          {r.reasonCode ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {t(`reasons.${r.reasonCode}`)}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{sportLabel}</p>
          {r.observations.map((o) => (
            <p
              key={o.metric}
              className="text-sm font-semibold tabular-nums text-foreground"
            >
              {fitnessMessageKey("observations", o.metric)
                ? t(fitnessMessageKey("observations", o.metric)!)
                : o.metric}
              : {o.value.toFixed(1)} {o.unit}
            </p>
          ))}
        </div>
      )}

      {hasActions ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {r.applyOptions.map((o) => (
            <Button
              key={o.id}
              size="sm"
              disabled={
                locked ||
                !!r.application ||
                o.changes.some((c) => c.metric === "VDOT") ||
                isFitnessApplyOptionExpired(o, checkedAt)
              }
              onClick={() => {
                const now = Date.now();
                if (isFitnessApplyOptionExpired(o, now)) {
                  setCheckedAt(now);
                  return;
                }
                void send(t("apply"), {
                  kind: "fitness_apply_confirmation",
                  calculationId: r.calculationId,
                  applyOptionId: o.id,
                  proposalDigest: o.proposalDigest,
                });
              }}
            >
              {r.application ? t("adopted") : t("apply")}
            </Button>
          ))}
          {canRecompute ? (
            <Button
              size="sm"
              variant="outline"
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
              variant="outline"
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
