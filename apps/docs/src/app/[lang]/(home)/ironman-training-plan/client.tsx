"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { trackMarketingEvent } from "@/lib/analytics";
import { useCommittedFields } from "@/lib/use-committed-fields";
import {
  DEFAULT_REFERENCE_DATE_ISO,
  IRONMAN_TIER_IDS,
  MAX_RACE_DATE_ISO,
  buildIronmanSchedule,
  createDefaultIronmanPlanState,
  formatCompactUtcDateRange,
  formatPhaseHoursRange,
  formatPhaseTssRange,
  formatShortUtcDate,
  isIronmanTierId,
  parseIronmanPlanQuery,
  serializeIronmanPlanQuery,
  validateRaceDate,
  type IronmanPlanQueryState,
  type IronmanTierId,
} from "@/lib/ironman-plan";
import styles from "./ironman-training-plan.module.css";

const TOOL_ID = "ironman_training_plan_scheduler";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: TOOL_ID,
    lang: "en",
    ...properties,
  });
}

export function PrintIronmanRoadmap() {
  const t = useTranslations("ironmanTrainingPlan.client");
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        track("tool_exported", { output_format: "print" });
        window.print();
      }}
    >
      {t("actions.printPdf")}
    </Button>
  );
}

export function IronmanPlanSchedulerClient() {
  const t = useTranslations("ironmanTrainingPlan.client");
  const [state, setState] = useState<IronmanPlanQueryState>(() =>
    createDefaultIronmanPlanState(),
  );
  const [urlReady, setUrlReady] = useState(false);
  const committed = useCommittedFields();
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveErrorAnnouncement, setLiveErrorAnnouncement] = useState("");
  const started = useRef(false);

  useIsomorphicLayoutEffect(() => {
    const search = window.location.search;
    if (search) {
      setState(parseIronmanPlanQuery(search));
    }
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeIronmanPlanQuery(state);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, urlReady]);

  // Synchronize selected volume tier highlight in SSR Volume Tiers table
  useEffect(() => {
    const tierRows = document.querySelectorAll<HTMLTableRowElement>(
      "[data-ironman-tier-table] tr[data-ironman-tier]",
    );
    tierRows.forEach((row) => {
      const isMatch = row.getAttribute("data-ironman-tier") === state.tier;
      if (isMatch) {
        row.setAttribute("data-highlight", "true");
        row.setAttribute("aria-current", "true");
      } else {
        row.removeAttribute("data-highlight");
        row.removeAttribute("aria-current");
      }
    });
  }, [state.tier]);

  function markStarted(source: string) {
    if (!started.current) {
      started.current = true;
      track("tool_started", { source });
    }
  }

  function updateState(
    patch: Partial<IronmanPlanQueryState>,
    source: string,
  ) {
    setState((prev) => ({ ...prev, ...patch }));
    setLiveErrorAnnouncement("");
    markStarted(source);
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      track("tool_shared", {
        tier: state.tier,
        race_date: state.raceDate,
      });
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  function resetDefaults() {
    setState(createDefaultIronmanPlanState());
    setLiveErrorAnnouncement("");
    setCopiedLink(false);
  }

  const tierOptions: readonly { value: IronmanTierId; label: string }[] =
    IRONMAN_TIER_IDS.map((tierId) => ({
      value: tierId,
      label: t(`tiers.${tierId}.shortLabel`),
    }));

  const dateValidation = useMemo(
    () => validateRaceDate(state.raceDate, DEFAULT_REFERENCE_DATE_ISO),
    [state.raceDate],
  );

  const dateErrorText = !dateValidation.valid
    ? t(`fields.raceDate.errors.${dateValidation.reason}`)
    : null;
  const showDateError =
    dateErrorText != null &&
    committed.isCommitted("raceDate", state.raceDate);

  const schedule = useMemo(
    () =>
      buildIronmanSchedule(
        state.raceDate,
        state.tier,
        DEFAULT_REFERENCE_DATE_ISO,
      ),
    [state.raceDate, state.tier],
  );

  const dateDescribedBy = showDateError
    ? "ironman-race-date-hint ironman-race-date-error"
    : "ironman-race-date-hint";

  const appCreateHref = `https://app.trainingload.ai/en/plans/create?source=ironman-training-plan&sport=triathlon&tier=${encodeURIComponent(state.tier)}&raceDate=${encodeURIComponent(state.raceDate)}`;

  return (
    <section
      id="scheduler"
      className={styles.scheduler}
      aria-labelledby="ironman-scheduler-lead"
    >
      <div className={styles.schedulerTop}>
        <h2 id="ironman-scheduler-lead" className={styles.schedulerLead}>
          {t("lead")}
        </h2>
        <div className={styles.toolbarActions}>
          <Button type="button" variant="outline" size="sm" onClick={copyShareLink}>
            {copiedLink ? t("actions.copied") : t("actions.copyLink")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={resetDefaults}>
            {t("actions.reset")}
          </Button>
        </div>
      </div>

      <FieldGroup className={styles.controlsGrid}>
        <Field>
          <FieldLabel htmlFor="ironman-race-date">
            {t("fields.raceDate.label")}
          </FieldLabel>
          <FieldDescription id="ironman-race-date-hint">
            {t("fields.raceDate.hint")}
          </FieldDescription>
          <Input
            id="ironman-race-date"
            name="raceDate"
            type="date"
            min="2026-12-13"
            max={MAX_RACE_DATE_ISO}
            value={state.raceDate}
            aria-invalid={showDateError ? "true" : "false"}
            aria-describedby={dateDescribedBy}
            onChange={(event) => {
              updateState({ raceDate: event.target.value }, "race_date");
            }}
            onBlur={(event) => {
              const value = event.target.value;
              committed.commit("raceDate", value);
              const check = validateRaceDate(value, DEFAULT_REFERENCE_DATE_ISO);
              if (!check.valid) {
                setLiveErrorAnnouncement(
                  `${t("fields.raceDate.errorPrefix")} ${t(`fields.raceDate.errors.${check.reason}`)}`,
                );
              }
            }}
          />
          {showDateError ? (
            <p id="ironman-race-date-error" className={styles.fieldError}>
              <span className={styles.errorPrefix}>
                {t("fields.raceDate.errorPrefix")}{" "}
              </span>
              {dateErrorText}
            </p>
          ) : null}
        </Field>

        <Field>
          <FieldLabel>{t("fields.tier.label")}</FieldLabel>
          <FieldDescription id="ironman-tier-hint">
            {t("fields.tier.hint")}
          </FieldDescription>
          <ToolChoiceGroup
            value={state.tier}
            onValueChange={(next) => {
              if (isIronmanTierId(next)) {
                updateState({ tier: next }, "volume_tier");
              }
            }}
            label={t("fields.tier.label")}
            options={tierOptions}
            presentation="segmented"
            fullWidth
          />
        </Field>
      </FieldGroup>

      <div
        className={styles.visuallyHidden}
        aria-live="polite"
        aria-atomic="true"
      >
        {liveErrorAnnouncement}
      </div>

      {schedule ? (
        <div
          className={styles.resultPanel}
          data-testid="ironman-schedule-panel"
        >
          <div className={styles.resultHeader}>
            <div className={styles.resultHeadingGroup}>
              <h3 className={styles.resultTitle}>{t("results.heading")}</h3>
              <p className={styles.resultContext}>
                {t("results.context", {
                  tier: t(`tiers.${schedule.tier.id}.label`),
                  weeks: schedule.totalWeeks,
                  raceDate: formatShortUtcDate(schedule.raceDateIso),
                })}
              </p>
            </div>
            <div className={styles.badgeGroup}>
              <span
                className={styles.primaryBadge}
                data-testid="ironman-tier-badge"
              >
                {t(`tiers.${schedule.tier.id}.label`)}
              </span>
              <span
                className={styles.secondaryBadge}
                data-testid="ironman-peak-ctl-badge"
              >
                {t("results.badges.peakCtl", {
                  min: schedule.tier.peakCtlMin,
                  max: schedule.tier.peakCtlMax,
                })}
              </span>
            </div>
          </div>

          <dl className={styles.metricGrid}>
            <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
              <dt>{t("results.metrics.planStart.label")}</dt>
              <dd data-testid="ironman-plan-start-date">
                {formatShortUtcDate(schedule.planStartDateIso)}
              </dd>
              <span className={styles.metricSub}>
                {t("results.metrics.planStart.sub")}
              </span>
            </div>

            <div className={styles.metricCard}>
              <dt>{t("results.metrics.raceDay.label")}</dt>
              <dd data-testid="ironman-race-day-value">
                {formatShortUtcDate(schedule.raceDateIso)}
              </dd>
              <span className={styles.metricSub}>
                {t("results.metrics.raceDay.sub", {
                  days: schedule.daysUntilRace,
                  weeks: schedule.weeksUntilRace,
                })}
              </span>
            </div>

            <div className={styles.metricCard}>
              <dt>{t("results.metrics.weeklyVolume.label")}</dt>
              <dd data-testid="ironman-weekly-hours-value">
                {t("results.metrics.weeklyVolume.value", {
                  min: schedule.tier.weeklyHoursMin,
                  max: schedule.tier.weeklyHoursMax,
                })}
              </dd>
              <span className={styles.metricSub}>
                {t("results.metrics.weeklyVolume.sub", {
                  ctlMin: schedule.tier.peakCtlMin,
                  ctlMax: schedule.tier.peakCtlMax,
                  sessionsMin: schedule.tier.weeklySessionsMin,
                  sessionsMax: schedule.tier.weeklySessionsMax,
                })}
              </span>
            </div>
          </dl>

          {schedule.isCompressed ? (
            <p
              className={styles.compressedNotice}
              data-testid="ironman-compressed-notice"
            >
              {t("results.compressedNotice", {
                weeks: schedule.weeksUntilRace,
              })}
            </p>
          ) : null}

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="ironman-scheduler-lead"
          >
            <table
              className={styles.table}
              data-testid="ironman-live-phases-table"
            >
              <caption className="sr-only">{t("results.tableCaption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("results.columns.phase")}</th>
                  <th scope="col">{t("results.columns.dates")}</th>
                  <th scope="col" className={styles.numCol}>
                    {t("results.columns.hours")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {t("results.columns.tss")}
                  </th>
                  <th scope="col" className={styles.numCol}>
                    {t("results.columns.ctl")}
                  </th>
                  <th scope="col">{t("results.columns.benchmarks")}</th>
                </tr>
              </thead>
              <tbody>
                {schedule.phases.map((phase) => {
                  const ctlOrTsb =
                    phase.ctlMin != null && phase.ctlMax != null
                      ? t("results.ctlValue", {
                          min: phase.ctlMin,
                          max: phase.ctlMax,
                        })
                      : t("results.tsbValue", {
                          min: phase.tsbMin ?? 5,
                          max: phase.tsbMax ?? 15,
                        });
                  return (
                    <tr
                      key={phase.id}
                      data-schedule-phase={phase.id}
                      data-highlight={phase.id === "peak" ? "true" : undefined}
                    >
                      <th scope="row">
                        {t(`results.phaseNames.${phase.id}.name`)}
                        <span className={styles.cellSub}>
                          {t(`results.phaseNames.${phase.id}.weeks`)}
                        </span>
                      </th>
                      <td data-testid={`phase-dates-${phase.id}`}>
                        {formatCompactUtcDateRange(
                          phase.startDateIso,
                          phase.endDateIso,
                        )}
                      </td>
                      <td
                        className={styles.numCol}
                        data-testid={`phase-hours-${phase.id}`}
                      >
                        {t("results.hoursUnit", {
                          range: formatPhaseHoursRange(phase),
                        })}
                      </td>
                      <td
                        className={styles.numCol}
                        data-testid={`phase-tss-${phase.id}`}
                      >
                        {t("results.tssUnit", {
                          range: formatPhaseTssRange(phase),
                        })}
                      </td>
                      <td
                        className={styles.numCol}
                        data-testid={`phase-ctl-${phase.id}`}
                      >
                        {ctlOrTsb}
                      </td>
                      <td className={styles.textCell}>
                        {t(`results.benchmarks.${schedule.tier.id}.${phase.id}`)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={styles.resultCtas}>
            <TrackedLink
              href={appCreateHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
              eventName="plan_personalize_click"
              eventProperties={{
                slug: "ironman-training-plan",
                source_page: "ironman-training-plan",
                placement: "scheduler_primary",
                tier: schedule.tier.id,
              }}
            >
              {t("results.ctas.primary")}
            </TrackedLink>
            <TrackedLink
              href="/features/pmc-fitness-chart"
              className={styles.resultCtaLink}
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: TOOL_ID,
                href: "/features/pmc-fitness-chart",
                location: "ironman_scheduler_cta",
              }}
            >
              {t("results.ctas.pmc")}
            </TrackedLink>
            <TrackedLink
              href="/ftp-calculator"
              className={styles.resultCtaLink}
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: TOOL_ID,
                href: "/ftp-calculator",
                location: "ironman_scheduler_cta",
              }}
            >
              {t("results.ctas.ftp")}
            </TrackedLink>
          </div>
        </div>
      ) : (
        <p className={styles.invalidNotice} data-testid="ironman-invalid-notice">
          {t("results.invalidNotice")}
        </p>
      )}
    </section>
  );
}
