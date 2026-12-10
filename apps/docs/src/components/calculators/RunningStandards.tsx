"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { trackMarketingEvent } from "@/lib/analytics";
import {
  RUNNING_STANDARDS_MAX_AGE,
  RUNNING_STANDARDS_MIN_AGE,
  RUNNING_STANDARDS_TIERS,
  buildStandardsTableRows,
  evaluateRunningStandard,
  formatDurationClock,
  getDistanceConfig,
  isTimeInRange,
  nearestTableAge,
  parseTimeToSeconds,
  runningStandardsToolId,
  type RiegelTargetKey,
  type RunningStandardsDistanceId,
  type RunningStandardsGender,
  type RunningStandardsTier,
} from "@/lib/running-standards";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./RunningStandards.module.css";

function parseAgeInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const age = Number(trimmed);
  if (
    !Number.isInteger(age) ||
    age < RUNNING_STANDARDS_MIN_AGE ||
    age > RUNNING_STANDARDS_MAX_AGE
  ) {
    return null;
  }
  return age;
}

function riegelLabelKey(
  key: RiegelTargetKey,
): "race5k" | "race10k" | "raceHalf" | "raceMarathon" {
  if (key === "5k") return "race5k";
  if (key === "10k") return "race10k";
  if (key === "half") return "raceHalf";
  return "raceMarathon";
}

export function RunningStandards({
  distanceId,
  betweenCalculatorAndTables,
}: {
  distanceId: RunningStandardsDistanceId;
  betweenCalculatorAndTables?: ReactNode;
}) {
  const tCommon = useTranslations("runningStandards.common");
  const tDistance = useTranslations(`runningStandards.distances.${distanceId}`);
  const config = getDistanceConfig(distanceId);
  const toolId = runningStandardsToolId(distanceId);
  const idPrefix = useId();

  const [gender, setGender] = useState<RunningStandardsGender>(
    config.defaultInput.gender,
  );
  const [ageText, setAgeText] = useState(String(config.defaultInput.age));
  const [timeText, setTimeText] = useState(config.defaultInput.timeText);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const committed = useCommittedFields();
  const started = useRef(false);

  const parsedAge = parseAgeInput(ageText);
  const parsedTime = parseTimeToSeconds(timeText);
  const validTime =
    parsedTime != null && isTimeInRange(distanceId, parsedTime)
      ? parsedTime
      : null;

  const ageInvalid = parsedAge == null;
  const timeInvalid = validTime == null;

  const showAgeError = ageInvalid && committed.isCommitted("age", ageText);
  const showTimeError = timeInvalid && committed.isCommitted("time", timeText);

  const evaluation = useMemo(() => {
    if (parsedAge == null || validTime == null) return null;
    return evaluateRunningStandard({
      distanceId,
      gender,
      age: parsedAge,
      timeSeconds: validTime,
    });
  }, [distanceId, gender, parsedAge, validTime]);

  const highlightedAge = nearestTableAge(
    parsedAge ?? config.defaultInput.age,
    distanceId,
  );
  const maleRows = useMemo(
    () => buildStandardsTableRows(distanceId, "male"),
    [distanceId],
  );
  const femaleRows = useMemo(
    () => buildStandardsTableRows(distanceId, "female"),
    [distanceId],
  );

  const ageInputId = `${idPrefix}-age`;
  const ageHintId = `${idPrefix}-age-hint`;
  const ageErrorId = `${idPrefix}-age-error`;
  const timeInputId = `${idPrefix}-time`;
  const timeHintId = `${idPrefix}-time-hint`;
  const timeErrorId = `${idPrefix}-time-error`;
  const maleCaptionId = `${idPrefix}-male-caption`;
  const femaleCaptionId = `${idPrefix}-female-caption`;

  const tierLabels: Record<RunningStandardsTier, string> = {
    beginner: tCommon("tiers.beginner"),
    novice: tCommon("tiers.novice"),
    intermediate: tCommon("tiers.intermediate"),
    advanced: tCommon("tiers.advanced"),
    elite: tCommon("tiers.elite"),
  };

  const tableLabelVars = {
    "--label-1": JSON.stringify(tierLabels.beginner),
    "--label-2": JSON.stringify(tierLabels.novice),
    "--label-3": JSON.stringify(tierLabels.intermediate),
    "--label-4": JSON.stringify(tierLabels.advanced),
    "--label-5": JSON.stringify(tierLabels.elite),
  } as CSSProperties;

  const ageErrorText = tCommon("ageError", {
    min: RUNNING_STANDARDS_MIN_AGE,
    max: RUNNING_STANDARDS_MAX_AGE,
  });
  const timeErrorText = tDistance("calculator.timeError", {
    min: formatDurationClock(config.minTimeSeconds),
    max: formatDurationClock(config.maxTimeSeconds),
  });

  function markStarted(control: string) {
    if (started.current) return;
    started.current = true;
    trackMarketingEvent("tool_started", {
      tool_id: toolId,
      distance: distanceId,
      control,
    });
  }

  function handleAgeChange(value: string) {
    setAgeText(value);
    markStarted("age");
    if (parseAgeInput(value) != null) {
      setLiveAnnouncement("");
    }
  }

  function handleAgeBlur() {
    committed.commit("age", ageText);
    if (parseAgeInput(ageText) == null) {
      setLiveAnnouncement(`${tCommon("ageLabel")}: ${ageErrorText}`);
    } else {
      setLiveAnnouncement("");
    }
  }

  function handleTimeChange(value: string) {
    setTimeText(value);
    markStarted("time");
    const nextSec = parseTimeToSeconds(value);
    if (nextSec != null && isTimeInRange(distanceId, nextSec)) {
      setLiveAnnouncement("");
    }
  }

  function handleTimeBlur() {
    committed.commit("time", timeText);
    const nextSec = parseTimeToSeconds(timeText);
    if (nextSec == null || !isTimeInRange(distanceId, nextSec)) {
      setLiveAnnouncement(`${tDistance("calculator.timeLabel")}: ${timeErrorText}`);
    } else {
      setLiveAnnouncement("");
    }
  }

  const genderLabel =
    gender === "male" ? tCommon("genderMale") : tCommon("genderFemale");
  const highlightedAgeLabel =
    highlightedAge === 70
      ? tCommon("tableAgePlus", { age: 70 })
      : String(highlightedAge);

  return (
    <div className={styles.stack}>
      <section id="calculator" className={styles.calculator}>
        <div className={styles.calculatorHeader}>
          <h2>{tDistance("calculator.heading")}</h2>
          <p>{tCommon("calculatorLead")}</p>
        </div>

        <div className={styles.visuallyHidden} aria-live="polite" role="status">
          {liveAnnouncement}
        </div>

        <FieldGroup className={styles.inputGrid}>
          <Field>
            <FieldLabel>{tCommon("genderLabel")}</FieldLabel>
            <ToolChoiceGroup
              value={gender}
              onValueChange={(next) => {
                setGender(next);
                markStarted("gender");
              }}
              label={tCommon("genderLabel")}
              fullWidth
              options={[
                { value: "male", label: tCommon("genderMale") },
                { value: "female", label: tCommon("genderFemale") },
              ]}
            />
          </Field>

          <Field data-invalid={showAgeError || undefined}>
            <FieldLabel htmlFor={ageInputId}>{tCommon("ageLabel")}</FieldLabel>
            <FieldDescription id={ageHintId}>
              {tCommon("ageHint", {
                min: RUNNING_STANDARDS_MIN_AGE,
                max: RUNNING_STANDARDS_MAX_AGE,
              })}
            </FieldDescription>
            <div className={styles.ageControlStack}>
              <Input
                id={ageInputId}
                name="running-standards-age"
                type="number"
                inputMode="numeric"
                min={RUNNING_STANDARDS_MIN_AGE}
                max={RUNNING_STANDARDS_MAX_AGE}
                step={1}
                value={ageText}
                aria-invalid={showAgeError ? "true" : "false"}
                aria-describedby={
                  showAgeError ? `${ageHintId} ${ageErrorId}` : ageHintId
                }
                onChange={(event) => handleAgeChange(event.target.value)}
                onBlur={handleAgeBlur}
              />
              <input
                type="range"
                min={RUNNING_STANDARDS_MIN_AGE}
                max={RUNNING_STANDARDS_MAX_AGE}
                step={1}
                value={parsedAge ?? config.defaultInput.age}
                aria-label={tCommon("ageSliderAria", {
                  min: RUNNING_STANDARDS_MIN_AGE,
                  max: RUNNING_STANDARDS_MAX_AGE,
                })}
                className={styles.rangeSlider}
                onChange={(event) => handleAgeChange(event.target.value)}
              />
            </div>
            {showAgeError ? (
              <p id={ageErrorId} className={styles.fieldError}>
                <span className={styles.errorPrefix}>
                  {tCommon("errorPrefix")}:{" "}
                </span>
                {ageErrorText}
              </p>
            ) : null}
          </Field>

          <Field data-invalid={showTimeError || undefined}>
            <FieldLabel htmlFor={timeInputId}>
              {tDistance("calculator.timeLabel")}
            </FieldLabel>
            <FieldDescription id={timeHintId}>
              {tDistance("calculator.timeHint")}
            </FieldDescription>
            <Input
              id={timeInputId}
              name="running-standards-time"
              type="text"
              inputMode="text"
              value={timeText}
              aria-invalid={showTimeError ? "true" : "false"}
              aria-describedby={
                showTimeError ? `${timeHintId} ${timeErrorId}` : timeHintId
              }
              onChange={(event) => handleTimeChange(event.target.value)}
              onBlur={handleTimeBlur}
              autoComplete="off"
              spellCheck={false}
              maxLength={10}
            />
            {showTimeError ? (
              <p id={timeErrorId} className={styles.fieldError}>
                <span className={styles.errorPrefix}>
                  {tCommon("errorPrefix")}:{" "}
                </span>
                {timeErrorText}
              </p>
            ) : null}
          </Field>
        </FieldGroup>

        <div id="result" className={styles.resultPanel}>
          {evaluation ? (
            <>
              <div className={styles.resultTop}>
                <div>
                  <p className={styles.resultEyebrow}>
                    {tCommon("resultTitle")}
                  </p>
                  <p className={styles.tierHeadline} data-testid="tier-summary">
                    {evaluation.nextTier
                      ? tCommon("tierProgression", {
                          current: tCommon(`tiers.${evaluation.tier}`),
                          next: tCommon(`tiers.${evaluation.nextTier}`),
                        })
                      : tCommon(`tiers.${evaluation.tier}`)}
                  </p>
                  <p className={styles.nextTierNote} data-testid="next-tier-gap">
                    {evaluation.nextTier &&
                    evaluation.secondsToNextTier != null &&
                    evaluation.nextTierTargetSeconds != null
                      ? `${tCommon("nextTierGap", {
                          gap: formatDurationClock(evaluation.secondsToNextTier),
                          next: tCommon(`tiers.${evaluation.nextTier}`),
                          target: formatDurationClock(
                            evaluation.nextTierTargetSeconds,
                          ),
                        })}${
                          evaluation.nextTierPaceSecPerKm != null &&
                          evaluation.nextTierPaceSecPerMile != null
                            ? tCommon("nextTierPaceNote", {
                                paceKm: formatDurationClock(
                                  evaluation.nextTierPaceSecPerKm,
                                ),
                                paceMi: formatDurationClock(
                                  evaluation.nextTierPaceSecPerMile,
                                ),
                              })
                            : ""
                        }`
                      : tCommon("eliteStatus", {
                          target: formatDurationClock(
                            evaluation.benchmarks.elite,
                          ),
                        })}
                  </p>
                </div>
              </div>

              <div className={styles.metricsRow}>
                <div className={styles.metricBox}>
                  <span className={styles.metricLabel}>
                    {tCommon("paceLabel")}
                  </span>
                  <span
                    className={styles.metricValue}
                    data-testid="average-pace"
                  >
                    {config.defaultPaceUnit === "km"
                      ? tCommon("pacePerKm", {
                          pace: formatDurationClock(evaluation.paceSecPerKm),
                        })
                      : tCommon("pacePerMi", {
                          pace: formatDurationClock(evaluation.paceSecPerMile),
                        })}
                  </span>
                  <span
                    className={styles.metricMeta}
                    data-testid="average-pace-secondary"
                  >
                    {config.defaultPaceUnit === "km"
                      ? tCommon("pacePerMi", {
                          pace: formatDurationClock(evaluation.paceSecPerMile),
                        })
                      : tCommon("pacePerKm", {
                          pace: formatDurationClock(evaluation.paceSecPerKm),
                        })}
                  </span>
                </div>

                <div className={styles.metricBox}>
                  <span className={styles.metricLabel}>
                    {tCommon("ageGradedLabel")}
                  </span>
                  <span
                    className={styles.metricValue}
                    data-testid="age-graded-score"
                  >
                    {evaluation.ageGradedPercent.toFixed(1)}%
                  </span>
                  <span className={styles.metricMeta}>
                    {tCommon("ageGradedMeta", {
                      factor: evaluation.ageFactor.toFixed(2),
                    })}
                  </span>
                </div>

                <div className={styles.metricBox}>
                  <span className={styles.metricLabel}>
                    {tCommon("percentileLabel")}
                  </span>
                  <span
                    className={styles.metricValue}
                    data-testid="peer-percentile"
                  >
                    {tCommon("percentileValue", {
                      percentile: evaluation.percentile,
                    })}
                  </span>
                  <span className={styles.metricMeta}>
                    {tCommon("percentileMeta", {
                      topPercent: evaluation.topPercent,
                      gender: genderLabel.toLowerCase(),
                      age: evaluation.age,
                    })}
                  </span>
                </div>

                <div className={styles.metricBox}>
                  <span className={styles.metricLabel}>
                    {tCommon("vdotLabel")}
                  </span>
                  <span className={styles.metricValue} data-testid="vdot-score">
                    {evaluation.vdot != null
                      ? evaluation.vdot.toFixed(1)
                      : tCommon("vdotUnavailable")}
                  </span>
                  <span className={styles.metricMeta}>
                    {tCommon("vdotMeta")}
                  </span>
                </div>
              </div>

              <div className={styles.predictionsBlock}>
                <p className={styles.predictionsHeading}>
                  {tCommon("predictionsHeading")}
                </p>
                <dl
                  className={styles.predictionsStrip}
                  data-testid="riegel-predictions"
                >
                  {evaluation.riegelPredictions.map((row) => (
                    <div key={row.key} className={styles.predictionCell}>
                      <dt>{tCommon(riegelLabelKey(row.key))}</dt>
                      <dd>{formatDurationClock(row.timeSeconds)}</dd>
                    </div>
                  ))}
                </dl>
                <p className={styles.predictionsNote}>
                  {tCommon("predictionsNote")}
                </p>
              </div>

              <div className={styles.ctaRow}>
                <TrackedLink
                  href={evaluation.vdotHref}
                  className={buttonVariants({ size: "default" })}
                  data-slot="button"
                  data-testid="cta-vdot"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: toolId,
                    href: evaluation.vdotHref,
                    location: "running_standards_result",
                    label: tCommon("ctaVdot"),
                  }}
                >
                  {tCommon("ctaVdot")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </TrackedLink>
                <TrackedLink
                  href={evaluation.racePredictorHref}
                  className={buttonVariants({ variant: "outline", size: "default" })}
                  data-slot="button"
                  data-testid="cta-predictor"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: toolId,
                    href: evaluation.racePredictorHref,
                    location: "running_standards_result",
                    label: tCommon("ctaPredictor"),
                  }}
                >
                  {tCommon("ctaPredictor")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </TrackedLink>
                {evaluation.paceChartHref ? (
                  <TrackedLink
                    href={evaluation.paceChartHref}
                    className={buttonVariants({
                      variant: "outline",
                      size: "default",
                    })}
                    data-slot="button"
                    data-testid="cta-pace-chart"
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: toolId,
                      href: evaluation.paceChartHref,
                      location: "running_standards_result",
                      label: tDistance("calculator.ctaPaceChart"),
                    }}
                  >
                    {tDistance("calculator.ctaPaceChart")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </TrackedLink>
                ) : null}
                {evaluation.trainingPlanHref ? (
                  <TrackedLink
                    href={evaluation.trainingPlanHref}
                    className={buttonVariants({
                      variant: "outline",
                      size: "default",
                    })}
                    data-slot="button"
                    data-testid="cta-training-plan"
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: toolId,
                      href: evaluation.trainingPlanHref,
                      location: "running_standards_result",
                      label: tDistance("calculator.ctaTrainingPlan"),
                    }}
                  >
                    {tDistance("calculator.ctaTrainingPlan")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </TrackedLink>
                ) : null}
              </div>
            </>
          ) : (
            <p className={styles.invalidPrompt}>{tCommon("invalidPrompt")}</p>
          )}
        </div>
      </section>

      {betweenCalculatorAndTables}

      <section id="standards-tables" className={styles.section}>
        <h2 className={styles.sectionTitle}>
          {tDistance("standardsSection.h2")}
        </h2>
        <p className={styles.sectionIntro}>
          {tDistance("standardsSection.intro")}
        </p>
        <p className={styles.highlightBanner}>
          {tCommon("highlightedNote", {
            ageLabel: highlightedAgeLabel,
            gender: genderLabel,
          })}
        </p>

        <div className={styles.tablesStack}>
          {(
            [
              {
                key: "male" as const,
                heading: tDistance("standardsSection.maleHeading"),
                caption: tDistance("standardsSection.maleCaption"),
                captionId: maleCaptionId,
                rows: maleRows,
              },
              {
                key: "female" as const,
                heading: tDistance("standardsSection.femaleHeading"),
                caption: tDistance("standardsSection.femaleCaption"),
                captionId: femaleCaptionId,
                rows: femaleRows,
              },
            ] as const
          ).map((table) => (
            <div key={table.key} className={styles.tableBlock}>
              <h3 className={styles.subHeading}>{table.heading}</h3>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={table.captionId}
                className={styles.tableWrapper}
              >
                <table
                  className={styles.standardsTable}
                  style={tableLabelVars}
                  data-gender-table={table.key}
                >
                  <caption id={table.captionId}>{table.caption}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{tCommon("tableAgeHeader")}</th>
                      {RUNNING_STANDARDS_TIERS.map((tier) => (
                        <th key={tier} scope="col">
                          {tierLabels[tier]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row) => {
                      const isActive =
                        gender === table.key && row.age === highlightedAge;
                      const ageLabel = row.isPlusBracket
                        ? tCommon("tableAgePlus", { age: row.age })
                        : String(row.age);
                      return (
                        <tr
                          key={`${table.key}-${row.age}`}
                          data-age-row={row.age}
                          data-active-age={isActive ? "true" : undefined}
                        >
                          <th scope="row">
                            <span className={styles.ageCellContent}>
                              <span>{ageLabel}</span>
                              {isActive ? (
                                <span className={styles.selectedRowBadge}>
                                  {tCommon("selectedRowBadge")}
                                </span>
                              ) : null}
                            </span>
                          </th>
                          {RUNNING_STANDARDS_TIERS.map((tier) => (
                            <td key={tier}>
                              {formatDurationClock(row.benchmarks[tier])}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>

        <p className={styles.footnote}>
          {tDistance("standardsSection.tableFootnote")}
        </p>

        <figure className={styles.chartFigure}>
          <h3 className={styles.subHeading}>
            {tDistance("standardsSection.chartHeading")}
          </h3>
          <Image
            src={config.chartImagePath}
            alt={tDistance("standardsSection.chartAlt")}
            width={1200}
            height={900}
            sizes="(max-width: 768px) 100vw, 1100px"
            className={styles.chartImage}
          />
          <div className={styles.chartFooter}>
            <figcaption className={styles.chartCaption}>
              {tDistance("standardsSection.chartCaption")}
            </figcaption>
            <a
              href={config.chartImagePath}
              download
              className={buttonVariants({ variant: "outline", size: "sm" })}
              data-slot="button"
            >
              {tDistance("standardsSection.chartDownload")}
            </a>
          </div>
        </figure>
      </section>
    </div>
  );
}
