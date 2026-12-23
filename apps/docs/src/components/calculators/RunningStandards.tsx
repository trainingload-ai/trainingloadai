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
import formStyles from "@/components/tool-form-controls.module.css";
import { buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { trackMarketingEvent } from "@/lib/analytics";
import { isLocaleAllowedForPath, withLocalePath } from "@/lib/locale-url";
import {
  RUNNING_STANDARDS_MAX_AGE,
  RUNNING_STANDARDS_MIN_AGE,
  RUNNING_STANDARDS_TIERS,
  buildStandardsTableRows,
  evaluateRunningStandard,
  formatDurationClock,
  getDistanceConfig,
  getTableAgesForDistance,
  isTimeInRange,
  nearestTableAge,
  parseTimeToSeconds,
  runningStandardsToolId,
  type BostonQualifyingEvaluation,
  type RiegelTargetKey,
  type RunningStandardsDistanceId,
  type RunningStandardsGender,
  type RunningStandardsTier,
} from "@/lib/running-standards";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./RunningStandards.module.css";

function parseAgeInput(raw: string, minAge: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const age = Number(trimmed);
  if (
    !Number.isInteger(age) ||
    age < minAge ||
    age > RUNNING_STANDARDS_MAX_AGE
  ) {
    return null;
  }
  return age;
}

function formatBqBracket(
  bq: BostonQualifyingEvaluation,
  plusFormatter: (age: number) => string,
): string {
  return bq.maxAge === null
    ? plusFormatter(bq.minAge)
    : `${bq.minAge}–${bq.maxAge}`;
}

function riegelLabelKey(
  key: RiegelTargetKey,
): "raceMile" | "race5k" | "race10k" | "raceHalf" | "raceMarathon" {
  if (key === "mile") return "raceMile";
  if (key === "5k") return "race5k";
  if (key === "10k") return "race10k";
  if (key === "half") return "raceHalf";
  return "raceMarathon";
}

function localizeHref(lang: string, href: string): string {
  if (lang === "en") return href;
  const queryIndex = href.indexOf("?");
  const pathname = queryIndex >= 0 ? href.slice(0, queryIndex) : href;
  const search = queryIndex >= 0 ? href.slice(queryIndex) : "";
  if (!isLocaleAllowedForPath(lang, pathname)) return href;
  return `${withLocalePath(lang, pathname)}${search}`;
}

export function RunningStandards({
  distanceId,
  lang = "en",
  betweenCalculatorAndTables,
}: {
  distanceId: RunningStandardsDistanceId;
  lang?: string;
  betweenCalculatorAndTables?: ReactNode;
}) {
  const tCommon = useTranslations("runningStandards.common");
  const tDistance = useTranslations(`runningStandards.distances.${distanceId}`);
  const config = getDistanceConfig(distanceId);
  const preferredPaceUnit = lang === "ja" ? "km" : config.defaultPaceUnit;
  const minAge = config.minAge ?? RUNNING_STANDARDS_MIN_AGE;
  const tableAges = getTableAgesForDistance(distanceId);
  const plusBracketAge = tableAges[tableAges.length - 1];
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

  const parsedAge = parseAgeInput(ageText, minAge);
  const parsedTime = parseTimeToSeconds(timeText);
  const validTime =
    parsedTime != null && isTimeInRange(distanceId, parsedTime)
      ? parsedTime
      : null;

  const ageInvalid = parsedAge == null;
  const timeInvalid = validTime == null;

  const showAgeError = ageInvalid && committed.isCommitted("age", ageText);
  const showTimeError = timeInvalid && committed.isCommitted("time", timeText);

  const evaluation =
    parsedAge != null && validTime != null
      ? evaluateRunningStandard({
          distanceId,
          gender,
          age: parsedAge,
          timeSeconds: validTime,
        })
      : null;

  const highlightedAge = config.exactTableAges
    ? evaluation?.highlightedTableAge
    : nearestTableAge(parsedAge ?? config.defaultInput.age, distanceId);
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
    min: minAge,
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
    if (parseAgeInput(value, minAge) != null) {
      setLiveAnnouncement("");
    }
  }

  function handleAgeBlur() {
    committed.commit("age", ageText);
    if (parseAgeInput(ageText, minAge) == null) {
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
  const ageNote = config.exactTableAges
    ? evaluation &&
      tDistance("standardsSection.exactAgeNote", {
        gender: genderLabel,
        age: evaluation.age,
        time: formatDurationClock(evaluation.benchmarks.intermediate),
      })
    : tCommon("highlightedNote", {
        ageLabel:
          highlightedAge === plusBracketAge
            ? tCommon("tableAgePlus", { age: plusBracketAge })
            : String(highlightedAge),
        gender: genderLabel,
      });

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

        <FieldGroup className={`${styles.inputGrid} ${formStyles.fields}`}>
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
                min: minAge,
                max: RUNNING_STANDARDS_MAX_AGE,
              })}
            </FieldDescription>
            <div className={styles.ageControlStack}>
              <Input
                id={ageInputId}
                name="running-standards-age"
                type="number"
                inputMode="numeric"
                min={minAge}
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
                min={minAge}
                max={RUNNING_STANDARDS_MAX_AGE}
                step={1}
                value={parsedAge ?? config.defaultInput.age}
                aria-label={tCommon("ageSliderAria", {
                  min: minAge,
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
                    {preferredPaceUnit === "km"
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
                    {preferredPaceUnit === "km"
                      ? tCommon("pacePerMi", {
                          pace: formatDurationClock(evaluation.paceSecPerMile),
                        })
                      : tCommon("pacePerKm", {
                          pace: formatDurationClock(evaluation.paceSecPerKm),
                        })}
                  </span>
                  {config.showTrackLapSplit ? (
                    <span
                      className={styles.metricMeta}
                      data-testid="lap-400m-split"
                    >
                      {tCommon("pacePer400m", {
                        pace: formatDurationClock(evaluation.paceSecPer400m),
                      })}
                    </span>
                  ) : null}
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

              {evaluation.bostonQualifying ? (
                <div
                  className={styles.bqCard}
                  data-testid="bq-gap-card"
                  data-bq-status={evaluation.bostonQualifying.status}
                >
                  <div className={styles.bqHeader}>
                    <span className={styles.bqEyebrow}>
                      {tDistance("bq.eyebrow", {
                        gender: genderLabel,
                        bracket: formatBqBracket(
                          evaluation.bostonQualifying,
                          (age) => tCommon("tableAgePlus", { age }),
                        ),
                      })}
                    </span>
                    <span className={styles.bqStandardBadge}>
                      {tDistance("bq.standardBadge", {
                        standard: formatDurationClock(
                          evaluation.bostonQualifying.standardSeconds,
                        ),
                      })}
                    </span>
                  </div>
                  <p className={styles.bqValue} data-testid="bq-gap-value">
                    {evaluation.bostonQualifying.status === "off"
                      ? tDistance("bq.gapOff", {
                          gap: formatDurationClock(
                            evaluation.bostonQualifying.absDeltaSeconds,
                          ),
                          standard: formatDurationClock(
                            evaluation.bostonQualifying.standardSeconds,
                          ),
                        })
                      : evaluation.bostonQualifying.status === "under"
                        ? tDistance("bq.gapUnder", {
                            gap: formatDurationClock(
                              evaluation.bostonQualifying.absDeltaSeconds,
                            ),
                            standard: formatDurationClock(
                              evaluation.bostonQualifying.standardSeconds,
                            ),
                          })
                        : tDistance("bq.gapExact", {
                            standard: formatDurationClock(
                              evaluation.bostonQualifying.standardSeconds,
                            ),
                          })}
                  </p>
                  <p className={styles.bqNote} data-testid="bq-cutoff-note">
                    {tDistance("bq.cutoffNote")}
                  </p>
                </div>
              ) : null}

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
                  href={localizeHref(lang, evaluation.vdotHref)}
                  className={buttonVariants({ size: "default" })}
                  data-slot="button"
                  data-testid="cta-vdot"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: toolId,
                    href: localizeHref(lang, evaluation.vdotHref),
                    location: "running_standards_result",
                    label: tCommon("ctaVdot"),
                  }}
                >
                  {tCommon("ctaVdot")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </TrackedLink>
                <TrackedLink
                  href={localizeHref(lang, evaluation.racePredictorHref)}
                  className={buttonVariants({ variant: "outline", size: "default" })}
                  data-slot="button"
                  data-testid="cta-predictor"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: toolId,
                    href: localizeHref(lang, evaluation.racePredictorHref),
                    location: "running_standards_result",
                    label: tCommon("ctaPredictor"),
                  }}
                >
                  {tCommon("ctaPredictor")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </TrackedLink>
                {evaluation.paceChartHref ? (
                  <TrackedLink
                    href={localizeHref(lang, evaluation.paceChartHref)}
                    className={buttonVariants({
                      variant: "outline",
                      size: "default",
                    })}
                    data-slot="button"
                    data-testid="cta-pace-chart"
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: toolId,
                      href: localizeHref(lang, evaluation.paceChartHref),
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
                    href={localizeHref(lang, evaluation.trainingPlanHref)}
                    className={buttonVariants({
                      variant: "outline",
                      size: "default",
                    })}
                    data-slot="button"
                    data-testid="cta-training-plan"
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: toolId,
                      href: localizeHref(lang, evaluation.trainingPlanHref),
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
        <p
          className={ageNote ? styles.highlightBanner : styles.visuallyHidden}
          aria-live={config.exactTableAges ? "polite" : undefined}
        >
          {ageNote}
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
                        <th
                          key={tier}
                          scope="col"
                          data-active-tier={
                            gender === table.key && evaluation?.tier === tier
                              ? "true"
                              : undefined
                          }
                        >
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
                                  {config.exactTableAges
                                    ? tDistance(
                                        "standardsSection.selectedRowBadge",
                                      )
                                    : tCommon("selectedRowBadge")}
                                </span>
                              ) : null}
                            </span>
                          </th>
                          {RUNNING_STANDARDS_TIERS.map((tier) => {
                            const isActiveTier =
                              gender === table.key && evaluation?.tier === tier;
                            return (
                              <td
                                key={tier}
                                data-active-tier={
                                  isActiveTier ? "true" : undefined
                                }
                                data-active-cell={
                                  isActive && isActiveTier ? "true" : undefined
                                }
                              >
                                {formatDurationClock(row.benchmarks[tier])}
                              </td>
                            );
                          })}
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
