"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import {
  CoachIcon,
  PlanIcon,
  RestIcon,
  RideIcon,
} from "@/components/icons/client-icons";
import type {
  CalendarDaySlot,
  CyclingAnimationCopy,
} from "./cycling-coach-animation-data";
import styles from "./endurance-plan-hub.module.css";

// Total cycle ≈ 18.5s — calm reading cadence for each stage
const STAGE_DURATIONS_MS = [3200, 3600, 4600, 2600, 4500] as const;

function WorkoutMiniBars({
  bars,
  tone,
  spiked = false,
}: {
  bars: readonly number[];
  tone: "aerobic" | "threshold" | "tempo" | "recovery";
  spiked?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 80 22"
      className={styles.animBarsSvg}
      data-tone={spiked ? "spike" : tone}
      aria-hidden="true"
    >
      {bars.map((pct, i) => {
        const h = Math.max(3, Math.round((pct / 100) * 20));
        return (
          <rect
            key={i}
            x={i * 10 + 1}
            y={21 - h}
            width={7}
            height={h}
            rx={1.5}
          />
        );
      })}
    </svg>
  );
}

function DayTile({
  day,
  stage,
  copy,
  staggerIndex,
}: {
  day: CalendarDaySlot;
  stage: number;
  copy: CyclingAnimationCopy;
  staggerIndex: number;
}) {
  const hasActual = Boolean(day.actualEvent) && stage >= 1;
  const hasProposal = Boolean(day.proposed);
  const isDraftPhase = hasProposal && (stage === 2 || stage === 3);
  const isConfirmedPhase = hasProposal && stage >= 4;
  const isProtected = Boolean(day.protectedBadge) && stage >= 2;
  const isProposedRest = Boolean(day.proposed?.isRest);

  const isEmpty = !day.planned && !hasActual;

  const stateAttr = isConfirmedPhase
    ? "confirmed"
    : isDraftPhase
      ? "draft"
      : hasActual
        ? "actual"
        : isProtected
          ? "protected"
          : isEmpty
            ? "rest"
            : "planned";

  const showRestGlyph =
    isEmpty || ((isDraftPhase || isConfirmedPhase) && isProposedRest);

  const activeBars =
    isDraftPhase || isConfirmedPhase
      ? day.proposed?.isRest
        ? null
        : day.proposed?.intensityBars
          ? {
              bars: day.proposed.intensityBars,
              tone: day.proposed.zoneTone,
              spiked: false,
            }
          : null
      : hasActual && day.actualEvent?.intensityBars
        ? {
            bars: day.actualEvent.intensityBars,
            tone: "threshold" as const,
            spiked: true,
          }
        : day.planned
          ? {
              bars: day.planned.intensityBars,
              tone: day.planned.zoneTone,
              spiked: false,
            }
          : null;

  return (
    <article
      className={styles.animDayTile}
      data-day-id={day.id}
      data-mobile-focus={day.mobileFocus ? "true" : undefined}
      data-day-state={stateAttr}
      data-is-rest={showRestGlyph ? "true" : undefined}
      style={{ ["--stagger" as string]: `${staggerIndex * 65}ms` }}
    >
      <div className={styles.animDayTop}>
        <span className={styles.animDayLabel}>{day.dayShort}</span>
        {isDraftPhase ? (
          <span className={styles.animStatePill} data-variant="draft">
            {copy.draftBadge}
          </span>
        ) : isConfirmedPhase ? (
          <span className={styles.animStatePill} data-variant="confirmed">
            <Check className="size-2.5 shrink-0" aria-hidden="true" />
            {copy.updatedBadge}
          </span>
        ) : hasActual && day.actualEvent ? (
          <span className={styles.animStatePill} data-variant="actual">
            {day.actualEvent.badge}
          </span>
        ) : isProtected && day.protectedBadge ? (
          <span className={styles.animStatePill} data-variant="protected">
            <ShieldCheck className="size-2.5 shrink-0" aria-hidden="true" />
            {day.protectedBadge}
          </span>
        ) : null}
      </div>

      {isEmpty ? (
        <div className={styles.animRestSlot}>
          <RestIcon className="size-3.5 opacity-55" />
          <span>{copy.restLabel}</span>
        </div>
      ) : (
        <div className={styles.animTileContent}>
          <div className={styles.animTileText}>
            {isDraftPhase && day.proposed && day.planned ? (
              <>
                <p className={styles.animOldTitle}>
                  <s>{day.planned.title}</s>
                </p>
                <p className={styles.animNewTitle}>
                  {day.proposed.isRest ? (
                    <RestIcon className={styles.animRestGlyph} />
                  ) : (
                    <RideIcon className={styles.animRideGlyph} />
                  )}
                  <span>{day.proposed.title}</span>
                </p>
              </>
            ) : isConfirmedPhase && day.proposed ? (
              <>
                <p className={styles.animNewTitle}>
                  {day.proposed.isRest ? (
                    <RestIcon className={styles.animRestGlyph} />
                  ) : (
                    <RideIcon className={styles.animRideGlyph} />
                  )}
                  <span>{day.proposed.title}</span>
                </p>
                {day.proposed.isRest ? null : (
                  <span className={styles.animTagText}>{day.proposed.tag}</span>
                )}
              </>
            ) : hasActual && day.actualEvent ? (
              <>
                <p className={styles.animNewTitle}>
                  <RideIcon className={styles.animRideGlyph} />
                  <span>{day.actualEvent.title}</span>
                </p>
                <span className={styles.animTagText}>
                  {day.actualEvent.detail}
                </span>
              </>
            ) : day.planned ? (
              <>
                <p className={styles.animSessionTitle}>
                  <RideIcon className={styles.animRideGlyph} />
                  <span>{day.planned.title}</span>
                </p>
                <span className={styles.animTagText}>{day.planned.tag}</span>
              </>
            ) : null}
          </div>

          <div className={styles.animTileVisual}>
            {activeBars ? (
              <WorkoutMiniBars
                bars={activeBars.bars}
                tone={activeBars.tone}
                spiked={activeBars.spiked}
              />
            ) : (
              <span className={styles.animNoLoadTag} data-rest-no-bars="true">
                <RestIcon className="size-3.5 shrink-0 opacity-70" />
                <span className={styles.animNoLoadDesktopText}>
                  {copy.noLoadLabel}
                </span>
              </span>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

export function CyclingCoachCalendarAnimation({
  copy,
}: {
  copy: CyclingAnimationCopy;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hasStartedAutoRef = useRef(false);

  // SSR & no-JS render Stage 2 (coach proposal + pending confirmation visible immediately)
  const [scenarioIndex, setScenarioIndex] = useState<0 | 1>(0);
  const [stage, setStage] = useState<number>(2);
  const [isInView, setIsInView] = useState(false);
  const [isDocVisible, setIsDocVisible] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [manualHold, setManualHold] = useState(false);

  const scenario = copy.scenarios[scenarioIndex];
  const visualStage = prefersReducedMotion ? 2 : stage;
  const isPlaying =
    !prefersReducedMotion && !manualHold && isInView && isDocVisible;

  const activeScheduleCaption =
    visualStage >= 4 && scenario.adjustedScheduleCaption
      ? scenario.adjustedScheduleCaption
      : scenario.scheduleCaption;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPrefersReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const syncVis = () =>
      setIsDocVisible(document.visibilityState === "visible");
    syncVis();
    document.addEventListener("visibilitychange", syncVis);
    return () => document.removeEventListener("visibilitychange", syncVis);
  }, []);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsInView(entry.isIntersecting),
      { threshold: 0.2 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Begin smoothly from Stage 0 the first time the animation enters view (normal motion only)
  useEffect(() => {
    if (
      isInView &&
      !prefersReducedMotion &&
      !manualHold &&
      !hasStartedAutoRef.current
    ) {
      hasStartedAutoRef.current = true;
      setStage(0);
    }
  }, [isInView, prefersReducedMotion, manualHold]);

  // Continuous stage progression (pauses automatically when offscreen, backgrounded, reduced motion, or manually inspected)
  useEffect(() => {
    if (!isPlaying) return;
    const duration = STAGE_DURATIONS_MS[stage] ?? 3500;
    const timer = window.setTimeout(() => {
      if (stage >= STAGE_DURATIONS_MS.length - 1) {
        setScenarioIndex((prev) => ((prev + 1) % copy.scenarios.length) as 0 | 1);
        setStage(0);
        return;
      }
      setStage((prev) => prev + 1);
    }, duration);
    return () => window.clearTimeout(timer);
  }, [copy.scenarios.length, isPlaying, stage]);

  const handleSelectScenario = (idx: 0 | 1) => {
    hasStartedAutoRef.current = true;
    setManualHold(false);
    setScenarioIndex(idx);
    setStage(prefersReducedMotion ? 2 : 0);
  };

  const handleSelectStage = (idx: number) => {
    hasStartedAutoRef.current = true;
    setManualHold(true);
    setStage(idx);
  };

  // Interactive demo preview actions: clicking Confirm/Keep responds immediately in demo state
  // without claiming any live calendar write.
  const handleDemoConfirm = () => {
    hasStartedAutoRef.current = true;
    setManualHold(true);
    setStage(4);
  };

  const handleDemoDiscard = () => {
    hasStartedAutoRef.current = true;
    setManualHold(true);
    setStage(1);
  };

  return (
    <div
      ref={rootRef}
      className={styles.animWorkbench}
      data-cycling-coach-animation="true"
      data-scenario-id={scenario.id}
      data-anim-stage={visualStage}
      data-anim-playing={isPlaying ? "true" : "false"}
    >
      {/* Clean scenario selector — zero pause/replay chrome */}
      <div className={styles.animHeaderBar}>
        <div
          role="tablist"
          aria-label={copy.demoBadge}
          className={styles.animScenarioTabs}
        >
          {copy.scenarios.map((item, idx) => {
            const selected = idx === scenarioIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-selected={selected ? "true" : undefined}
                data-anim-scenario-btn={item.id}
                className={styles.animScenarioTab}
                onClick={() => handleSelectScenario(idx as 0 | 1)}
              >
                {item.tabLabelShort ? (
                  <>
                    <span className={styles.animTabLabelFull}>
                      {item.tabLabel}
                    </span>
                    <span className={styles.animTabLabelShort}>
                      {item.tabLabelShort}
                    </span>
                  </>
                ) : (
                  item.tabLabel
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5-step interactive progress rail */}
      <div className={styles.animStageWrap}>
        <div
          className={styles.animStageRail}
          role="group"
          aria-label={copy.demoBadge}
        >
          {copy.stageLabels.map((label, idx) => {
            const isCurrent = visualStage === idx;
            const isPassed = visualStage > idx;
            return (
              <button
                key={label}
                type="button"
                className={styles.animStageStep}
                aria-label={label}
                aria-current={isCurrent ? "step" : undefined}
                data-current={isCurrent ? "true" : undefined}
                data-passed={isPassed ? "true" : undefined}
                data-anim-stage-btn={idx}
                onClick={() => handleSelectStage(idx)}
              >
                <span className={styles.animStageTrack} aria-hidden="true">
                  <span className={styles.animStageFill} />
                </span>
                <span className={styles.animStageLabel}>{label}</span>
              </button>
            );
          })}
        </div>
        <div className={styles.animMobileStepBar} aria-hidden="true">
          <span className={styles.animMobileStepLabel} data-mobile-step-label="true">
            {copy.stageLabels[visualStage]}
          </span>
          <span className={styles.animMobileStepCount}>
            {visualStage + 1} / {copy.stageLabels.length}
          </span>
        </div>
      </div>

      {/* Stable main stage: Calendar (7-col desktop / 3 compact rows mobile) + Single-Sentence Coach & Confirm Bar */}
      <div className={styles.animStageBody}>
        <div className={styles.animCalendarPane} data-anim-calendar="true">
          <div className={styles.animCalendarHeader}>
            <div className={styles.animGoalPills}>
              <span className={styles.animGoalTag}>
                <PlanIcon className="size-3.5 shrink-0" />
                <span>{scenario.goalPill}</span>
              </span>
              <span className={styles.animAvailTag}>
                {scenario.availabilityPill}
              </span>
            </div>
            <span className={styles.animCalCaption} data-schedule-caption="true">
              {activeScheduleCaption}
            </span>
          </div>

          <div
            className={styles.animCalendarGrid}
            data-stage={visualStage}
          >
            {scenario.days.map((day, idx) => (
              <DayTile
                key={`${scenario.id}-${day.id}`}
                day={day}
                stage={visualStage}
                copy={copy}
                staggerIndex={idx}
              />
            ))}
          </div>
        </div>

        {/* Single-sentence Coach Reason + Responsive Demo Confirm Bar */}
        <div
          className={styles.animCoachPane}
          data-anim-coach="true"
          data-stage={visualStage}
          aria-live="polite"
        >
          <div className={styles.animCoachRow}>
            <span className={styles.animCoachAvatar}>
              <CoachIcon className="size-4" />
            </span>
            <div className={styles.animCoachTextWrap}>
              <div className={styles.animCoachTitleLine}>
                <span className={styles.animCoachName}>{copy.coachName}</span>
                <span className={styles.animDemoTag}>{copy.demoPreviewTag}</span>
              </div>
              <p className={styles.animCoachMessage} data-coach-message="true">
                {scenario.stageMessage[visualStage]}
              </p>
            </div>
          </div>

          <div
            className={styles.animConfirmBar}
            data-anim-confirm-bar="true"
            data-confirm-state={
              visualStage >= 4
                ? "confirmed"
                : visualStage === 3
                  ? "clicking"
                  : visualStage === 2
                    ? "pending"
                    : "idle"
            }
          >
            <div className={styles.animConfirmMeta}>
              {visualStage >= 4 ? (
                <span className={styles.animConfirmedText}>
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{scenario.confirmedToast}</span>
                </span>
              ) : visualStage >= 2 ? (
                <span className={styles.animPendingText}>
                  {scenario.pendingCountLabel}
                </span>
              ) : (
                <span className={styles.animWaitingText}>
                  {copy.waitingLabel}
                </span>
              )}
            </div>

            <div className={styles.animConfirmActions}>
              {visualStage >= 4 ? (
                <span className={styles.animConfirmedChip}>
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.confirmedLabel}</span>
                </span>
              ) : visualStage >= 2 ? (
                <>
                  <button
                    type="button"
                    className={styles.animDiscardBtn}
                    data-demo-discard-btn="true"
                    onClick={handleDemoDiscard}
                  >
                    {copy.discardLabel}
                  </button>
                  <button
                    type="button"
                    className={styles.animConfirmBtn}
                    data-demo-confirm-btn="true"
                    data-pressing={visualStage === 3 ? "true" : undefined}
                    onClick={handleDemoConfirm}
                  >
                    <Check className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{copy.confirmLabel}</span>
                  </button>
                </>
              ) : (
                <span className={styles.animIdlePill}>
                  {scenario.goalPill}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Accessible static summary for screen readers & no-JS */}
      <p className="sr-only">
        {scenario.goalPill}. {scenario.availabilityPill}.{" "}
        {scenario.stageMessage[2]}
      </p>
    </div>
  );
}
