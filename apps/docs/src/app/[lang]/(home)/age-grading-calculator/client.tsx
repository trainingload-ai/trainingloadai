"use client";

import {
  useEffect,
  useId,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AGE_GRADING_DISTANCE_IDS,
  AGE_GRADING_MAX_AGE,
  AGE_GRADING_MIN_AGE,
  calculateAgeGrading,
  compareTwoRunners,
  createDefaultAgeGradingQueryState,
  formatClockDuration,
  getMinFinishTimeSeconds,
  isAgeGradingDistanceId,
  isAgeGradingGender,
  isFinishTimeWithinBounds,
  parseAgeGradingQuery,
  parseFinishTimeToSeconds,
  parseIntegerAge,
  serializeAgeGradingQuery,
  type AgeGradingDistanceId,
  type AgeGradingGender,
  type AgeGradingMode,
  type AgeGradingQueryState,
  type RunnerInputState,
} from "@/lib/age-grading";
import { trackMarketingEvent } from "@/lib/analytics";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./age-grading-calculator.module.css";

const TOOL_ID = "age_grading_calculator";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: TOOL_ID,
    lang: "en",
    ...properties,
  });
}

type RunnerValidation = {
  age: number | null;
  timeSeconds: number | null;
  ageErrorKey: "age" | null;
  timeErrorType: "format" | "bounds" | null;
  minTimeFormatted: string;
};

function validateRunnerInput(input: RunnerInputState): RunnerValidation {
  const age = parseIntegerAge(input.ageText);
  const parsedTime = parseFinishTimeToSeconds(input.timeText);
  const minTimeFormatted = formatClockDuration(
    getMinFinishTimeSeconds(input.distanceId, input.gender),
  );

  if (parsedTime == null) {
    return {
      age,
      timeSeconds: null,
      ageErrorKey: age == null ? "age" : null,
      timeErrorType: "format",
      minTimeFormatted,
    };
  }

  const inBounds = isFinishTimeWithinBounds(
    input.distanceId,
    input.gender,
    parsedTime,
  );
  return {
    age,
    timeSeconds: inBounds ? parsedTime : null,
    ageErrorKey: age == null ? "age" : null,
    timeErrorType: inBounds ? null : "bounds",
    minTimeFormatted,
  };
}

export function PrintAgeGradingChart() {
  const t = useTranslations("ageGradingCalculator.client");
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

export function AgeGradingCalculatorClient() {
  const t = useTranslations("ageGradingCalculator.client");
  const idPrefix = useId();
  const [state, setState] = useState<AgeGradingQueryState>(() =>
    createDefaultAgeGradingQueryState(),
  );
  const [urlReady, setUrlReady] = useState(false);
  const committed = useCommittedFields();
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveErrorAnnouncement, setLiveErrorAnnouncement] = useState("");
  const started = useRef(false);
  const singleTabRef = useRef<HTMLButtonElement>(null);
  const compareTabRef = useRef<HTMLButtonElement>(null);

  useIsomorphicLayoutEffect(() => {
    const search = window.location.search;
    if (search) {
      setState(parseAgeGradingQuery(search));
    }
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeAgeGradingQuery(state);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, urlReady]);

  function markStarted(source: string) {
    if (!started.current) {
      started.current = true;
      track("tool_started", { source });
    }
  }

  function updateRunner(
    slot: "single" | "runnerA" | "runnerB",
    patch: Partial<RunnerInputState>,
    source: string,
  ) {
    setState((prev) => ({
      ...prev,
      [slot]: { ...prev[slot], ...patch },
    }));
    setLiveErrorAnnouncement("");
    markStarted(source);
  }

  function selectMode(nextMode: AgeGradingMode) {
    setState((prev) => ({ ...prev, mode: nextMode }));
    setLiveErrorAnnouncement("");
    track("tool_mode_changed", { mode: nextMode });
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextMode: AgeGradingMode =
      event.key === "Home"
        ? "single"
        : event.key === "End"
          ? "compare"
          : state.mode === "single"
            ? "compare"
            : "single";
    selectMode(nextMode);
    (nextMode === "single" ? singleTabRef : compareTabRef).current?.focus();
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      track("tool_shared", { mode: state.mode });
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  function resetDefaults() {
    setState(createDefaultAgeGradingQueryState());
    setLiveErrorAnnouncement("");
    setCopiedLink(false);
  }

  const genderOptions: readonly { value: AgeGradingGender; label: string }[] = [
    { value: "male", label: t("genders.male") },
    { value: "female", label: t("genders.female") },
  ];

  // Single runner validation & calculation
  const singleValidation = useMemo(
    () => validateRunnerInput(state.single),
    [state.single],
  );
  const singleResult = useMemo(() => {
    if (singleValidation.age == null || singleValidation.timeSeconds == null) {
      return null;
    }
    return calculateAgeGrading({
      distanceId: state.single.distanceId,
      gender: state.single.gender,
      age: singleValidation.age,
      finishTimeSeconds: singleValidation.timeSeconds,
    });
  }, [state.single.distanceId, state.single.gender, singleValidation]);

  // Compare two runners validation & calculation
  const runnerAValidation = useMemo(
    () => validateRunnerInput(state.runnerA),
    [state.runnerA],
  );
  const runnerBValidation = useMemo(
    () => validateRunnerInput(state.runnerB),
    [state.runnerB],
  );

  const comparisonResult = useMemo(() => {
    if (
      runnerAValidation.age == null ||
      runnerAValidation.timeSeconds == null ||
      runnerBValidation.age == null ||
      runnerBValidation.timeSeconds == null
    ) {
      return null;
    }
    const resA = calculateAgeGrading({
      distanceId: state.runnerA.distanceId,
      gender: state.runnerA.gender,
      age: runnerAValidation.age,
      finishTimeSeconds: runnerAValidation.timeSeconds,
    });
    const resB = calculateAgeGrading({
      distanceId: state.runnerB.distanceId,
      gender: state.runnerB.gender,
      age: runnerBValidation.age,
      finishTimeSeconds: runnerBValidation.timeSeconds,
    });
    if (!resA || !resB) return null;
    return compareTwoRunners(resA, resB);
  }, [
    state.runnerA.distanceId,
    state.runnerA.gender,
    state.runnerB.distanceId,
    state.runnerB.gender,
    runnerAValidation,
    runnerBValidation,
  ]);

  function getTimeErrorText(validation: RunnerValidation): string | null {
    if (validation.timeErrorType === "format") {
      return t("fields.time.errorFormat");
    }
    if (validation.timeErrorType === "bounds") {
      return t("fields.time.errorBounds", {
        minTime: validation.minTimeFormatted,
      });
    }
    return null;
  }

  function renderRunnerFields(
    slot: "single" | "runnerA" | "runnerB",
    input: RunnerInputState,
    validation: RunnerValidation,
    gridClassName: string,
  ) {
    const ageFieldKey = `${slot}-age`;
    const timeFieldKey = `${slot}-time`;
    const ageId = `age-grading-${slot}-age`;
    const ageHintId = `${ageId}-hint`;
    const ageErrorId = `${ageId}-error`;
    const distanceId = `age-grading-${slot}-distance`;
    const distanceHintId = `${distanceId}-hint`;
    const timeId = `age-grading-${slot}-time`;
    const timeHintId = `${timeId}-hint`;
    const timeErrorId = `${timeId}-error`;

    const ageErrorText =
      validation.ageErrorKey != null ? t("fields.age.error") : null;
    const showAgeError =
      ageErrorText != null && committed.isCommitted(ageFieldKey, input.ageText);

    const timeErrorText = getTimeErrorText(validation);
    const showTimeError =
      timeErrorText != null &&
      committed.isCommitted(timeFieldKey, input.timeText);

    return (
      <FieldGroup className={gridClassName}>
        <Field>
          <FieldLabel>{t("fields.gender.label")}</FieldLabel>
          <ToolChoiceGroup
            label={t("fields.gender.label")}
            value={input.gender}
            options={genderOptions}
            onValueChange={(nextGender) => {
              if (isAgeGradingGender(nextGender)) {
                updateRunner(slot, { gender: nextGender }, `${slot}_gender`);
              }
            }}
          />
        </Field>

        <Field>
          <FieldLabel htmlFor={ageId}>{t("fields.age.label")}</FieldLabel>
          <FieldDescription id={ageHintId}>
            {t("fields.age.hint")}
          </FieldDescription>
          <Input
            id={ageId}
            type="text"
            inputMode="numeric"
            value={input.ageText}
            placeholder={t("fields.age.placeholder")}
            aria-invalid={showAgeError ? "true" : "false"}
            aria-describedby={
              showAgeError ? `${ageHintId} ${ageErrorId}` : ageHintId
            }
            onChange={(event) =>
              updateRunner(slot, { ageText: event.target.value }, ageFieldKey)
            }
            onBlur={() => {
              committed.commit(ageFieldKey, input.ageText);
              if (ageErrorText) {
                setLiveErrorAnnouncement(ageErrorText);
              } else {
                setLiveErrorAnnouncement("");
              }
            }}
          />
          {showAgeError ? (
            <p id={ageErrorId} className={styles.fieldError}>
              <span className={styles.errorPrefix}>{t("errorPrefix")} </span>
              {ageErrorText}
            </p>
          ) : null}
        </Field>

        <Field>
          <FieldLabel htmlFor={distanceId}>
            {t("fields.distance.label")}
          </FieldLabel>
          <FieldDescription id={distanceHintId}>
            {t("fields.distance.hint")}
          </FieldDescription>
          <Select
            value={input.distanceId}
            onValueChange={(next) => {
              if (!next || next === input.distanceId) return;
              if (isAgeGradingDistanceId(next)) {
                updateRunner(slot, { distanceId: next }, `${slot}_distance`);
              }
            }}
          >
            <SelectTrigger
              id={distanceId}
              className="w-full"
              aria-describedby={distanceHintId}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AGE_GRADING_DISTANCE_IDS.map((dist: AgeGradingDistanceId) => (
                <SelectItem key={dist} value={dist} data-value={dist}>
                  {t(`distances.${dist}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel htmlFor={timeId}>{t("fields.time.label")}</FieldLabel>
          <FieldDescription id={timeHintId}>
            {t("fields.time.hint")}
          </FieldDescription>
          <Input
            id={timeId}
            type="text"
            inputMode="text"
            value={input.timeText}
            placeholder={t("fields.time.placeholder")}
            aria-invalid={showTimeError ? "true" : "false"}
            aria-describedby={
              showTimeError ? `${timeHintId} ${timeErrorId}` : timeHintId
            }
            onChange={(event) =>
              updateRunner(slot, { timeText: event.target.value }, timeFieldKey)
            }
            onBlur={() => {
              committed.commit(timeFieldKey, input.timeText);
              if (timeErrorText) {
                setLiveErrorAnnouncement(timeErrorText);
              } else {
                setLiveErrorAnnouncement("");
                track("tool_completed", { mode: state.mode });
              }
            }}
          />
          {showTimeError ? (
            <p id={timeErrorId} className={styles.fieldError}>
              <span className={styles.errorPrefix}>{t("errorPrefix")} </span>
              {timeErrorText}
            </p>
          ) : null}
        </Field>
      </FieldGroup>
    );
  }

  const singleTabId = `${idPrefix}-tab-single`;
  const compareTabId = `${idPrefix}-tab-compare`;

  return (
    <section
      id="calculator"
      className={styles.calculator}
      aria-label={t("tablistAria")}
    >
      <div className={styles.visuallyHidden} aria-live="polite" role="status">
        {liveErrorAnnouncement}
      </div>

      <div className={styles.calculatorTop}>
        <div
          role="tablist"
          aria-label={t("tablistAria")}
          className={styles.tablist}
          onKeyDown={handleTabKeyDown}
        >
          <button
            ref={singleTabRef}
            id={singleTabId}
            type="button"
            role="tab"
            aria-selected={state.mode === "single"}
            tabIndex={state.mode === "single" ? 0 : -1}
            className={styles.tabButton}
            onClick={() => selectMode("single")}
          >
            {t("tabs.single")}
          </button>
          <button
            ref={compareTabRef}
            id={compareTabId}
            type="button"
            role="tab"
            aria-selected={state.mode === "compare"}
            tabIndex={state.mode === "compare" ? 0 : -1}
            className={styles.tabButton}
            onClick={() => selectMode("compare")}
          >
            {t("tabs.compare")}
          </button>
        </div>

        <div className={styles.toolbarActions}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copyShareLink}
          >
            {copiedLink ? t("actions.copiedLink") : t("actions.shareLink")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetDefaults}
          >
            {t("actions.reset")}
          </Button>
        </div>
      </div>

      {/* Tab Panel 1: Single Runner */}
      <div
        role="tabpanel"
        aria-labelledby={singleTabId}
        hidden={state.mode !== "single"}
      >
        <div className={styles.tabPanelWrapper}>
          {renderRunnerFields(
            "single",
            state.single,
            singleValidation,
            styles.inputGrid,
          )}

          {singleResult ? (
            <div
              className={styles.resultPanel}
              data-testid="single-result-panel"
            >
              <div className={styles.resultHeader}>
                <div className={styles.resultHeadingGroup}>
                  <h2 className={styles.resultTitle}>
                    {t("single.panelTitle")}
                  </h2>
                  <p className={styles.resultContext}>
                    {t("single.context", {
                      gender: t(`genders.${singleResult.gender}`),
                      age: singleResult.age,
                      distance: t(`distances.${singleResult.distanceId}`),
                      time: formatClockDuration(singleResult.finishTimeSeconds),
                    })}
                  </p>
                </div>

                <span
                  className={styles.levelBadge}
                  data-testid="single-level-badge"
                >
                  {t("single.badgeText", {
                    level: t(`levels.${singleResult.level}.label`),
                    band: t(`levels.${singleResult.level}.band`),
                  })}
                </span>
              </div>

              <dl className={styles.metricGrid}>
                <div
                  className={`${styles.metricCard} ${styles.metricCardPrimary}`}
                >
                  <dt>{t("single.metrics.scoreLabel")}</dt>
                  <dd data-testid="single-score-percent">
                    {singleResult.ageGradedPercent.toFixed(1)}%
                  </dd>
                  <span className={styles.metricSub}>
                    {t("single.metrics.scoreMeta", {
                      ageStandard: formatClockDuration(
                        singleResult.ageStandardSeconds,
                      ),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("single.metrics.equivalentLabel")}</dt>
                  <dd data-testid="single-equivalent-time">
                    {formatClockDuration(
                      singleResult.ageGradedEquivalentSeconds,
                    )}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("single.metrics.equivalentMeta", {
                      paceKm: formatClockDuration(
                        singleResult.equivalentPaceSecPerKm,
                      ),
                      paceMi: formatClockDuration(
                        singleResult.equivalentPaceSecPerMile,
                      ),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("single.metrics.openStandardLabel")}</dt>
                  <dd data-testid="single-open-standard">
                    {formatClockDuration(singleResult.openStandardSeconds)}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("single.metrics.openStandardMeta", {
                      distance: t(`distances.${singleResult.distanceId}`),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("single.metrics.ageFactorLabel")}</dt>
                  <dd data-testid="single-age-factor">
                    {singleResult.ageFactor.toFixed(4)}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("single.metrics.ageFactorMeta", {
                      paceKm: formatClockDuration(singleResult.paceSecPerKm),
                      paceMi: formatClockDuration(singleResult.paceSecPerMile),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("single.metrics.vdotLabel")}</dt>
                  <dd data-testid="single-vdot">
                    {singleResult.vdot != null
                      ? singleResult.vdot.toFixed(1)
                      : t("single.metrics.vdotUnavailable")}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("single.metrics.vdotMeta")}
                  </span>
                </div>
              </dl>

              <div className={styles.resultCtas}>
                <TrackedLink
                  href={singleResult.vdotHref}
                  className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
                  data-testid="single-vdot-link"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: TOOL_ID,
                    location: "single_result_cta",
                    href: singleResult.vdotHref,
                  }}
                >
                  {t("single.ctas.vdot")}
                  <span aria-hidden="true">→</span>
                </TrackedLink>

                <TrackedLink
                  href={singleResult.racePredictorHref}
                  className={styles.resultCtaLink}
                  data-testid="single-predictor-link"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: TOOL_ID,
                    location: "single_result_cta",
                    href: singleResult.racePredictorHref,
                  }}
                >
                  {t("single.ctas.racePredictor")}
                  <span aria-hidden="true">→</span>
                </TrackedLink>

                <TrackedLink
                  href="/running-times/5k"
                  className={styles.resultCtaLink}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: TOOL_ID,
                    location: "single_result_cta",
                    href: "/running-times/5k",
                  }}
                >
                  {t("single.ctas.standards5k")}
                  <span aria-hidden="true">→</span>
                </TrackedLink>
              </div>
            </div>
          ) : (
            <p className={styles.invalidNotice} data-testid="single-invalid">
              {t("invalidNotice", {
                minAge: AGE_GRADING_MIN_AGE,
                maxAge: AGE_GRADING_MAX_AGE,
              })}
            </p>
          )}
        </div>
      </div>

      {/* Tab panel: compare mode */}
      <div
        role="tabpanel"
        aria-labelledby={compareTabId}
        hidden={state.mode !== "compare"}
      >
        <div className={styles.tabPanelWrapper}>
          <div className={styles.compareFormsGrid}>
            <div className={styles.runnerFormCard}>
              <h2 className={styles.runnerCardTitle}>
                {t("compare.runnerATitle")}
              </h2>
              {renderRunnerFields(
                "runnerA",
                state.runnerA,
                runnerAValidation,
                styles.compareInputGrid,
              )}
            </div>

            <div className={styles.runnerFormCard}>
              <h2 className={styles.runnerCardTitle}>
                {t("compare.runnerBTitle")}
              </h2>
              {renderRunnerFields(
                "runnerB",
                state.runnerB,
                runnerBValidation,
                styles.compareInputGrid,
              )}
            </div>
          </div>

          {comparisonResult ? (
            <div
              className={styles.resultPanel}
              data-testid="compare-result-panel"
            >
              <h2 className={styles.resultTitle}>
                {t("compare.summaryTitle")}
              </h2>

              <p
                className={styles.compareVerdict}
                data-testid="compare-verdict"
              >
                {comparisonResult.winner === "runnerA"
                  ? t("compare.winnerRunnerA", {
                      diff: comparisonResult.percentDifference.toFixed(1),
                    })
                  : comparisonResult.winner === "runnerB"
                    ? t("compare.winnerRunnerB", {
                        diff: comparisonResult.percentDifference.toFixed(1),
                      })
                    : t("compare.winnerTie")}
              </p>

              <div className={styles.compareResultsGrid}>
                {(
                  [
                    {
                      slot: "runnerA" as const,
                      title: t("compare.runnerATitle"),
                      result: comparisonResult.runnerA,
                    },
                    {
                      slot: "runnerB" as const,
                      title: t("compare.runnerBTitle"),
                      result: comparisonResult.runnerB,
                    },
                  ] as const
                ).map(({ slot, title, result }) => {
                  const isWinner = comparisonResult.winner === slot;
                  const isTie = comparisonResult.winner === "tie";
                  return (
                    <div
                      key={slot}
                      className={styles.compareResultCard}
                      data-winner={isWinner ? "true" : undefined}
                      data-testid={`compare-card-${slot}`}
                    >
                      <div className={styles.compareResultHead}>
                        <span className={styles.compareRunnerLabel}>
                          {title}
                        </span>
                        {isWinner ? (
                          <span className={styles.winnerBadge}>
                            {t("compare.winnerTag")}
                          </span>
                        ) : isTie ? (
                          <span className={styles.winnerBadge}>
                            {t("compare.tieTag")}
                          </span>
                        ) : null}
                      </div>

                      <p className={styles.resultContext}>
                        {t("compare.runnerMeta", {
                          gender: t(`genders.${result.gender}`),
                          age: result.age,
                          distance: t(`distances.${result.distanceId}`),
                          time: formatClockDuration(result.finishTimeSeconds),
                        })}
                      </p>

                      <p
                        className={styles.compareScoreBig}
                        data-testid={`compare-score-${slot}`}
                      >
                        {result.ageGradedPercent.toFixed(1)}%
                      </p>

                      <dl className={styles.compareMetaList}>
                        <div className={styles.compareMetaRow}>
                          <dt>{t("compare.levelLabel")}</dt>
                          <dd>{t(`levels.${result.level}.label`)}</dd>
                        </div>
                        <div className={styles.compareMetaRow}>
                          <dt>{t("compare.equivalentLabel")}</dt>
                          <dd>
                            {formatClockDuration(
                              result.ageGradedEquivalentSeconds,
                            )}
                          </dd>
                        </div>
                        <div className={styles.compareMetaRow}>
                          <dt>{t("compare.ageFactorLabel")}</dt>
                          <dd>{result.ageFactor.toFixed(4)}</dd>
                        </div>
                        <div className={styles.compareMetaRow}>
                          <dt>{t("compare.vdotLabel")}</dt>
                          <dd>
                            {result.vdot != null
                              ? result.vdot.toFixed(1)
                              : t("single.metrics.vdotUnavailable")}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className={styles.invalidNotice} data-testid="compare-invalid">
              {t("compare.invalidNotice")}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
