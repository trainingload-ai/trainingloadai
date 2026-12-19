"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  ROWING_DEFAULTS,
  ROWING_LIMITS,
  ROWING_QUICK_DURATION_MINUTES,
  buildRowingReferenceRows,
  calculateRowingCalories,
  convertWeightValue,
  formatRowingDuration,
  formatRowingSplit,
  parseRowingDurationSeconds,
  parseRowingPositiveNumber,
  parseRowingSplitSeconds,
  type RowingInputMode,
  type RowingValidationErrorCode,
  type RowingWeightUnit,
} from "@/lib/rowing-calories";
import styles from "./rowing-calorie-calculator.module.css";

const WEIGHT_UNIT_STORAGE_KEY = "tl_rowing_weight_unit";
const referenceRows = buildRowingReferenceRows();

function mapSplitError(
  code: RowingValidationErrorCode,
  t: ReturnType<typeof useTranslations>,
): string {
  if (code === "empty") return t("errors.splitEmpty");
  if (code === "invalid_seconds") return t("errors.splitInvalidSeconds");
  if (code === "non_positive") return t("errors.splitNonPositive");
  if (code === "out_of_range") return t("errors.splitOutOfRange");
  return t("errors.splitInvalidFormat");
}

function mapDurationError(
  code: RowingValidationErrorCode,
  t: ReturnType<typeof useTranslations>,
): string {
  if (code === "empty") return t("errors.durationEmpty");
  if (code === "invalid_seconds") return t("errors.durationInvalidSeconds");
  if (code === "non_positive") return t("errors.durationNonPositive");
  if (code === "out_of_range") return t("errors.durationOutOfRange");
  return t("errors.durationInvalidFormat");
}

export function RowingCalorieCalculatorClient() {
  const t = useTranslations("rowingCalorieCalculator.client");

  const splitId = useId();
  const wattsId = useId();
  const monitorId = useId();
  const durationId = useId();
  const weightId = useId();
  const chartHeadingId = useId();

  const [mode, setMode] = useState<RowingInputMode>(ROWING_DEFAULTS.mode);
  const [splitText, setSplitText] = useState<string>(ROWING_DEFAULTS.splitText);
  const [wattsText, setWattsText] = useState<string>(ROWING_DEFAULTS.wattsText);
  const [monitorCalPerHrText, setMonitorCalPerHrText] = useState<string>(
    ROWING_DEFAULTS.monitorCalPerHrText,
  );
  const [durationText, setDurationText] = useState<string>(
    ROWING_DEFAULTS.durationText,
  );
  const [weightUnit, setWeightUnit] = useState<RowingWeightUnit>(
    ROWING_DEFAULTS.weightUnit,
  );
  const [weightText, setWeightText] = useState<string>(
    ROWING_DEFAULTS.weightKgText,
  );

  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [statusMessage, setStatusMessage] = useState("");
  const lastStatusRef = useRef("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workbenchRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(WEIGHT_UNIT_STORAGE_KEY);
      if (saved === "lb") {
        /* eslint-disable react-hooks/set-state-in-effect -- restore local unit preference after SSR */
        setWeightUnit("lb");
        setWeightText(ROWING_DEFAULTS.weightLbText);
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const parsedDuration = useMemo(
    () => parseRowingDurationSeconds(durationText),
    [durationText],
  );
  const parsedSplit = useMemo(
    () => parseRowingSplitSeconds(splitText),
    [splitText],
  );
  const parsedWatts = useMemo(
    () => parseRowingPositiveNumber(wattsText, ROWING_LIMITS.watts),
    [wattsText],
  );
  const parsedMonitor = useMemo(
    () =>
      parseRowingPositiveNumber(
        monitorCalPerHrText,
        ROWING_LIMITS.monitorCalPerHr,
      ),
    [monitorCalPerHrText],
  );

  const parsedWeight = useMemo(() => {
    const trimmed = weightText.trim();
    if (!trimmed) return { ok: true as const, value: null };
    const limits =
      weightUnit === "kg" ? ROWING_LIMITS.weightKg : ROWING_LIMITS.weightLb;
    return parseRowingPositiveNumber(trimmed, limits);
  }, [weightText, weightUnit]);

  const primaryError = useMemo(() => {
    if (mode === "split") {
      return parsedSplit.ok ? null : mapSplitError(parsedSplit.code, t);
    }
    if (mode === "watts") {
      if (parsedWatts.ok) return null;
      return parsedWatts.code === "empty"
        ? t("errors.wattsEmpty")
        : t("errors.wattsInvalid");
    }
    if (parsedMonitor.ok) return null;
    return parsedMonitor.code === "empty"
      ? t("errors.monitorEmpty")
      : t("errors.monitorInvalid");
  }, [mode, parsedSplit, parsedWatts, parsedMonitor, t]);

  const durationError = parsedDuration.ok
    ? null
    : mapDurationError(parsedDuration.code, t);

  const weightError = parsedWeight.ok
    ? null
    : weightUnit === "kg"
      ? t("errors.weightInvalidKg")
      : t("errors.weightInvalidLb");

  const result = useMemo(() => {
    if (!parsedDuration.ok || !parsedWeight.ok) return null;
    const weight = parsedWeight.value;
    if (mode === "split") {
      if (!parsedSplit.ok) return null;
      return calculateRowingCalories({
        mode: "split",
        splitSecPer500m: parsedSplit.value,
        durationSec: parsedDuration.value,
        weight,
        weightUnit,
      });
    }
    if (mode === "watts") {
      if (!parsedWatts.ok) return null;
      return calculateRowingCalories({
        mode: "watts",
        avgWatts: parsedWatts.value,
        durationSec: parsedDuration.value,
        weight,
        weightUnit,
      });
    }
    if (!parsedMonitor.ok) return null;
    return calculateRowingCalories({
      mode: "monitor",
      monitorCalPerHr: parsedMonitor.value,
      durationSec: parsedDuration.value,
      weight,
      weightUnit,
    });
  }, [
    mode,
    parsedSplit,
    parsedWatts,
    parsedMonitor,
    parsedDuration,
    parsedWeight,
    weightUnit,
  ]);

  function handleWeightUnitChange(nextUnit: RowingWeightUnit) {
    if (nextUnit === weightUnit) return;
    if (weightText.trim()) {
      const numeric = Number(weightText.trim());
      if (Number.isFinite(numeric) && numeric > 0) {
        setWeightText(String(convertWeightValue(numeric, weightUnit, nextUnit)));
      }
    }
    setWeightUnit(nextUnit);
    try {
      window.localStorage.setItem(WEIGHT_UNIT_STORAGE_KEY, nextUnit);
    } catch {
      // Ignore storage failures.
    }
  }

  function handleLoadSplitRow(splitSec: number) {
    setMode("split");
    setSplitText(formatRowingSplit(splitSec));
    if (typeof workbenchRef.current?.scrollIntoView === "function") {
      workbenchRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }

  async function handleCopySummary() {
    if (!result) return;
    const durationFormatted = formatRowingDuration(result.durationSec);
    const monitorKcal = Math.round(result.monitorKcal);
    const monitorRate = Math.round(result.monitorCalPerHr);
    const watts = Math.round(result.avgWatts);
    const split =
      result.equivalentSplitSec != null
        ? formatRowingSplit(result.equivalentSplitSec)
        : t("results.metrics.splitUnavailable");

    const text =
      result.personalKcal != null && result.personalCalPerHr != null
        ? t("results.summaryTemplateWithWeight", {
            duration: durationFormatted,
            personalKcal: Math.round(result.personalKcal),
            personalRate: Math.round(result.personalCalPerHr),
            monitorKcal,
            monitorRate,
            watts,
            split,
          })
        : t("results.summaryTemplateMonitorOnly", {
            duration: durationFormatted,
            monitorKcal,
            monitorRate,
            watts,
            split,
          });

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopyState(ok ? "copied" : "failed");
    let nextMessage = ok ? t("results.copiedSummary") : t("results.copyFailed");
    if (nextMessage === lastStatusRef.current) {
      nextMessage += "\u00A0";
    }
    lastStatusRef.current = nextMessage;
    setStatusMessage(nextMessage);

    copyTimerRef.current = setTimeout(() => {
      setCopyState("idle");
      setStatusMessage("");
    }, 2200);
  }

  const activeDurationMinutes =
    parsedDuration.ok && parsedDuration.value % 60 === 0
      ? parsedDuration.value / 60
      : null;

  const monitorKcalRounded = result ? Math.round(result.monitorKcal) : null;
  const monitorRateRounded = result
    ? Math.round(result.monitorCalPerHr)
    : null;
  const personalKcalRounded =
    result?.personalKcal != null ? Math.round(result.personalKcal) : null;
  const personalRateRounded =
    result?.personalCalPerHr != null
      ? Math.round(result.personalCalPerHr)
      : null;

  const signedDiff =
    result?.diffKcal != null
      ? `${result.diffKcal > 0 ? "+" : ""}${result.diffKcal}`
      : null;

  const activeSplitSec =
    mode === "split" && parsedSplit.ok ? Math.round(parsedSplit.value) : null;

  return (
    <>
      <section
        id="calculator"
        ref={workbenchRef}
        aria-label={t("workbenchAria")}
        className={styles.workbench}
      >
        <div className={styles.inputPanel}>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t("modeLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("modeLabel")}
              className={styles.segmentedGroup}
            >
              {(["split", "watts", "monitor"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={mode === option}
                  className={styles.segmentedButton}
                  onClick={() => setMode(option)}
                >
                  {t(`modes.${option}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <div className={styles.fieldGrid}>
            {mode === "split" ? (
              <div className={styles.field}>
                <label htmlFor={splitId} className={styles.fieldLabel}>
                  <span>{t("fields.splitLabel")}</span>
                  <span className={styles.fieldMeta}>
                    {t("fields.splitFormat")}
                  </span>
                </label>
                <div className={styles.inputWrap}>
                  <input
                    id={splitId}
                    name="split500m"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={splitText}
                    onChange={(e) => setSplitText(e.target.value)}
                    placeholder={t("fields.splitPlaceholder")}
                    aria-invalid={primaryError ? "true" : undefined}
                    aria-describedby={
                      primaryError ? `${splitId}-error` : undefined
                    }
                    className={styles.input}
                  />
                </div>
                {primaryError ? (
                  <p
                    id={`${splitId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {primaryError}
                  </p>
                ) : null}
              </div>
            ) : null}

            {mode === "watts" ? (
              <div className={styles.field}>
                <label htmlFor={wattsId} className={styles.fieldLabel}>
                  <span>{t("fields.wattsLabel")}</span>
                  <span className={styles.fieldMeta}>
                    {t("fields.wattsUnit")}
                  </span>
                </label>
                <div className={styles.inputWrap}>
                  <input
                    id={wattsId}
                    name="avgWatts"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={wattsText}
                    onChange={(e) => setWattsText(e.target.value)}
                    placeholder={t("fields.wattsPlaceholder")}
                    aria-invalid={primaryError ? "true" : undefined}
                    aria-describedby={
                      primaryError ? `${wattsId}-error` : undefined
                    }
                    className={`${styles.input} ${styles.inputWithSuffix}`}
                  />
                  <span className={styles.inputSuffix} aria-hidden="true">
                    {t("fields.wattsUnit")}
                  </span>
                </div>
                {primaryError ? (
                  <p
                    id={`${wattsId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {primaryError}
                  </p>
                ) : null}
              </div>
            ) : null}

            {mode === "monitor" ? (
              <div className={styles.field}>
                <label htmlFor={monitorId} className={styles.fieldLabel}>
                  <span>{t("fields.monitorLabel")}</span>
                  <span className={styles.fieldMeta}>
                    {t("fields.monitorUnit")}
                  </span>
                </label>
                <div className={styles.inputWrap}>
                  <input
                    id={monitorId}
                    name="monitorCalPerHr"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={monitorCalPerHrText}
                    onChange={(e) => setMonitorCalPerHrText(e.target.value)}
                    placeholder={t("fields.monitorPlaceholder")}
                    aria-invalid={primaryError ? "true" : undefined}
                    aria-describedby={
                      primaryError
                        ? `${monitorId}-hint ${monitorId}-error`
                        : `${monitorId}-hint`
                    }
                    className={`${styles.input} ${styles.inputWithSuffix}`}
                  />
                  <span className={styles.inputSuffix} aria-hidden="true">
                    {t("fields.monitorUnit")}
                  </span>
                </div>
                <p id={`${monitorId}-hint`} className={styles.fieldHint}>
                  {t("fields.monitorHint")}
                </p>
                {primaryError ? (
                  <p
                    id={`${monitorId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {primaryError}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className={styles.twoColFields}>
              <div className={styles.field}>
                <label htmlFor={durationId} className={styles.fieldLabel}>
                  <span>{t("fields.durationLabel")}</span>
                  <span className={styles.fieldMeta}>
                    {t("fields.durationFormat")}
                  </span>
                </label>
                <input
                  id={durationId}
                  name="duration"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  spellCheck={false}
                  value={durationText}
                  onChange={(e) => setDurationText(e.target.value)}
                  placeholder={t("fields.durationPlaceholder")}
                  aria-invalid={durationError ? "true" : undefined}
                  aria-describedby={
                    durationError ? `${durationId}-error` : undefined
                  }
                  className={styles.input}
                />
                <div
                  className={styles.pillRow}
                  role="group"
                  aria-label={t("fields.quickDurationsAria")}
                >
                  {ROWING_QUICK_DURATION_MINUTES.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      className={styles.presetPill}
                      aria-pressed={activeDurationMinutes === mins}
                      onClick={() => setDurationText(`${mins}:00`)}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
                {durationError ? (
                  <p
                    id={`${durationId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {durationError}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <div className={styles.fieldLabel}>
                  <label htmlFor={weightId}>
                    {t("fields.weightLabel")}{" "}
                    <span className={styles.fieldMeta}>
                      ({t("fields.weightOptional")})
                    </span>
                  </label>
                  <div
                    role="radiogroup"
                    aria-label={t("fields.weightUnitAria")}
                    className={styles.unitToggleGroup}
                  >
                    {(["kg", "lb"] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        role="radio"
                        aria-checked={weightUnit === unit}
                        className={styles.unitToggleBtn}
                        onClick={() => handleWeightUnitChange(unit)}
                      >
                        {unit === "kg"
                          ? t("fields.unitKg")
                          : t("fields.unitLb")}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.inputWrap}>
                  <input
                    id={weightId}
                    name="bodyWeight"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={weightText}
                    onChange={(e) => setWeightText(e.target.value)}
                    placeholder={
                      weightUnit === "kg"
                        ? t("fields.weightPlaceholderKg")
                        : t("fields.weightPlaceholderLb")
                    }
                    aria-invalid={weightError ? "true" : undefined}
                    aria-describedby={
                      weightError
                        ? `${weightId}-privacy ${weightId}-error`
                        : `${weightId}-privacy`
                    }
                    className={`${styles.input} ${styles.inputWithSuffix}`}
                  />
                  <span className={styles.inputSuffix} aria-hidden="true">
                    {weightUnit === "kg"
                      ? t("fields.unitKg")
                      : t("fields.unitLb")}
                  </span>
                </div>
                <p id={`${weightId}-privacy`} className={styles.fieldHint}>
                  {t("fields.privacyNote")}
                </p>
                {weightError ? (
                  <p
                    id={`${weightId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {weightError}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <div
          className={styles.resultPanel}
          aria-label={t("results.regionAria")}
        >
          <div className={styles.dualFocusGrid}>
            <div className={styles.primaryStatCard}>
              <span className={styles.statLabel}>
                {t("results.personalLabel")}
              </span>
              {personalKcalRounded != null && personalRateRounded != null ? (
                <>
                  <div className={styles.statValue} data-testid="personal-kcal">
                    {personalKcalRounded.toLocaleString("en-US")}
                    <span className={styles.statUnit}>
                      {t("results.kcalUnit")}
                    </span>
                  </div>
                  <span className={styles.statSub}>
                    {t("results.perHourTemplate", {
                      rate: personalRateRounded.toLocaleString("en-US"),
                    })}
                  </span>
                </>
              ) : (
                <>
                  <p className={styles.emptyWeightTitle}>
                    {t("results.personalEmptyTitle")}
                  </p>
                  <p className={styles.emptyWeightBody}>
                    {t("results.personalEmptyBody")}
                  </p>
                </>
              )}
            </div>

            <div className={styles.secondaryStatCard}>
              <span className={styles.statLabel}>
                {t("results.monitorLabel")}
              </span>
              <div className={styles.statValue} data-testid="monitor-kcal">
                {monitorKcalRounded != null
                  ? monitorKcalRounded.toLocaleString("en-US")
                  : "—"}
                {monitorKcalRounded != null ? (
                  <span className={styles.statUnit}>
                    {t("results.kcalUnit")}
                  </span>
                ) : null}
              </div>
              <span className={styles.statSub}>
                {monitorRateRounded != null
                  ? t("results.monitorPerHourTemplate", {
                      rate: monitorRateRounded.toLocaleString("en-US"),
                    })
                  : "—"}
              </span>
            </div>
          </div>

          <div className={styles.microBar}>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {t("results.metrics.avgWatts")}
              </span>
              <span className={styles.microValue}>
                {result
                  ? t("results.metrics.wattsValue", {
                      watts: Math.round(result.avgWatts),
                    })
                  : "—"}
              </span>
            </div>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {t("results.metrics.split500m")}
              </span>
              <span className={styles.microValue}>
                {result?.equivalentSplitSec != null
                  ? formatRowingSplit(result.equivalentSplitSec)
                  : t("results.metrics.splitUnavailable")}
              </span>
            </div>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {t("results.metrics.difference")}
              </span>
              <span className={styles.microValue}>
                {signedDiff != null
                  ? t("results.metrics.diffValue", { signed: signedDiff })
                  : t("results.metrics.diffUnavailable")}
              </span>
            </div>
          </div>

          <div className={styles.actionRow}>
            <button
              type="button"
              className={styles.primaryActionBtn}
              onClick={handleCopySummary}
              data-copied={copyState === "copied" ? "" : undefined}
              data-failed={copyState === "failed" ? "" : undefined}
            >
              {copyState === "copied" ? (
                <Check className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="size-4 shrink-0" aria-hidden="true" />
              )}
              <span>{t("results.copySummary")}</span>
            </button>
            <span
              role="status"
              className={`${styles.copyStatus} ${
                statusMessage ? "" : styles.copyStatusEmpty
              }`}
            >
              {statusMessage}
            </span>
          </div>

          <p className={styles.loadBridge}>
            {t("results.loadBridgeBefore")}
            <Link href="/rpe-scale">{t("results.loadBridgeRpe")}</Link>
            {t("results.loadBridgeOr")}
            <Link href="/training-load-calculator">
              {t("results.loadBridgeLoad")}
            </Link>
            {t("results.loadBridgeAfter")}
          </p>
        </div>
      </section>

      <section id="split-reference" className={styles.section}>
        <h2 id={chartHeadingId} className={styles.sectionTitle}>
          {t("chart.title")}
        </h2>
        <p className={styles.sectionLead}>{t("chart.lead")}</p>

        <div
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-labelledby={chartHeadingId}
        >
          <table className={styles.table}>
            <caption className="sr-only">{t("chart.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("chart.colSplit")}</th>
                <th scope="col">{t("chart.colWatts")}</th>
                <th scope="col">{t("chart.colCalHr")}</th>
                <th scope="col">{t("chart.col20Min")}</th>
                <th scope="col">{t("chart.col30Min")}</th>
              </tr>
            </thead>
            <tbody>
              {referenceRows.map((row) => {
                const isSelected = activeSplitSec === row.splitSec;
                return (
                  <tr
                    key={row.splitShort}
                    data-split-row={row.splitShort}
                    data-highlight={isSelected ? "true" : undefined}
                    className={styles.clickableRow}
                    onClick={() => handleLoadSplitRow(row.splitSec)}
                  >
                    <th scope="row">
                      <button
                        type="button"
                        className={styles.rowFillBtn}
                        aria-label={t("chart.loadRowAria", {
                          split: row.splitShort,
                        })}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleLoadSplitRow(row.splitSec);
                        }}
                      >
                        {row.splitShort} / 500m
                      </button>
                    </th>
                    <td>
                      {t("chart.wattsCell", {
                        watts: Math.round(row.avgWatts),
                      })}
                    </td>
                    <td>
                      {t("chart.calHrCell", {
                        calHr: Math.round(row.monitorCalPerHr).toLocaleString(
                          "en-US",
                        ),
                      })}
                    </td>
                    <td>
                      {t("chart.kcalCell", {
                        kcal: Math.round(row.kcal20Min).toLocaleString("en-US"),
                      })}
                    </td>
                    <td>
                      {t("chart.kcalCell", {
                        kcal: Math.round(row.kcal30Min).toLocaleString("en-US"),
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
