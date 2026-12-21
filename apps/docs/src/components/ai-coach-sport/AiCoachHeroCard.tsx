"use client";

import { Fragment, useRef, useState } from "react";
import { ArrowRight, Check, RotateCcw } from "lucide-react";
import { PlanIcon } from "@/components/icons/client-icons";
import type { AiCoachPage, AiCoachPageLabels } from "@/lib/ai-coach-pages";
import styles from "./ai-coach-sport.module.css";

type ConfirmState = "pending" | "confirmed" | "skipped";

export function AiCoachHeroCard({
  card,
  labels,
  repetitions,
}: {
  card: AiCoachPage["heroCard"];
  repetitions: 3 | 4;
  labels: Pick<
    AiCoachPageLabels,
    | "athleteLabel"
    | "coachLabel"
    | "previewPrefix"
    | "syncedPrefix"
    | "skippedPrefix"
    | "skipButton"
    | "confirmButton"
    | "resetButton"
  >;
}) {
  const [state, setState] = useState<ConfirmState>("pending");
  const primaryButtonRef = useRef<HTMLButtonElement>(null);

  const isPending = state === "pending";
  const prefix =
    state === "confirmed"
      ? labels.syncedPrefix
      : state === "skipped"
        ? labels.skippedPrefix
        : labels.previewPrefix;
  const summary =
    state === "confirmed"
      ? card.confirmedSummary
      : state === "skipped"
        ? card.skippedSummary
        : card.previewSummary;

  const StatusIcon = state === "confirmed" ? Check : PlanIcon;

  return (
    <div className={styles.heroCard} data-testid="ai-coach-hero-card">
      <dl className={styles.telemetryStrip}>
        {card.telemetry.map((metric) => (
          <div key={metric.label} className={styles.telemetryCell}>
            <dt className={styles.telemetryLabel} data-metric={metric.label}>
              {metric.label}
            </dt>
            <dd className={styles.telemetryValue}>{metric.value}</dd>
          </div>
        ))}
      </dl>

      <div className={styles.conversationBody}>
        <div>
          <div className={styles.turnMeta}>{labels.athleteLabel}</div>
          <p className={styles.turnPrompt}>{card.athletePrompt}</p>
        </div>

        <div>
          <div className={styles.turnMeta}>{labels.coachLabel}</div>
          <p className={styles.turnReply}>{card.coachReply}</p>
        </div>

        <div className={styles.workoutStrip} aria-hidden="true">
          <div className={styles.aerobic}>{card.workout.endurance}</div>
          <ArrowRight size={14} className="shrink-0" />
          <div className={styles.intervals}>
            <div className={styles.intervalBars}>
              {Array.from({ length: repetitions }, (_, index) => (
                <Fragment key={index}>
                  {index > 0 && <span className={styles.recovery} />}
                  <span className={styles.effort} />
                </Fragment>
              ))}
            </div>
            {card.workout.intervals}
          </div>
          {card.workout.longRun && (
            <div className={styles.aerobic}>{card.workout.longRun}</div>
          )}
        </div>
      </div>

      <div className={styles.confirmBar}>
        <div
          role="status"
          data-state={state}
          className={styles.confirmStatus}
        >
          <StatusIcon
            size={15}
            aria-hidden="true"
            className={styles.confirmStatusIcon}
          />
          <span>
            <strong className="font-semibold">{prefix}</strong>
            {" · "}
            {summary}
          </span>
        </div>

        <div className={styles.confirmActions}>
          {isPending ? (
            <button
              type="button"
              className={styles.skipButton}
              onClick={() => {
                setState("skipped");
                primaryButtonRef.current?.focus({ preventScroll: true });
              }}
            >
              {labels.skipButton}
            </button>
          ) : null}

          <button
            ref={primaryButtonRef}
            type="button"
            className={styles.confirmButton}
            onClick={() => setState(isPending ? "confirmed" : "pending")}
          >
            {isPending ? null : <RotateCcw size={13} aria-hidden="true" />}
            <span>
              {isPending ? labels.confirmButton : labels.resetButton}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
