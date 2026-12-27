"use client";

import { useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { TrackedLink } from "@/components/TrackedLink";
import type { EndurancePlanHubSlug } from "@/lib/endurance-plan-hubs";
import type { SportAdaptiveDemoCopy } from "./adaptive-plan-demo";
import styles from "./endurance-plan-hub.module.css";

export function EnduranceAdaptivePlanDemo({
  slug,
  lang,
  demo,
  appCreateHref,
  viewPhasesLabel,
}: {
  slug: EndurancePlanHubSlug;
  lang: string;
  demo: SportAdaptiveDemoCopy;
  appCreateHref: string;
  viewPhasesLabel: string;
}) {
  const [profileIndex, setProfileIndex] = useState<0 | 1>(0);
  // Show the real-life coach adaptation immediately on arrival so visitors see
  // how the coach reacts, while keeping 1-tap toggle back to the original plan.
  const [changeActive, setChangeActive] = useState(true);

  const profile = demo.profiles[profileIndex];
  const isModified = profileIndex !== 0 || !changeActive;

  const resetDemo = () => {
    setProfileIndex(0);
    setChangeActive(true);
  };

  return (
    <div
      className={styles.demoWorkbench}
      data-adaptive-plan-demo={slug}
      data-profile-id={profile.id}
      data-change-active={changeActive ? "true" : "false"}
    >
      {/* Compact top line: fixed shared goal + honest sample label + reset */}
      <div className={styles.demoTopBar}>
        <div className={styles.demoGoalGroup}>
          <p className={styles.demoSharedGoal}>
            <span aria-hidden="true" className={styles.eyebrowDot} />
            <span>{demo.sharedGoal}</span>
          </p>
          <span className={styles.demoDisclaimer}>{demo.demoDisclaimer}</span>
        </div>

        <button
          type="button"
          className={styles.demoResetBtn}
          disabled={!isModified}
          onClick={resetDemo}
        >
          <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{demo.resetLabel}</span>
        </button>
      </div>

      {/* Compact single-layer segmented controls */}
      <div className={styles.demoControls}>
        <div
          role="group"
          aria-label={demo.profileGroupLabel}
          className={styles.demoSegmentBar}
        >
          {demo.profiles.map((item, idx) => {
            const selected = idx === profileIndex;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                data-selected={selected ? "true" : undefined}
                data-demo-profile-btn={item.id}
                className={styles.demoSegmentBtn}
                onClick={() => setProfileIndex(idx as 0 | 1)}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={demo.scenarioGroupLabel}
          className={styles.demoScenarioBar}
        >
          <button
            type="button"
            aria-pressed={!changeActive}
            data-selected={!changeActive ? "true" : undefined}
            data-demo-mode-btn="baseline"
            className={styles.demoScenarioBtn}
            onClick={() => setChangeActive(false)}
          >
            {demo.baselineToggle}
          </button>
          <button
            type="button"
            aria-pressed={changeActive}
            data-selected={changeActive ? "true" : undefined}
            data-demo-mode-btn="changed"
            className={styles.demoScenarioBtn}
            onClick={() => setChangeActive(true)}
          >
            {demo.changeToggle}
          </button>
        </div>
      </div>

      {/* Immediately visible coach change summary right under the controls */}
      <div
        className={styles.demoSummaryBand}
        data-demo-summary="true"
        data-active={changeActive ? "true" : "false"}
        aria-live="polite"
      >
        {changeActive ? (
          <>
            <div className={styles.demoSummaryMeta}>
              <span className={styles.demoSignalPill}>
                {profile.triggerSignal}
              </span>
              <span className={styles.demoPendingBadge}>
                {demo.pendingBadge}
              </span>
            </div>
            <p className={styles.demoChangeHeadline}>{profile.changeHeadline}</p>
            <p className={styles.demoCoachReason}>{profile.coachReason}</p>
          </>
        ) : (
          <>
            <div className={styles.demoSummaryMeta}>
              <span className={styles.demoScopePill}>{demo.baselineToggle}</span>
              <span className={styles.demoScopeMeta}>{profile.scheduleScope}</span>
            </div>
            <p className={styles.demoCoachReason}>{profile.baselineSummary}</p>
          </>
        )}
      </div>

      {/* Flat client-style schedule strip with exact session scope label */}
      <div className={styles.demoScheduleSection} data-demo-schedule="true">
        <div className={styles.demoScheduleHead}>
          <span className={styles.demoScheduleScope}>
            {profile.scheduleScope}
          </span>
        </div>

        <div
          className={styles.demoCalendarStrip}
          data-day-count={profile.days.length}
        >
          {profile.days.map((session) => {
            const isChanged = changeActive && Boolean(session.changed);
            const activeDiscipline = isChanged
              ? session.changed!.toDiscipline
              : session.discipline;
            const activeDisciplineLabel = isChanged
              ? session.changed!.toDisciplineLabel
              : session.disciplineLabel;

            return (
              <article
                key={`${profile.id}-${session.id}`}
                className={styles.demoDayItem}
                data-changed={isChanged ? "true" : undefined}
              >
                <div className={styles.demoDayHeader}>
                  <span className={styles.demoDayLabel}>{session.day}</span>
                  <span
                    className={styles.demoDisciplinePill}
                    data-discipline={activeDiscipline}
                  >
                    <span
                      aria-hidden="true"
                      className={styles.demoDisciplineDot}
                    />
                    {activeDisciplineLabel}
                  </span>
                </div>

                {isChanged && session.changed ? (
                  <div className={styles.demoDiffBody}>
                    <p className={styles.demoBeforeLine}>
                      <span className="sr-only">{demo.beforeLabel}: </span>
                      <s>{session.title}</s>
                    </p>
                    <p className={styles.demoAfterLine}>
                      <span className="sr-only">{demo.afterLabel}: </span>
                      {session.changed.toTitle}
                    </p>
                    <p className={styles.demoRoleText}>{session.changed.toRole}</p>
                  </div>
                ) : (
                  <div className={styles.demoSessionBody}>
                    <p className={styles.demoSessionTitle}>{session.title}</p>
                    <p className={styles.demoRoleText}>
                      {changeActive && session.roleWhenChanged
                        ? session.roleWhenChanged
                        : session.role}
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>

      {/* Footer confirmation boundary + real plan CTA + reachable phase reference */}
      <div className={styles.demoFooterBar}>
        <p className={styles.demoConfirmNote}>{demo.confirmNote}</p>

        <div className={styles.demoFooterActions}>
          <TrackedLink
            href={appCreateHref}
            eventName="plan_personalize_click"
            eventProperties={{
              slug,
              source_page: slug,
              placement: "adaptive_demo_cta",
              locale: lang,
            }}
            className={styles.primaryButton}
          >
            <span>{demo.ctaLabel}</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </TrackedLink>
          <TrackedLink
            href="#phases"
            eventName="plan_framework_start_click"
            eventProperties={{
              slug,
              source_page: slug,
              placement: "demo_phases_link",
              locale: lang,
            }}
            className={styles.demoPhasesLink}
          >
            {viewPhasesLabel}
          </TrackedLink>
        </div>
      </div>
    </div>
  );
}
