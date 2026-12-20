"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  HIKING_DEFAULTS,
  HIKING_LIMITS,
  HIKING_QUICK_DURATION_MINUTES,
  HIKING_TERRAIN_OPTIONS,
  buildHikingReferenceRows,
  calculateHikingCalories,
  computeGradeFromElevation,
  convertHikingDistance,
  convertHikingElevation,
  convertHikingWeight,
  distanceToKm,
  elevationToMeters,
  parseHikingNumber,
  weightToKg,
  type HikingDistanceUnit,
  type HikingElevationUnit,
  type HikingGradeInputMode,
  type HikingReferenceRow,
  type HikingTerrainId,
  type HikingWeightUnit,
} from "@/lib/hiking-calories";
import styles from "./hiking-calorie-calculator.module.css";

const referenceRows = buildHikingReferenceRows();

export function HikingCalorieCalculatorClient() {
  const t = useTranslations("hikingCalorieCalculator.client");

  const bodyWeightId = useId();
  const packWeightId = useId();
  const speedId = useId();
  const gradeId = useId();
  const distanceId = useId();
  const elevationId = useId();
  const durationId = useId();
  const chartHeadingId = useId();

  const [weightUnit, setWeightUnit] = useState<HikingWeightUnit>(
    HIKING_DEFAULTS.weightUnit,
  );
  const [distanceUnit, setDistanceUnit] = useState<HikingDistanceUnit>(
    HIKING_DEFAULTS.distanceUnit,
  );
  const [elevationUnit, setElevationUnit] = useState<HikingElevationUnit>(
    HIKING_DEFAULTS.elevationUnit,
  );
  const [gradeMode, setGradeMode] = useState<HikingGradeInputMode>(
    HIKING_DEFAULTS.gradeMode,
  );

  const [bodyWeightText, setBodyWeightText] = useState<string>(
    HIKING_DEFAULTS.bodyWeightKgText,
  );
  const [packWeightText, setPackWeightText] = useState<string>(
    HIKING_DEFAULTS.packWeightKgText,
  );
  const [speedText, setSpeedText] = useState<string>(
    HIKING_DEFAULTS.speedKmhText,
  );
  const [gradeText, setGradeText] = useState<string>(
    HIKING_DEFAULTS.gradePctText,
  );
  const [distanceText, setDistanceText] = useState<string>(
    HIKING_DEFAULTS.distanceKmText,
  );
  const [elevationText, setElevationText] = useState<string>(
    HIKING_DEFAULTS.elevationGainMText,
  );
  const [terrainId, setTerrainId] = useState<HikingTerrainId>(
    HIKING_DEFAULTS.terrainId,
  );
  const [durationText, setDurationText] = useState<string>(
    HIKING_DEFAULTS.durationMinutesText,
  );

  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [statusMessage, setStatusMessage] = useState("");
  const lastStatusRef = useRef("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workbenchRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const parsedBodyWeight = useMemo(
    () =>
      parseHikingNumber(
        bodyWeightText,
        weightUnit === "kg"
          ? HIKING_LIMITS.bodyWeightKg
          : HIKING_LIMITS.bodyWeightLb,
      ),
    [bodyWeightText, weightUnit],
  );

  const parsedPackWeight = useMemo(
    () =>
      parseHikingNumber(
        packWeightText,
        weightUnit === "kg"
          ? HIKING_LIMITS.packWeightKg
          : HIKING_LIMITS.packWeightLb,
      ),
    [packWeightText, weightUnit],
  );

  const parsedDuration = useMemo(
    () => parseHikingNumber(durationText, HIKING_LIMITS.durationMinutes),
    [durationText],
  );

  const parsedSpeed = useMemo(
    () =>
      parseHikingNumber(
        speedText,
        distanceUnit === "km"
          ? HIKING_LIMITS.speedKmh
          : HIKING_LIMITS.speedMph,
      ),
    [speedText, distanceUnit],
  );

  const parsedGrade = useMemo(
    () => parseHikingNumber(gradeText, HIKING_LIMITS.gradePct, true),
    [gradeText],
  );

  const parsedDistance = useMemo(
    () =>
      parseHikingNumber(
        distanceText,
        distanceUnit === "km"
          ? HIKING_LIMITS.distanceKm
          : HIKING_LIMITS.distanceMi,
      ),
    [distanceText, distanceUnit],
  );

  const parsedElevation = useMemo(
    () =>
      parseHikingNumber(
        elevationText,
        elevationUnit === "m"
          ? HIKING_LIMITS.elevationGainM
          : HIKING_LIMITS.elevationGainFt,
        true,
      ),
    [elevationText, elevationUnit],
  );

  const bodyWeightError = parsedBodyWeight.ok
    ? null
    : weightUnit === "kg"
      ? t("errors.bodyWeightKg")
      : t("errors.bodyWeightLb");

  const packWeightError = parsedPackWeight.ok
    ? null
    : weightUnit === "kg"
      ? t("errors.packWeightKg")
      : t("errors.packWeightLb");

  const durationError = parsedDuration.ok ? null : t("errors.duration");

  const speedError =
    gradeMode === "grade" && !parsedSpeed.ok
      ? distanceUnit === "km"
        ? t("errors.speedKmh")
        : t("errors.speedMph")
      : null;

  const gradeError =
    gradeMode === "grade" && !parsedGrade.ok ? t("errors.grade") : null;

  const distanceError =
    gradeMode === "elevation" && !parsedDistance.ok
      ? distanceUnit === "km"
        ? t("errors.distanceKm")
        : t("errors.distanceMi")
      : null;

  const elevationError =
    gradeMode === "elevation" && !parsedElevation.ok
      ? elevationUnit === "m"
        ? t("errors.elevationM")
        : t("errors.elevationFt")
      : null;

  const derivedElevationMetrics = useMemo(() => {
    if (
      gradeMode !== "elevation" ||
      !parsedDistance.ok ||
      !parsedElevation.ok ||
      !parsedDuration.ok
    ) {
      return null;
    }
    const distKm = distanceToKm(parsedDistance.value, distanceUnit);
    const elevM = elevationToMeters(parsedElevation.value, elevationUnit);
    const derivedSpeedKmh = distKm / (parsedDuration.value / 60);
    const derivedGradePct = computeGradeFromElevation(distKm, elevM);
    const speedOutOfRange =
      derivedSpeedKmh < HIKING_LIMITS.speedKmh.min ||
      derivedSpeedKmh > HIKING_LIMITS.speedKmh.max;
    return {
      distKm,
      elevM,
      derivedSpeedKmh,
      derivedGradePct,
      speedOutOfRange,
    };
  }, [
    gradeMode,
    parsedDistance,
    parsedElevation,
    parsedDuration,
    distanceUnit,
    elevationUnit,
  ]);

  const derivedSpeedError = derivedElevationMetrics?.speedOutOfRange
    ? t("errors.derivedSpeed")
    : null;

  const result = useMemo(() => {
    if (!parsedBodyWeight.ok || !parsedPackWeight.ok || !parsedDuration.ok) {
      return null;
    }
    const bodyWeightKg = weightToKg(parsedBodyWeight.value, weightUnit);
    const packWeightKg = weightToKg(parsedPackWeight.value, weightUnit);

    if (gradeMode === "grade") {
      if (!parsedSpeed.ok || !parsedGrade.ok) return null;
      const speedKmh = distanceToKm(parsedSpeed.value, distanceUnit);
      return calculateHikingCalories({
        bodyWeightKg,
        packWeightKg,
        speedKmh,
        gradePct: parsedGrade.value,
        terrainId,
        durationMinutes: parsedDuration.value,
      });
    }

    if (!derivedElevationMetrics || derivedElevationMetrics.speedOutOfRange) {
      return null;
    }

    return calculateHikingCalories({
      bodyWeightKg,
      packWeightKg,
      speedKmh: derivedElevationMetrics.derivedSpeedKmh,
      gradePct: derivedElevationMetrics.derivedGradePct,
      terrainId,
      durationMinutes: parsedDuration.value,
      elevationGainM: derivedElevationMetrics.elevM,
    });
  }, [
    parsedBodyWeight,
    parsedPackWeight,
    parsedDuration,
    parsedSpeed,
    parsedGrade,
    gradeMode,
    weightUnit,
    distanceUnit,
    terrainId,
    derivedElevationMetrics,
  ]);

  function handleWeightUnitChange(nextUnit: HikingWeightUnit) {
    if (nextUnit === weightUnit) return;
    const bwNum = Number(bodyWeightText.trim());
    if (Number.isFinite(bwNum) && bwNum > 0) {
      setBodyWeightText(
        String(convertHikingWeight(bwNum, weightUnit, nextUnit)),
      );
    }
    const pwNum = Number(packWeightText.trim());
    if (Number.isFinite(pwNum) && pwNum >= 0) {
      setPackWeightText(
        String(convertHikingWeight(pwNum, weightUnit, nextUnit)),
      );
    }
    setWeightUnit(nextUnit);
  }

  function handleDistanceUnitChange(nextUnit: HikingDistanceUnit) {
    if (nextUnit === distanceUnit) return;
    const speedNum = Number(speedText.trim());
    if (Number.isFinite(speedNum) && speedNum > 0) {
      setSpeedText(
        String(convertHikingDistance(speedNum, distanceUnit, nextUnit)),
      );
    }
    const distNum = Number(distanceText.trim());
    if (Number.isFinite(distNum) && distNum > 0) {
      setDistanceText(
        String(convertHikingDistance(distNum, distanceUnit, nextUnit)),
      );
    }
    setDistanceUnit(nextUnit);
  }

  function handleElevationUnitChange(nextUnit: HikingElevationUnit) {
    if (nextUnit === elevationUnit) return;
    const elevNum = Number(elevationText.trim());
    if (Number.isFinite(elevNum)) {
      setElevationText(
        String(convertHikingElevation(elevNum, elevationUnit, nextUnit)),
      );
    }
    setElevationUnit(nextUnit);
  }

  function handleLoadScenario(row: HikingReferenceRow) {
    setGradeMode("grade");
    setBodyWeightText(
      weightUnit === "kg"
        ? String(row.bodyWeightKg)
        : String(convertHikingWeight(row.bodyWeightKg, "kg", "lb")),
    );
    setPackWeightText(
      weightUnit === "kg"
        ? String(row.packWeightKg)
        : String(convertHikingWeight(row.packWeightKg, "kg", "lb")),
    );
    setSpeedText(
      distanceUnit === "km"
        ? String(row.speedKmh)
        : String(convertHikingDistance(row.speedKmh, "km", "mi")),
    );
    setGradeText(String(row.gradePct));
    setTerrainId(row.terrainId);
    setDurationText(String(row.durationMinutes));
    if (typeof workbenchRef.current?.scrollIntoView === "function") {
      workbenchRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }

  async function handleCopySummary() {
    if (!result) return;
    const totalKcal = Math.round(result.totalKcal).toLocaleString("en-US");
    const netKcal = Math.round(result.netKcal).toLocaleString("en-US");
    const kcalHr = Math.round(result.kcalPerHour).toLocaleString("en-US");
    const perDistance =
      distanceUnit === "km"
        ? t("results.perKmValue", {
            kcal: Math.round(result.kcalPerKm).toLocaleString("en-US"),
          })
        : t("results.perMiValue", {
            kcal: Math.round(result.kcalPerMile).toLocaleString("en-US"),
          });
    const signedGrade = `${result.gradePct > 0 ? "+" : ""}${result.gradePct.toFixed(1).replace(/\.0$/, "")}%`;
    const terrainName = t(`terrains.${result.terrainId}`);

    const text = t("results.summaryTemplate", {
      duration: Math.round(result.durationMinutes),
      totalKcal,
      netKcal,
      kcalHr,
      perDistance,
      grade: signedGrade,
      terrain: terrainName,
      packKg: Math.round(result.packWeightKg * 10) / 10,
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
    parsedDuration.ok && Number.isInteger(parsedDuration.value)
      ? parsedDuration.value
      : null;

  const totalKcalRounded = result ? Math.round(result.totalKcal) : null;
  const netKcalRounded = result ? Math.round(result.netKcal) : null;
  const kcalPerHourRounded = result ? Math.round(result.kcalPerHour) : null;
  const netPerHourRounded = result ? Math.round(result.netKcalPerHour) : null;
  const kcalPerDistRounded = result
    ? Math.round(
        distanceUnit === "km" ? result.kcalPerKm : result.kcalPerMile,
      )
    : null;

  const signedGradeDisplay = result
    ? `${result.gradePct > 0 ? "+" : ""}${result.gradePct.toFixed(1).replace(/\.0$/, "")}%`
    : "—";

  return (
    <>
      <section
        id="calculator"
        ref={workbenchRef}
        aria-label={t("workbenchAria")}
        className={styles.workbench}
      >
        <form
          className={styles.inputPanel}
          aria-label={t("formAria")}
          onSubmit={(e) => e.preventDefault()}
        >
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t("gradeModeLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("gradeModeLabel")}
              className={styles.segmentedGroup}
            >
              {(["grade", "elevation"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={gradeMode === option}
                  className={styles.segmentedButton}
                  onClick={() => setGradeMode(option)}
                >
                  {t(`gradeModes.${option}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <div className={styles.fieldGrid}>
            <div className={styles.twoColFields}>
              <div className={styles.field}>
                <div className={styles.fieldLabel}>
                  <label htmlFor={bodyWeightId}>
                    {t("fields.bodyWeightLabel")}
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
                        {t(`units.${unit}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.inputWrap}>
                  <input
                    id={bodyWeightId}
                    name="bodyWeight"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={bodyWeightText}
                    onChange={(e) => setBodyWeightText(e.target.value)}
                    aria-invalid={bodyWeightError ? "true" : undefined}
                    aria-describedby={
                      bodyWeightError
                        ? `${bodyWeightId}-privacy ${bodyWeightId}-error`
                        : `${bodyWeightId}-privacy`
                    }
                    className={`${styles.input} ${styles.inputWithSuffix}`}
                  />
                  <span className={styles.inputSuffix} aria-hidden="true">
                    {t(`units.${weightUnit}`)}
                  </span>
                </div>
                <p id={`${bodyWeightId}-privacy`} className={styles.fieldHint}>
                  {t("fields.privacyNote")}
                </p>
                {bodyWeightError ? (
                  <p
                    id={`${bodyWeightId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {bodyWeightError}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor={packWeightId} className={styles.fieldLabel}>
                  <span>{t("fields.packWeightLabel")}</span>
                  <span className={styles.fieldMeta}>
                    {weightUnit === "kg"
                      ? t("fields.packRangeKg")
                      : t("fields.packRangeLb")}
                  </span>
                </label>
                <div className={styles.inputWrap}>
                  <input
                    id={packWeightId}
                    name="packWeight"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={packWeightText}
                    onChange={(e) => setPackWeightText(e.target.value)}
                    aria-invalid={packWeightError ? "true" : undefined}
                    aria-describedby={
                      packWeightError ? `${packWeightId}-error` : undefined
                    }
                    className={`${styles.input} ${styles.inputWithSuffix}`}
                  />
                  <span className={styles.inputSuffix} aria-hidden="true">
                    {t(`units.${weightUnit}`)}
                  </span>
                </div>
                {packWeightError ? (
                  <p
                    id={`${packWeightId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {packWeightError}
                  </p>
                ) : null}
              </div>
            </div>

            {gradeMode === "grade" ? (
              <div className={styles.twoColFields}>
                <div className={styles.field}>
                  <div className={styles.fieldLabel}>
                    <label htmlFor={speedId}>{t("fields.speedLabel")}</label>
                    <div
                      role="radiogroup"
                      aria-label={t("fields.distanceUnitAria")}
                      className={styles.unitToggleGroup}
                    >
                      {(["km", "mi"] as const).map((unit) => (
                        <button
                          key={unit}
                          type="button"
                          role="radio"
                          aria-checked={distanceUnit === unit}
                          className={styles.unitToggleBtn}
                          onClick={() => handleDistanceUnitChange(unit)}
                        >
                          {t(`units.${unit}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={styles.inputWrap}>
                    <input
                      id={speedId}
                      name="speed"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      spellCheck={false}
                      value={speedText}
                      onChange={(e) => setSpeedText(e.target.value)}
                      aria-invalid={speedError ? "true" : undefined}
                      aria-describedby={
                        speedError ? `${speedId}-error` : undefined
                      }
                      className={`${styles.input} ${styles.inputWithSuffix}`}
                    />
                    <span className={styles.inputSuffix} aria-hidden="true">
                      {distanceUnit === "km"
                        ? t("units.kmh")
                        : t("units.mph")}
                    </span>
                  </div>
                  {speedError ? (
                    <p
                      id={`${speedId}-error`}
                      role="alert"
                      className={styles.fieldError}
                    >
                      {speedError}
                    </p>
                  ) : null}
                </div>

                <div className={styles.field}>
                  <label htmlFor={gradeId} className={styles.fieldLabel}>
                    <span>{t("fields.gradeLabel")}</span>
                    <span className={styles.fieldMeta}>
                      {t("fields.gradeRange")}
                    </span>
                  </label>
                  <div className={styles.inputWrap}>
                    <input
                      id={gradeId}
                      name="gradePct"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      spellCheck={false}
                      value={gradeText}
                      onChange={(e) => setGradeText(e.target.value)}
                      aria-invalid={gradeError ? "true" : undefined}
                      aria-describedby={
                        gradeError ? `${gradeId}-error` : `${gradeId}-hint`
                      }
                      className={`${styles.input} ${styles.inputWithSuffix}`}
                    />
                    <span className={styles.inputSuffix} aria-hidden="true">
                      %
                    </span>
                  </div>
                  <p id={`${gradeId}-hint`} className={styles.fieldHint}>
                    {t("fields.gradeHint")}
                  </p>
                  {gradeError ? (
                    <p
                      id={`${gradeId}-error`}
                      role="alert"
                      className={styles.fieldError}
                    >
                      {gradeError}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <>
                <div className={styles.twoColFields}>
                  <div className={styles.field}>
                    <div className={styles.fieldLabel}>
                      <label htmlFor={distanceId}>
                        {t("fields.distanceLabel")}
                      </label>
                      <div
                        role="radiogroup"
                        aria-label={t("fields.distanceUnitAria")}
                        className={styles.unitToggleGroup}
                      >
                        {(["km", "mi"] as const).map((unit) => (
                          <button
                            key={unit}
                            type="button"
                            role="radio"
                            aria-checked={distanceUnit === unit}
                            className={styles.unitToggleBtn}
                            onClick={() => handleDistanceUnitChange(unit)}
                          >
                            {t(`units.${unit}`)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className={styles.inputWrap}>
                      <input
                        id={distanceId}
                        name="distance"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        value={distanceText}
                        onChange={(e) => setDistanceText(e.target.value)}
                        aria-invalid={distanceError ? "true" : undefined}
                        aria-describedby={
                          distanceError ? `${distanceId}-error` : undefined
                        }
                        className={`${styles.input} ${styles.inputWithSuffix}`}
                      />
                      <span className={styles.inputSuffix} aria-hidden="true">
                        {t(`units.${distanceUnit}`)}
                      </span>
                    </div>
                    {distanceError ? (
                      <p
                        id={`${distanceId}-error`}
                        role="alert"
                        className={styles.fieldError}
                      >
                        {distanceError}
                      </p>
                    ) : null}
                  </div>

                  <div className={styles.field}>
                    <div className={styles.fieldLabel}>
                      <label htmlFor={elevationId}>
                        {t("fields.elevationLabel")}
                      </label>
                      <div
                        role="radiogroup"
                        aria-label={t("fields.elevationUnitAria")}
                        className={styles.unitToggleGroup}
                      >
                        {(["m", "ft"] as const).map((unit) => (
                          <button
                            key={unit}
                            type="button"
                            role="radio"
                            aria-checked={elevationUnit === unit}
                            className={styles.unitToggleBtn}
                            onClick={() => handleElevationUnitChange(unit)}
                          >
                            {t(`units.${unit}`)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className={styles.inputWrap}>
                      <input
                        id={elevationId}
                        name="elevationGain"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        value={elevationText}
                        onChange={(e) => setElevationText(e.target.value)}
                        aria-invalid={elevationError ? "true" : undefined}
                        aria-describedby={
                          elevationError ? `${elevationId}-error` : undefined
                        }
                        className={`${styles.input} ${styles.inputWithSuffix}`}
                      />
                      <span className={styles.inputSuffix} aria-hidden="true">
                        {t(`units.${elevationUnit}`)}
                      </span>
                    </div>
                    {elevationError ? (
                      <p
                        id={`${elevationId}-error`}
                        role="alert"
                        className={styles.fieldError}
                      >
                        {elevationError}
                      </p>
                    ) : null}
                  </div>
                </div>

                {derivedElevationMetrics ? (
                  <div className={styles.derivedStrip} aria-live="polite">
                    <span>
                      {t("fields.derivedGradeLabel")}:{" "}
                      <strong>
                        {derivedElevationMetrics.derivedGradePct > 0 ? "+" : ""}
                        {derivedElevationMetrics.derivedGradePct.toFixed(1)}%
                      </strong>
                    </span>
                    <span>
                      {t("fields.derivedSpeedLabel")}:{" "}
                      <strong>
                        {distanceUnit === "km"
                          ? `${derivedElevationMetrics.derivedSpeedKmh.toFixed(1)} ${t("units.kmh")}`
                          : `${convertHikingDistance(derivedElevationMetrics.derivedSpeedKmh, "km", "mi").toFixed(1)} ${t("units.mph")}`}
                      </strong>
                    </span>
                  </div>
                ) : null}

                {derivedSpeedError ? (
                  <p role="alert" className={styles.fieldError}>
                    {derivedSpeedError}
                  </p>
                ) : null}
              </>
            )}

            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>{t("fields.terrainLabel")}</legend>
              <div
                role="radiogroup"
                aria-label={t("fields.terrainLabel")}
                className={styles.terrainGrid}
              >
                {HIKING_TERRAIN_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={terrainId === option.id}
                    className={styles.terrainButton}
                    onClick={() => setTerrainId(option.id)}
                  >
                    <span className={styles.terrainName}>
                      {t(`terrains.${option.id}`)}
                    </span>
                    <span className={styles.terrainFactor}>
                      {t("fields.etaLabel", { eta: option.eta.toFixed(1) })}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className={styles.field}>
              <label htmlFor={durationId} className={styles.fieldLabel}>
                <span>{t("fields.durationLabel")}</span>
                <span className={styles.fieldMeta}>
                  {t("fields.durationUnit")}
                </span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id={durationId}
                  name="durationMinutes"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  spellCheck={false}
                  value={durationText}
                  onChange={(e) => setDurationText(e.target.value)}
                  aria-invalid={durationError ? "true" : undefined}
                  aria-describedby={
                    durationError ? `${durationId}-error` : undefined
                  }
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {t("units.min")}
                </span>
              </div>
              <div
                className={styles.pillRow}
                role="group"
                aria-label={t("fields.quickDurationsAria")}
              >
                {HIKING_QUICK_DURATION_MINUTES.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={styles.presetPill}
                    aria-pressed={activeDurationMinutes === mins}
                    onClick={() => setDurationText(String(mins))}
                  >
                    {t("fields.durationPill", { mins })}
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
          </div>
        </form>

        <div
          className={styles.resultPanel}
          aria-label={t("results.regionAria")}
        >
          <div className={styles.dualFocusGrid}>
            <div className={styles.primaryStatCard}>
              <span className={styles.statLabel}>
                {t("results.totalLabel")}
              </span>
              <div className={styles.statValue} data-testid="total-kcal">
                {totalKcalRounded != null
                  ? totalKcalRounded.toLocaleString("en-US")
                  : "—"}
                {totalKcalRounded != null ? (
                  <span className={styles.statUnit}>
                    {t("results.kcalUnit")}
                  </span>
                ) : null}
              </div>
              <span className={styles.statSub} data-testid="kcal-per-hour">
                {kcalPerHourRounded != null
                  ? t("results.perHourTemplate", {
                      rate: kcalPerHourRounded.toLocaleString("en-US"),
                    })
                  : "—"}
              </span>
            </div>

            <div className={styles.secondaryStatCard}>
              <span className={styles.statLabel}>{t("results.netLabel")}</span>
              <div className={styles.statValue} data-testid="net-kcal">
                {netKcalRounded != null
                  ? netKcalRounded.toLocaleString("en-US")
                  : "—"}
                {netKcalRounded != null ? (
                  <span className={styles.statUnit}>
                    {t("results.kcalUnit")}
                  </span>
                ) : null}
              </div>
              <span className={styles.statSub}>
                {netPerHourRounded != null
                  ? t("results.netPerHourTemplate", {
                      rate: netPerHourRounded.toLocaleString("en-US"),
                    })
                  : "—"}
              </span>
            </div>
          </div>

          <div className={styles.microBar}>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {distanceUnit === "km"
                  ? t("results.metrics.perKm")
                  : t("results.metrics.perMi")}
              </span>
              <span className={styles.microValue} data-testid="kcal-per-dist">
                {kcalPerDistRounded != null
                  ? distanceUnit === "km"
                    ? t("results.perKmValue", {
                        kcal: kcalPerDistRounded.toLocaleString("en-US"),
                      })
                    : t("results.perMiValue", {
                        kcal: kcalPerDistRounded.toLocaleString("en-US"),
                      })
                  : "—"}
              </span>
            </div>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {t("results.metrics.metabolicWatts")}
              </span>
              <span className={styles.microValue} data-testid="metabolic-watts">
                {result
                  ? t("results.metrics.wattsValue", {
                      watts: result.metabolicWatts.toFixed(1),
                    })
                  : "—"}
              </span>
            </div>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {t("results.metrics.effectiveGrade")}
              </span>
              <span className={styles.microValue}>{signedGradeDisplay}</span>
            </div>
            <div className={styles.microItem}>
              <span className={styles.microLabel}>
                {t("results.metrics.trailCarbs")}
              </span>
              <span className={styles.microValue}>
                {result
                  ? t("results.metrics.carbsPerHourValue", {
                      min: result.carbsPerHourMin,
                      max: result.carbsPerHourMax,
                    })
                  : "—"}
              </span>
            </div>
          </div>

          {result ? (
            <p className={styles.fuelingNote}>
              <strong>{t("results.fuelingHeading")}</strong>{" "}
              {result.durationMinutes >= 60
                ? t("results.fuelingLong", {
                    totalMin: result.totalCarbsMin,
                    totalMax: result.totalCarbsMax,
                    duration: Math.round(result.durationMinutes),
                  })
                : t("results.fuelingShort")}
            </p>
          ) : null}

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
            <Link href="/grade-adjusted-pace-calculator">
              {t("results.loadBridgeGap")}
            </Link>
            {t("results.loadBridgeOr")}
            <Link href="/walking-calorie-calculator">
              {t("results.loadBridgeWalking")}
            </Link>
            {t("results.loadBridgeAfter")}
          </p>
        </div>
      </section>

      <section id="hiking-reference" className={styles.section}>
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
                <th scope="col">{t("chart.colScenario")}</th>
                <th scope="col">{t("chart.colLoad")}</th>
                <th scope="col">{t("chart.colSpeedGrade")}</th>
                <th scope="col">{t("chart.colTerrain")}</th>
                <th scope="col">{t("chart.colWatts")}</th>
                <th scope="col">{t("chart.colKcalHr")}</th>
                <th scope="col">{t("chart.colTotal")}</th>
              </tr>
            </thead>
            <tbody>
              {referenceRows.map((row) => {
                const signedGrade = `${row.gradePct > 0 ? "+" : ""}${row.gradePct}%`;
                return (
                  <tr
                    key={row.id}
                    data-scenario-row={row.id}
                    data-highlight={row.isDefault ? "true" : undefined}
                    className={styles.clickableRow}
                    onClick={() => handleLoadScenario(row)}
                  >
                    <th scope="row">
                      <button
                        type="button"
                        className={styles.rowFillBtn}
                        aria-label={t("chart.loadRowAria", {
                          scenario: t(`chart.scenarios.${row.id}`),
                        })}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleLoadScenario(row);
                        }}
                      >
                        {t(`chart.scenarios.${row.id}`)}
                      </button>
                    </th>
                    <td>
                      {t("chart.loadCell", {
                        bodyKg: row.bodyWeightKg,
                        packKg: row.packWeightKg,
                      })}
                    </td>
                    <td>
                      {t("chart.speedGradeCell", {
                        speed: row.speedKmh.toFixed(1),
                        grade: signedGrade,
                      })}
                    </td>
                    <td>{t(`terrains.${row.terrainId}`)}</td>
                    <td>
                      {t("chart.wattsCell", {
                        watts: row.metabolicWatts.toFixed(1),
                      })}
                    </td>
                    <td>
                      {t("chart.kcalHrCell", {
                        kcal: Math.round(row.kcalPerHour).toLocaleString(
                          "en-US",
                        ),
                      })}
                    </td>
                    <td>
                      {t("chart.totalCell", {
                        kcal: Math.round(row.totalKcal).toLocaleString("en-US"),
                        mins: row.durationMinutes,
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
