"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import Link from "next/link";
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
  COOPER_AGE_NORMS,
  COOPER_DISTANCE_UNITS,
  COOPER_EXPERIENCED_NORMS,
  COOPER_MAX_AGE,
  COOPER_MAX_TARGET_VO2,
  COOPER_MIN_AGE,
  COOPER_MIN_TARGET_VO2,
  COOPER_MODES,
  COOPER_TEST_CHART_IMAGE,
  COOPER_UNIT_BOUNDS,
  calculateCooper12Min,
  calculateCooper15Mile,
  calculateCooperTargetVo2,
  convertCooperDistanceText,
  createDefaultCooperQueryState,
  formatCooperClock,
  formatCooperPace,
  getCooperAgeNormRow,
  isCooperDistanceUnit,
  isCooperSex,
  isValidMile15Format,
  parseCooperAge,
  parseCooperDistanceInput,
  parseCooperQuery,
  parseMile15TimeToSeconds,
  parseTargetVo2Input,
  serializeCooperQuery,
  type CooperAgeNormRow,
  type CooperDistanceUnit,
  type CooperMode,
  type CooperQueryState,
  type CooperSex,
} from "@/lib/cooper-test";
import { trackMarketingEvent } from "@/lib/analytics";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./cooper-test-calculator.module.css";

const TOOL_ID = "cooper_test_calculator";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: TOOL_ID,
    lang: "en",
    ...properties,
  });
}

function formatMeters(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatNormRange(
  tNorms: ReturnType<typeof useTranslations>,
  min: number,
  max: number,
): string {
  return tNorms("rangeBetween", {
    min: formatMeters(min),
    max: formatMeters(max),
  });
}

export function CooperTestCalculatorClient() {
  const t = useTranslations("cooperTestCalculator.client");
  const tNorms = useTranslations("cooperTestCalculator.page.standards");
  const idPrefix = useId();

  const [state, setState] = useState<CooperQueryState>(() =>
    createDefaultCooperQueryState(),
  );
  const [urlReady, setUrlReady] = useState(false);
  const committed = useCommittedFields();
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveErrorAnnouncement, setLiveErrorAnnouncement] = useState("");
  const started = useRef(false);

  const tabRefs = useRef<Record<CooperMode, HTMLButtonElement | null>>({
    "12min": null,
    target: null,
    mile15: null,
  });

  useIsomorphicLayoutEffect(() => {
    const search = window.location.search;
    if (search) {
      setState(parseCooperQuery(search));
    }
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeCooperQuery(state);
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

  function patchState(patch: Partial<CooperQueryState>, source: string) {
    setState((prev) => ({ ...prev, ...patch }));
    setLiveErrorAnnouncement("");
    markStarted(source);
  }

  function selectMode(nextMode: CooperMode) {
    setState((prev) => ({ ...prev, mode: nextMode }));
    setLiveErrorAnnouncement("");
    track("tool_mode_changed", { mode: nextMode });
  }

  function handleUnitChange(nextUnit: CooperDistanceUnit) {
    setState((prev) => ({
      ...prev,
      unit: nextUnit,
      distanceText: convertCooperDistanceText(
        prev.distanceText,
        prev.unit,
        nextUnit,
      ),
    }));
    setLiveErrorAnnouncement("");
    markStarted("unit_changed");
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
    const currentIndex = COOPER_MODES.indexOf(state.mode);
    let nextIndex = currentIndex;
    if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = COOPER_MODES.length - 1;
    } else if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % COOPER_MODES.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (currentIndex - 1 + COOPER_MODES.length) % COOPER_MODES.length;
    }
    const nextMode = COOPER_MODES[nextIndex];
    selectMode(nextMode);
    tabRefs.current[nextMode]?.focus();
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
    setState(createDefaultCooperQueryState());
    setLiveErrorAnnouncement("");
    setCopiedLink(false);
  }

  const sexOptions: readonly { value: CooperSex; label: string }[] = [
    { value: "male", label: t("sexes.male") },
    { value: "female", label: t("sexes.female") },
  ];

  // Shared age parsing
  const parsedAge = useMemo(() => parseCooperAge(state.ageText), [state.ageText]);
  const activeBracketId = useMemo(() => {
    const effectiveAge = parsedAge ?? 30;
    return getCooperAgeNormRow(state.sex, effectiveAge).bracketId;
  }, [parsedAge, state.sex]);

  // Tab 1 parsing & result
  const distanceBounds = COOPER_UNIT_BOUNDS[state.unit];
  const parsedDistance = useMemo(
    () => parseCooperDistanceInput(state.distanceText, state.unit),
    [state.distanceText, state.unit],
  );
  const result12Min = useMemo(() => {
    if (parsedAge == null || parsedDistance == null) return null;
    return calculateCooper12Min({
      distanceM: parsedDistance.distanceM,
      sex: state.sex,
      age: parsedAge,
    });
  }, [parsedAge, parsedDistance, state.sex]);

  // Tab 2 parsing & result
  const parsedTargetVo2 = useMemo(
    () => parseTargetVo2Input(state.targetVo2Text),
    [state.targetVo2Text],
  );
  const resultTarget = useMemo(() => {
    if (parsedAge == null || parsedTargetVo2 == null) return null;
    return calculateCooperTargetVo2({
      targetVo2Max: parsedTargetVo2,
      sex: state.sex,
      age: parsedAge,
    });
  }, [parsedAge, parsedTargetVo2, state.sex]);

  // Tab 3 parsing & result
  const parsedMile15Sec = useMemo(
    () => parseMile15TimeToSeconds(state.mile15TimeText),
    [state.mile15TimeText],
  );
  const mile15ErrorType = useMemo(() => {
    if (parsedMile15Sec != null) return null;
    return isValidMile15Format(state.mile15TimeText) ? "bounds" : "format";
  }, [parsedMile15Sec, state.mile15TimeText]);

  const resultMile15 = useMemo(() => {
    if (parsedAge == null || parsedMile15Sec == null) return null;
    return calculateCooper15Mile({
      totalSeconds: parsedMile15Sec,
      sex: state.sex,
      age: parsedAge,
    });
  }, [parsedAge, parsedMile15Sec, state.sex]);

  // Error states (blur/commit gated)
  const ageErrorText = parsedAge == null ? t("fields.age.error") : null;
  const distanceErrorText =
    parsedDistance == null
      ? t("fields.distance.error", {
          min: distanceBounds.min,
          max: distanceBounds.max,
          unit: t(`unitShort.${state.unit}`),
        })
      : null;
  const targetVo2ErrorText =
    parsedTargetVo2 == null ? t("fields.targetVo2.error") : null;
  const mile15ErrorText =
    mile15ErrorType === "format"
      ? t("fields.mile15Time.errorFormat")
      : mile15ErrorType === "bounds"
        ? t("fields.mile15Time.errorBounds")
        : null;

  function renderSexAndAgeFields(modeKey: CooperMode) {
    const ageFieldKey = `${modeKey}-age`;
    const ageId = `cooper-${modeKey}-age`;
    const ageHintId = `${ageId}-hint`;
    const ageErrorId = `${ageId}-error`;
    const showAgeError =
      ageErrorText != null && committed.isCommitted(ageFieldKey, state.ageText);

    return (
      <>
        <Field>
          <FieldLabel>{t("fields.sex.label")}</FieldLabel>
          <ToolChoiceGroup
            label={t("fields.sex.label")}
            value={state.sex}
            options={sexOptions}
            onValueChange={(nextSex) => {
              if (isCooperSex(nextSex)) {
                patchState({ sex: nextSex }, `${modeKey}_sex`);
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
            type="number"
            inputMode="numeric"
            min={COOPER_MIN_AGE}
            max={COOPER_MAX_AGE}
            step={1}
            value={state.ageText}
            placeholder={t("fields.age.placeholder")}
            aria-invalid={showAgeError ? "true" : "false"}
            aria-describedby={
              showAgeError ? `${ageHintId} ${ageErrorId}` : ageHintId
            }
            onChange={(event) =>
              patchState({ ageText: event.target.value }, ageFieldKey)
            }
            onBlur={() => {
              committed.commit(ageFieldKey, state.ageText);
              setLiveErrorAnnouncement(ageErrorText ?? "");
            }}
          />
          {showAgeError ? (
            <p id={ageErrorId} className={styles.fieldError}>
              <span className={styles.errorPrefix}>{t("errorPrefix")} </span>
              {ageErrorText}
            </p>
          ) : null}
        </Field>
      </>
    );
  }

  function renderNormsTable(
    sex: CooperSex,
    rows: readonly CooperAgeNormRow[],
    headingId: string,
    title: string,
    caption: string,
    testId: string,
  ) {
    const isTableActiveSex = state.sex === sex;
    return (
      <div className={styles.tableBlock}>
        <h3 id={headingId} className={styles.subSectionTitle}>
          {title}
        </h3>
        <div
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-labelledby={headingId}
        >
          <table className={styles.table} data-testid={testId}>
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th scope="col">{tNorms("columns.ageGroup")}</th>
                <th scope="col">{tNorms("columns.veryPoor")}</th>
                <th scope="col">{tNorms("columns.poor")}</th>
                <th scope="col">{tNorms("columns.fair")}</th>
                <th scope="col">{tNorms("columns.good")}</th>
                <th scope="col">{tNorms("columns.excellent")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isActiveRow =
                  isTableActiveSex && row.bracketId === activeBracketId;
                return (
                  <tr
                    key={`${sex}-${row.bracketId}`}
                    data-norm-row={`${sex}-${row.bracketId}`}
                    data-highlight={isActiveRow ? "true" : undefined}
                  >
                    <th scope="row">
                      {tNorms(`ageGroups.${row.bracketId}`)}
                      {isActiveRow ? (
                        <span className={styles.activeBracketTag}>
                          {tNorms("activeBadge")}
                        </span>
                      ) : null}
                    </th>
                    <td>
                      {tNorms("rangeUnder", { min: formatMeters(row.poorMin) })}
                    </td>
                    <td>
                      {formatNormRange(tNorms, row.poorMin, row.fairMin - 1)}
                    </td>
                    <td>
                      {formatNormRange(tNorms, row.fairMin, row.goodMin - 1)}
                    </td>
                    <td>
                      {formatNormRange(tNorms, row.goodMin, row.goodMax)}
                    </td>
                    <td>
                      {tNorms("rangeOver", { max: formatMeters(row.goodMax) })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const tabIds: Record<CooperMode, string> = {
    "12min": `${idPrefix}-tab-12min`,
    target: `${idPrefix}-tab-target`,
    mile15: `${idPrefix}-tab-mile15`,
  };

  // Field IDs for Tab 1, Tab 2, Tab 3
  const distId = "cooper-12min-distance";
  const distHintId = `${distId}-hint`;
  const distErrorId = `${distId}-error`;
  const unitId = "cooper-12min-unit";
  const unitHintId = `${unitId}-hint`;
  const showDistError =
    distanceErrorText != null &&
    committed.isCommitted("12min-distance", state.distanceText);

  const vo2Id = "cooper-target-vo2";
  const vo2HintId = `${vo2Id}-hint`;
  const vo2ErrorId = `${vo2Id}-error`;
  const showVo2Error =
    targetVo2ErrorText != null &&
    committed.isCommitted("target-vo2", state.targetVo2Text);

  const mile15Id = "cooper-mile15-time";
  const mile15HintId = `${mile15Id}-hint`;
  const mile15ErrorId = `${mile15Id}-error`;
  const showMile15Error =
    mile15ErrorText != null &&
    committed.isCommitted("mile15-time", state.mile15TimeText);

  return (
    <div className={styles.workbench}>
      <section
        id="calculator"
        className={styles.calculator}
        aria-label={t("tablistAria")}
      >
        <div
          className={styles.visuallyHidden}
          aria-live="polite"
          role="status"
        >
          {liveErrorAnnouncement}
        </div>

        <div className={styles.calculatorTop}>
          <div
            role="tablist"
            aria-label={t("tablistAria")}
            className={styles.tablist}
            onKeyDown={handleTabKeyDown}
          >
            {COOPER_MODES.map((mode) => (
              <button
                key={mode}
                ref={(el) => {
                  tabRefs.current[mode] = el;
                }}
                id={tabIds[mode]}
                type="button"
                role="tab"
                aria-selected={state.mode === mode}
                tabIndex={state.mode === mode ? 0 : -1}
                className={styles.tabButton}
                onClick={() => selectMode(mode)}
              >
                {t(`tabs.${mode}`)}
              </button>
            ))}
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

        {/* Tab 1: 12-Minute Run -> VO2max */}
        <div
          role="tabpanel"
          aria-labelledby={tabIds["12min"]}
          hidden={state.mode !== "12min"}
        >
          <div className={styles.tabPanelWrapper}>
            <FieldGroup className={styles.inputGridFour}>
              <Field>
                <FieldLabel htmlFor={distId}>
                  {t("fields.distance.label")}
                </FieldLabel>
                <FieldDescription id={distHintId}>
                  {t("fields.distance.hint", {
                    min: distanceBounds.min,
                    max: distanceBounds.max,
                    unit: t(`unitShort.${state.unit}`),
                  })}
                </FieldDescription>
                <Input
                  id={distId}
                  type="number"
                  inputMode="decimal"
                  min={distanceBounds.min}
                  max={distanceBounds.max}
                  step={distanceBounds.step}
                  value={state.distanceText}
                  placeholder={t("fields.distance.placeholder")}
                  aria-invalid={showDistError ? "true" : "false"}
                  aria-describedby={
                    showDistError ? `${distHintId} ${distErrorId}` : distHintId
                  }
                  onChange={(event) =>
                    patchState(
                      { distanceText: event.target.value },
                      "12min-distance",
                    )
                  }
                  onBlur={() => {
                    committed.commit("12min-distance", state.distanceText);
                    if (distanceErrorText) {
                      setLiveErrorAnnouncement(distanceErrorText);
                    } else {
                      setLiveErrorAnnouncement("");
                      track("tool_completed", { mode: "12min" });
                    }
                  }}
                />
                {showDistError ? (
                  <p id={distErrorId} className={styles.fieldError}>
                    <span className={styles.errorPrefix}>
                      {t("errorPrefix")}{" "}
                    </span>
                    {distanceErrorText}
                  </p>
                ) : null}
              </Field>

              <Field>
                <FieldLabel htmlFor={unitId}>
                  {t("fields.unit.label")}
                </FieldLabel>
                <FieldDescription id={unitHintId}>
                  {t("fields.unit.hint")}
                </FieldDescription>
                <Select
                  value={state.unit}
                  onValueChange={(next) => {
                    if (!next || next === state.unit) return;
                    if (isCooperDistanceUnit(next)) {
                      handleUnitChange(next);
                    }
                  }}
                >
                  <SelectTrigger
                    id={unitId}
                    className="w-full"
                    aria-describedby={unitHintId}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COOPER_DISTANCE_UNITS.map((unit) => (
                      <SelectItem key={unit} value={unit} data-value={unit}>
                        {t(`units.${unit}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {renderSexAndAgeFields("12min")}
            </FieldGroup>

            {result12Min ? (
              <div
                className={styles.resultPanel}
                data-testid="cooper-12min-result"
              >
                <div className={styles.resultHeader}>
                  <div className={styles.resultHeadingGroup}>
                    <h2 className={styles.resultTitle}>
                      {t("mode12Min.panelTitle")}
                    </h2>
                    <p className={styles.resultContext}>
                      {t("mode12Min.context", {
                        sex: t(`sexes.${state.sex}`),
                        age: parsedAge!,
                        bracket: tNorms(
                          `ageGroups.${result12Min.normRow.bracketId}`,
                        ),
                        meters: formatMeters(result12Min.distanceM),
                        laps: result12Min.laps400m.toFixed(1),
                        miles: result12Min.distanceMiles.toFixed(2),
                      })}
                    </p>
                  </div>

                  <span
                    className={styles.ratingBadge}
                    data-testid="cooper-12min-rating-badge"
                  >
                    {t("mode12Min.badgeText", {
                      rating: t(`ratings.${result12Min.rating}`),
                      bracket: tNorms(
                        `ageGroups.${result12Min.normRow.bracketId}`,
                      ),
                      goodRange: formatNormRange(
                        tNorms,
                        result12Min.normRow.goodMin,
                        result12Min.normRow.goodMax,
                      ),
                    })}
                  </span>
                </div>

                <dl className={styles.metricGrid}>
                  <div
                    className={`${styles.metricCard} ${styles.metricCardPrimary}`}
                  >
                    <dt>{t("mode12Min.metrics.vo2Label")}</dt>
                    <dd data-testid="cooper-12min-vo2">
                      {result12Min.vo2Max.toFixed(1)}
                      <span className={styles.metricUnit}>
                        {t("mode12Min.metrics.vo2Unit")}
                      </span>
                    </dd>
                    <span className={styles.metricSub}>
                      {t("mode12Min.metrics.vo2Meta")}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("mode12Min.metrics.ratingLabel")}</dt>
                    <dd data-testid="cooper-12min-rating">
                      {t(`ratings.${result12Min.rating}`)}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("mode12Min.metrics.ratingMeta", {
                        sex: t(`sexes.${state.sex}`),
                        bracket: tNorms(
                          `ageGroups.${result12Min.normRow.bracketId}`,
                        ),
                        goodRange: formatNormRange(
                          tNorms,
                          result12Min.normRow.goodMin,
                          result12Min.normRow.goodMax,
                        ),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("mode12Min.metrics.paceLabel")}</dt>
                    <dd data-testid="cooper-12min-pace">
                      {t("mode12Min.metrics.paceValue", {
                        paceKm: formatCooperPace(result12Min.paceSecPerKm),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("mode12Min.metrics.paceMeta", {
                        paceMi: formatCooperPace(result12Min.paceSecPerMi),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("mode12Min.metrics.masLabel")}</dt>
                    <dd data-testid="cooper-12min-mas">
                      {t("mode12Min.metrics.masValue", {
                        masKmh: result12Min.masKmh.toFixed(1),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("mode12Min.metrics.masMeta", {
                        masMps: result12Min.masMps.toFixed(2),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("mode12Min.metrics.lapLabel")}</dt>
                    <dd data-testid="cooper-12min-lap">
                      {t("mode12Min.metrics.lapValue", {
                        lapPace: formatCooperPace(result12Min.lap400mSec),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("mode12Min.metrics.lapMeta", {
                        laps: result12Min.laps400m.toFixed(1),
                      })}
                    </span>
                  </div>
                </dl>

                {result12Min.vdot != null ? (
                  <div
                    className={styles.equivalentsStrip}
                    data-testid="cooper-12min-equivalents"
                  >
                    <div className={styles.equivalentsHeader}>
                      <span className={styles.equivalentsTitle}>
                        {t("mode12Min.equivalents.title", {
                          vdot: result12Min.vdot.toFixed(1),
                        })}
                      </span>
                      <span className={styles.equivalentsNote}>
                        {t("mode12Min.equivalents.note")}
                      </span>
                    </div>
                    <dl className={styles.equivalentsValues}>
                      <div className={styles.equivalentItem}>
                        <dt>{t("mode12Min.equivalents.label5k")}</dt>
                        <dd data-testid="cooper-12min-eq-5k">
                          {result12Min.equivalent5kSec != null
                            ? formatCooperClock(result12Min.equivalent5kSec)
                            : t("mode12Min.equivalents.unavailable")}
                        </dd>
                      </div>
                      <div className={styles.equivalentItem}>
                        <dt>{t("mode12Min.equivalents.label10k")}</dt>
                        <dd data-testid="cooper-12min-eq-10k">
                          {result12Min.equivalent10kSec != null
                            ? formatCooperClock(result12Min.equivalent10kSec)
                            : t("mode12Min.equivalents.unavailable")}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : null}

                <div className={styles.resultCtas}>
                  <TrackedLink
                    href={result12Min.racePredictorHref}
                    className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
                    data-testid="cooper-12min-predictor-link"
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_12min_cta",
                      href: result12Min.racePredictorHref,
                    }}
                  >
                    {t("mode12Min.ctas.racePredictor")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>

                  <TrackedLink
                    href={result12Min.vdotHref}
                    className={styles.resultCtaLink}
                    data-testid="cooper-12min-vdot-link"
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_12min_cta",
                      href: result12Min.vdotHref,
                    }}
                  >
                    {t("mode12Min.ctas.vdot")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>

                  <TrackedLink
                    href="/vo2-max-calculator"
                    className={styles.resultCtaLink}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_12min_cta",
                      href: "/vo2-max-calculator",
                    }}
                  >
                    {t("mode12Min.ctas.vo2Hub")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>
                </div>
              </div>
            ) : (
              <p
                className={styles.invalidNotice}
                data-testid="cooper-12min-invalid"
              >
                {t("invalidNotice")}
              </p>
            )}
          </div>
        </div>

        {/* Tab 2: Target VO2max -> Required Distance */}
        <div
          role="tabpanel"
          aria-labelledby={tabIds.target}
          hidden={state.mode !== "target"}
        >
          <div className={styles.tabPanelWrapper}>
            <FieldGroup className={styles.inputGridThree}>
              <Field>
                <FieldLabel htmlFor={vo2Id}>
                  {t("fields.targetVo2.label")}
                </FieldLabel>
                <FieldDescription id={vo2HintId}>
                  {t("fields.targetVo2.hint")}
                </FieldDescription>
                <Input
                  id={vo2Id}
                  type="number"
                  inputMode="decimal"
                  min={COOPER_MIN_TARGET_VO2}
                  max={COOPER_MAX_TARGET_VO2}
                  step={0.5}
                  value={state.targetVo2Text}
                  placeholder={t("fields.targetVo2.placeholder")}
                  aria-invalid={showVo2Error ? "true" : "false"}
                  aria-describedby={
                    showVo2Error ? `${vo2HintId} ${vo2ErrorId}` : vo2HintId
                  }
                  onChange={(event) =>
                    patchState(
                      { targetVo2Text: event.target.value },
                      "target-vo2",
                    )
                  }
                  onBlur={() => {
                    committed.commit("target-vo2", state.targetVo2Text);
                    if (targetVo2ErrorText) {
                      setLiveErrorAnnouncement(targetVo2ErrorText);
                    } else {
                      setLiveErrorAnnouncement("");
                      track("tool_completed", { mode: "target" });
                    }
                  }}
                />
                {showVo2Error ? (
                  <p id={vo2ErrorId} className={styles.fieldError}>
                    <span className={styles.errorPrefix}>
                      {t("errorPrefix")}{" "}
                    </span>
                    {targetVo2ErrorText}
                  </p>
                ) : null}
              </Field>

              {renderSexAndAgeFields("target")}
            </FieldGroup>

            {resultTarget ? (
              <div
                className={styles.resultPanel}
                data-testid="cooper-target-result"
              >
                <div className={styles.resultHeader}>
                  <div className={styles.resultHeadingGroup}>
                    <h2 className={styles.resultTitle}>
                      {t("modeTarget.panelTitle")}
                    </h2>
                    <p className={styles.resultContext}>
                      {t("modeTarget.context", {
                        vo2: resultTarget.targetVo2Max.toFixed(1),
                        sex: t(`sexes.${state.sex}`),
                        age: parsedAge!,
                        bracket: tNorms(
                          `ageGroups.${resultTarget.normRow.bracketId}`,
                        ),
                      })}
                    </p>
                  </div>

                  <span
                    className={styles.ratingBadge}
                    data-testid="cooper-target-rating-badge"
                  >
                    {t("modeTarget.badgeText", {
                      rating: t(`ratings.${resultTarget.rating}`),
                      bracket: tNorms(
                        `ageGroups.${resultTarget.normRow.bracketId}`,
                      ),
                    })}
                  </span>
                </div>

                <dl className={styles.metricGrid}>
                  <div
                    className={`${styles.metricCard} ${styles.metricCardPrimary}`}
                  >
                    <dt>{t("modeTarget.metrics.distanceLabel")}</dt>
                    <dd data-testid="cooper-target-distance">
                      {t("modeTarget.metrics.distanceValue", {
                        meters: formatMeters(resultTarget.requiredDistanceM),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeTarget.metrics.distanceMeta", {
                        km: resultTarget.requiredDistanceKm.toFixed(2),
                        miles: resultTarget.requiredDistanceMiles.toFixed(2),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeTarget.metrics.lapsLabel")}</dt>
                    <dd data-testid="cooper-target-laps">
                      {t("modeTarget.metrics.lapsValue", {
                        laps: resultTarget.requiredLaps400m.toFixed(2),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeTarget.metrics.lapsMeta", {
                        lapPace: formatCooperPace(resultTarget.lap400mSec),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeTarget.metrics.paceLabel")}</dt>
                    <dd data-testid="cooper-target-pace">
                      {t("modeTarget.metrics.paceValue", {
                        paceKm: formatCooperPace(resultTarget.paceSecPerKm),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeTarget.metrics.paceMeta", {
                        paceMi: formatCooperPace(resultTarget.paceSecPerMi),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeTarget.metrics.masLabel")}</dt>
                    <dd data-testid="cooper-target-mas">
                      {t("modeTarget.metrics.masValue", {
                        masKmh: resultTarget.masKmh.toFixed(1),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeTarget.metrics.masMeta", {
                        masMps: resultTarget.masMps.toFixed(2),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeTarget.metrics.ratingLabel")}</dt>
                    <dd data-testid="cooper-target-rating">
                      {t(`ratings.${resultTarget.rating}`)}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeTarget.metrics.ratingMeta", {
                        sex: t(`sexes.${state.sex}`),
                        bracket: tNorms(
                          `ageGroups.${resultTarget.normRow.bracketId}`,
                        ),
                      })}
                    </span>
                  </div>
                </dl>

                <div className={styles.resultCtas}>
                  <TrackedLink
                    href={resultTarget.racePredictorHref}
                    className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_target_cta",
                      href: resultTarget.racePredictorHref,
                    }}
                  >
                    {t("modeTarget.ctas.racePredictor")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>

                  <TrackedLink
                    href="/vo2-max-calculator"
                    className={styles.resultCtaLink}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_target_cta",
                      href: "/vo2-max-calculator",
                    }}
                  >
                    {t("modeTarget.ctas.vo2Hub")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>
                </div>
              </div>
            ) : (
              <p
                className={styles.invalidNotice}
                data-testid="cooper-target-invalid"
              >
                {t("invalidNotice")}
              </p>
            )}
          </div>
        </div>

        {/* Tab 3: Cooper 1.5-Mile Run (2,414 m) */}
        <div
          role="tabpanel"
          aria-labelledby={tabIds.mile15}
          hidden={state.mode !== "mile15"}
        >
          <div className={styles.tabPanelWrapper}>
            <FieldGroup className={styles.inputGridThree}>
              <Field>
                <FieldLabel htmlFor={mile15Id}>
                  {t("fields.mile15Time.label")}
                </FieldLabel>
                <FieldDescription id={mile15HintId}>
                  {t("fields.mile15Time.hint")}
                </FieldDescription>
                <Input
                  id={mile15Id}
                  type="text"
                  inputMode="text"
                  value={state.mile15TimeText}
                  placeholder={t("fields.mile15Time.placeholder")}
                  aria-invalid={showMile15Error ? "true" : "false"}
                  aria-describedby={
                    showMile15Error
                      ? `${mile15HintId} ${mile15ErrorId}`
                      : mile15HintId
                  }
                  onChange={(event) =>
                    patchState(
                      { mile15TimeText: event.target.value },
                      "mile15-time",
                    )
                  }
                  onBlur={() => {
                    committed.commit("mile15-time", state.mile15TimeText);
                    if (mile15ErrorText) {
                      setLiveErrorAnnouncement(mile15ErrorText);
                    } else {
                      setLiveErrorAnnouncement("");
                      track("tool_completed", { mode: "mile15" });
                    }
                  }}
                />
                {showMile15Error ? (
                  <p id={mile15ErrorId} className={styles.fieldError}>
                    <span className={styles.errorPrefix}>
                      {t("errorPrefix")}{" "}
                    </span>
                    {mile15ErrorText}
                  </p>
                ) : null}
              </Field>

              {renderSexAndAgeFields("mile15")}
            </FieldGroup>

            {resultMile15 ? (
              <div
                className={styles.resultPanel}
                data-testid="cooper-mile15-result"
              >
                <div className={styles.resultHeader}>
                  <div className={styles.resultHeadingGroup}>
                    <h2 className={styles.resultTitle}>
                      {t("modeMile15.panelTitle")}
                    </h2>
                    <p className={styles.resultContext}>
                      {t("modeMile15.context", {
                        sex: t(`sexes.${state.sex}`),
                        age: parsedAge!,
                        bracket: tNorms(
                          `ageGroups.${resultMile15.normRow.bracketId}`,
                        ),
                        time: formatCooperClock(resultMile15.totalSeconds),
                      })}
                    </p>
                  </div>

                  <span
                    className={styles.ratingBadge}
                    data-testid="cooper-mile15-rating-badge"
                  >
                    {t("modeMile15.badgeText", {
                      rating: t(`ratings.${resultMile15.rating}`),
                      bracket: tNorms(
                        `ageGroups.${resultMile15.normRow.bracketId}`,
                      ),
                    })}
                  </span>
                </div>

                <dl className={styles.metricGrid}>
                  <div
                    className={`${styles.metricCard} ${styles.metricCardPrimary}`}
                  >
                    <dt>{t("modeMile15.metrics.vo2Label")}</dt>
                    <dd data-testid="cooper-mile15-vo2">
                      {resultMile15.vo2Max.toFixed(1)}
                      <span className={styles.metricUnit}>
                        {t("modeMile15.metrics.vo2Unit")}
                      </span>
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeMile15.metrics.vo2Meta")}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeMile15.metrics.ratingLabel")}</dt>
                    <dd data-testid="cooper-mile15-rating">
                      {t(`ratings.${resultMile15.rating}`)}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeMile15.metrics.ratingMeta", {
                        eqMeters: formatMeters(
                          resultMile15.equivalent12MinDistanceM,
                        ),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeMile15.metrics.paceLabel")}</dt>
                    <dd data-testid="cooper-mile15-pace">
                      {t("modeMile15.metrics.paceValue", {
                        paceKm: formatCooperPace(resultMile15.paceSecPerKm),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeMile15.metrics.paceMeta", {
                        paceMi: formatCooperPace(resultMile15.paceSecPerMi),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeMile15.metrics.masLabel")}</dt>
                    <dd data-testid="cooper-mile15-mas">
                      {t("modeMile15.metrics.masValue", {
                        masKmh: resultMile15.masKmh.toFixed(1),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeMile15.metrics.masMeta", {
                        masMps: resultMile15.masMps.toFixed(2),
                      })}
                    </span>
                  </div>

                  <div className={styles.metricCard}>
                    <dt>{t("modeMile15.metrics.lapLabel")}</dt>
                    <dd data-testid="cooper-mile15-lap">
                      {t("modeMile15.metrics.lapValue", {
                        lapPace: formatCooperPace(resultMile15.lap400mSec),
                      })}
                    </dd>
                    <span className={styles.metricSub}>
                      {t("modeMile15.metrics.lapMeta")}
                    </span>
                  </div>
                </dl>

                {resultMile15.vdot != null ? (
                  <div className={styles.equivalentsStrip}>
                    <div className={styles.equivalentsHeader}>
                      <span className={styles.equivalentsTitle}>
                        {t("modeMile15.equivalents.title", {
                          vdot: resultMile15.vdot.toFixed(1),
                        })}
                      </span>
                    </div>
                    <dl className={styles.equivalentsValues}>
                      <div className={styles.equivalentItem}>
                        <dt>{t("modeMile15.equivalents.label5k")}</dt>
                        <dd>
                          {resultMile15.equivalent5kSec != null
                            ? formatCooperClock(resultMile15.equivalent5kSec)
                            : t("modeMile15.equivalents.unavailable")}
                        </dd>
                      </div>
                      <div className={styles.equivalentItem}>
                        <dt>{t("modeMile15.equivalents.label10k")}</dt>
                        <dd>
                          {resultMile15.equivalent10kSec != null
                            ? formatCooperClock(resultMile15.equivalent10kSec)
                            : t("modeMile15.equivalents.unavailable")}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : null}

                <div className={styles.resultCtas}>
                  <TrackedLink
                    href={resultMile15.racePredictorHref}
                    className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_mile15_cta",
                      href: resultMile15.racePredictorHref,
                    }}
                  >
                    {t("modeMile15.ctas.racePredictor")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>

                  <TrackedLink
                    href={resultMile15.vdotHref}
                    className={styles.resultCtaLink}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_mile15_cta",
                      href: resultMile15.vdotHref,
                    }}
                  >
                    {t("modeMile15.ctas.vdot")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>

                  <TrackedLink
                    href="/vo2-max-calculator"
                    className={styles.resultCtaLink}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      tool_id: TOOL_ID,
                      location: "cooper_mile15_cta",
                      href: "/vo2-max-calculator",
                    }}
                  >
                    {t("modeMile15.ctas.vo2Hub")}
                    <span aria-hidden="true">→</span>
                  </TrackedLink>
                </div>
              </div>
            ) : (
              <p
                className={styles.invalidNotice}
                data-testid="cooper-mile15-invalid"
              >
                {t("invalidNotice")}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* SSR Standards Tables with live active age/sex highlighting */}
      <section id="standards" className={styles.section}>
        <div className={styles.sectionHeading}>
          <h2 id="standards-heading" className={styles.sectionTitle}>
            {tNorms("title")}
          </h2>
          <div className={styles.actions}>
            <TrackedLink
              className={styles.textLink}
              href={COOPER_TEST_CHART_IMAGE}
              download
              eventName="tool_exported"
              eventProperties={{
                tool_id: TOOL_ID,
                output_format: "png",
              }}
            >
              {tNorms("downloadPng")}
            </TrackedLink>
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
          </div>
        </div>

        <p className={styles.sectionIntro}>{tNorms("intro")}</p>

        {renderNormsTable(
          "male",
          COOPER_AGE_NORMS.male,
          "male-norms-heading",
          tNorms("maleTitle"),
          tNorms("maleCaption"),
          "cooper-male-norms-table",
        )}

        {renderNormsTable(
          "female",
          COOPER_AGE_NORMS.female,
          "female-norms-heading",
          tNorms("femaleTitle"),
          tNorms("femaleCaption"),
          "cooper-female-norms-table",
        )}

        <div className={styles.tableBlock}>
          <h3 id="experienced-norms-heading" className={styles.subSectionTitle}>
            {tNorms("experiencedTitle")}
          </h3>
          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="experienced-norms-heading"
          >
            <table
              className={styles.table}
              data-testid="cooper-experienced-norms-table"
            >
              <caption className="sr-only">
                {tNorms("experiencedCaption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tNorms("columns.sex")}</th>
                  <th scope="col">{tNorms("columns.veryPoor")}</th>
                  <th scope="col">{tNorms("columns.poor")}</th>
                  <th scope="col">{tNorms("columns.fair")}</th>
                  <th scope="col">{tNorms("columns.good")}</th>
                  <th scope="col">{tNorms("columns.excellent")}</th>
                </tr>
              </thead>
              <tbody>
                {COOPER_EXPERIENCED_NORMS.map((row) => (
                  <tr
                    key={`exp-${row.sex}`}
                    data-experienced-row={row.sex}
                    data-highlight={state.sex === row.sex ? "true" : undefined}
                  >
                    <th scope="row">{tNorms(`experiencedLabels.${row.sex}`)}</th>
                    <td>
                      {tNorms("rangeUnder", { min: formatMeters(row.poorMin) })}
                    </td>
                    <td>
                      {formatNormRange(tNorms, row.poorMin, row.fairMin - 1)}
                    </td>
                    <td>
                      {formatNormRange(tNorms, row.fairMin, row.goodMin - 1)}
                    </td>
                    <td>
                      {formatNormRange(tNorms, row.goodMin, row.goodMax)}
                    </td>
                    <td>
                      {tNorms("rangeOver", { max: formatMeters(row.goodMax) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className={styles.note}>
          {tNorms("note")}
          <Link href="/vo2-max-calculator" className={styles.inlineLink}>
            {tNorms("vo2HubLink")}
          </Link>
          {tNorms("noteAfter")}
        </p>

        <figure className={styles.chartFigure}>
          <Image
            src={COOPER_TEST_CHART_IMAGE}
            width={1200}
            height={900}
            loading="lazy"
            sizes="(max-width: 820px) 100vw, 780px"
            alt={tNorms("chartAlt")}
            className={styles.chartImage}
          />
          <figcaption className={styles.chartCaption}>
            {tNorms("chartCaption")}
          </figcaption>
        </figure>
      </section>
    </div>
  );
}
