"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import {
  calculateQuickSweatSodium,
  calculateWeighInSweatSodium,
  convertWeighInUnitValues,
  DEFAULT_QUICK_ESTIMATOR_INPUT,
  DEFAULT_WEIGH_IN_INPUT,
  DURATION_QUICK_PRESETS_MIN,
  MAX_DURATION_MIN,
  MAX_FLUID_ML,
  MAX_FLUID_OZ,
  MAX_URINE_ML,
  MAX_URINE_OZ,
  MAX_WEIGHT_KG,
  MAX_WEIGHT_LBS,
  MIN_DURATION_MIN,
  MIN_FLUID_ML,
  MIN_FLUID_OZ,
  MIN_URINE_ML,
  MIN_URINE_OZ,
  MIN_WEIGHT_KG,
  MIN_WEIGHT_LBS,
  QUICK_SWEAT_RATE_L_PER_H,
  type CalculatorMode,
  type SweatRateLevel,
  type SweatSaltinessLevel,
  type TemperatureBand,
  type WeightFluidUnitSystem,
} from "@/lib/sweat-sodium";
import styles from "./SweatSodiumCalculator.module.css";

type NumericFieldKey =
  | "quickDuration"
  | "preWeight"
  | "postWeight"
  | "fluidConsumed"
  | "urineLoss"
  | "weighDuration";

const TEMPERATURE_BANDS: readonly TemperatureBand[] = [
  "cool",
  "mild",
  "warm",
  "hot",
];
const SWEAT_RATE_LEVELS: readonly SweatRateLevel[] = [
  "light",
  "average",
  "heavy",
];
const SALTINESS_LEVELS: readonly SweatSaltinessLevel[] = [
  "low",
  "average",
  "salty",
];

function parseBoundedNumber(
  raw: string,
  min: number,
  max: number,
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function formatInteger(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function SweatSodiumCalculator() {
  const t = useTranslations("runningElectrolytesCalculator");

  const [mode, setMode] = useState<CalculatorMode>("quick");

  // Mode A state (prefilled to 90 min / Warm / Average / Average)
  const [quickDurationText, setQuickDurationText] = useState(
    String(DEFAULT_QUICK_ESTIMATOR_INPUT.durationMin),
  );
  const [lastValidQuickDuration, setLastValidQuickDuration] = useState(
    DEFAULT_QUICK_ESTIMATOR_INPUT.durationMin,
  );
  const [temperatureBand, setTemperatureBand] = useState<TemperatureBand>(
    DEFAULT_QUICK_ESTIMATOR_INPUT.temperatureBand,
  );
  const [sweatRateLevel, setSweatRateLevel] = useState<SweatRateLevel>(
    DEFAULT_QUICK_ESTIMATOR_INPUT.sweatRateLevel,
  );
  const [quickSaltiness, setQuickSaltiness] = useState<SweatSaltinessLevel>(
    DEFAULT_QUICK_ESTIMATOR_INPUT.saltinessLevel,
  );

  // Mode B state (prefilled to 70.0 -> 68.9 kg, 500 mL fluid, 0 urine, 90 min)
  const [unitSystem, setUnitSystem] = useState<WeightFluidUnitSystem>(
    DEFAULT_WEIGH_IN_INPUT.unitSystem,
  );
  const [preWeightText, setPreWeightText] = useState(
    DEFAULT_WEIGH_IN_INPUT.preWeight.toFixed(1),
  );
  const [lastValidPreWeight, setLastValidPreWeight] = useState(
    DEFAULT_WEIGH_IN_INPUT.preWeight,
  );
  const [postWeightText, setPostWeightText] = useState(
    DEFAULT_WEIGH_IN_INPUT.postWeight.toFixed(1),
  );
  const [lastValidPostWeight, setLastValidPostWeight] = useState(
    DEFAULT_WEIGH_IN_INPUT.postWeight,
  );
  const [fluidText, setFluidText] = useState(
    String(DEFAULT_WEIGH_IN_INPUT.fluidConsumed),
  );
  const [lastValidFluid, setLastValidFluid] = useState(
    DEFAULT_WEIGH_IN_INPUT.fluidConsumed,
  );
  const [urineText, setUrineText] = useState(
    String(DEFAULT_WEIGH_IN_INPUT.urineLoss),
  );
  const [lastValidUrine, setLastValidUrine] = useState(
    DEFAULT_WEIGH_IN_INPUT.urineLoss,
  );
  const [weighDurationText, setWeighDurationText] = useState(
    String(DEFAULT_WEIGH_IN_INPUT.durationMin),
  );
  const [lastValidWeighDuration, setLastValidWeighDuration] = useState(
    DEFAULT_WEIGH_IN_INPUT.durationMin,
  );
  const [weighSaltiness, setWeighSaltiness] = useState<SweatSaltinessLevel>(
    DEFAULT_WEIGH_IN_INPUT.saltinessLevel,
  );

  // Blur-gated validation tracking + single polite announcement region
  const [touched, setTouched] = useState<Record<NumericFieldKey, boolean>>({
    quickDuration: false,
    preWeight: false,
    postWeight: false,
    fluidConsumed: false,
    urineLoss: false,
    weighDuration: false,
  });
  const [errorAnnouncement, setErrorAnnouncement] = useState("");

  const quickTabRef = useRef<HTMLButtonElement>(null);
  const weighInTabRef = useRef<HTMLButtonElement>(null);

  const weightMin = unitSystem === "metric" ? MIN_WEIGHT_KG : MIN_WEIGHT_LBS;
  const weightMax = unitSystem === "metric" ? MAX_WEIGHT_KG : MAX_WEIGHT_LBS;
  const fluidMin = unitSystem === "metric" ? MIN_FLUID_ML : MIN_FLUID_OZ;
  const fluidMax = unitSystem === "metric" ? MAX_FLUID_ML : MAX_FLUID_OZ;
  const urineMin = unitSystem === "metric" ? MIN_URINE_ML : MIN_URINE_OZ;
  const urineMax = unitSystem === "metric" ? MAX_URINE_ML : MAX_URINE_OZ;

  const weightUnitLabel =
    unitSystem === "metric"
      ? t("weighIn.weightUnitMetric")
      : t("weighIn.weightUnitImperial");
  const fluidUnitLabel =
    unitSystem === "metric"
      ? t("weighIn.fluidUnitMetric")
      : t("weighIn.fluidUnitImperial");

  const parsedQuickDuration = parseBoundedNumber(
    quickDurationText,
    MIN_DURATION_MIN,
    MAX_DURATION_MIN,
  );
  const parsedPreWeight = parseBoundedNumber(
    preWeightText,
    weightMin,
    weightMax,
  );
  const parsedPostWeight = parseBoundedNumber(
    postWeightText,
    weightMin,
    weightMax,
  );
  const parsedFluid = parseBoundedNumber(fluidText, fluidMin, fluidMax);
  const parsedUrine = parseBoundedNumber(urineText, urineMin, urineMax);
  const parsedWeighDuration = parseBoundedNumber(
    weighDurationText,
    MIN_DURATION_MIN,
    MAX_DURATION_MIN,
  );

  const fieldErrors: Record<NumericFieldKey, string | null> = {
    quickDuration:
      touched.quickDuration && parsedQuickDuration === null
        ? t("validation.durationRange", {
            min: MIN_DURATION_MIN,
            max: MAX_DURATION_MIN,
          })
        : null,
    preWeight:
      touched.preWeight && parsedPreWeight === null
        ? t("validation.weightRange", {
            min: weightMin,
            max: weightMax,
            unit: weightUnitLabel,
          })
        : null,
    postWeight:
      touched.postWeight && parsedPostWeight === null
        ? t("validation.weightRange", {
            min: weightMin,
            max: weightMax,
            unit: weightUnitLabel,
          })
        : null,
    fluidConsumed:
      touched.fluidConsumed && parsedFluid === null
        ? t("validation.fluidRange", {
            min: fluidMin,
            max: fluidMax,
            unit: fluidUnitLabel,
          })
        : null,
    urineLoss:
      touched.urineLoss && parsedUrine === null
        ? t("validation.urineRange", {
            min: urineMin,
            max: urineMax,
            unit: fluidUnitLabel,
          })
        : null,
    weighDuration:
      touched.weighDuration && parsedWeighDuration === null
        ? t("validation.durationRange", {
            min: MIN_DURATION_MIN,
            max: MAX_DURATION_MIN,
          })
        : null,
  };

  function handleBlur(
    field: NumericFieldKey,
    invalidMessage: string | null,
  ): void {
    setTouched((prev) => ({ ...prev, [field]: true }));
    if (invalidMessage) {
      setErrorAnnouncement(invalidMessage);
    } else {
      setErrorAnnouncement("");
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextMode: CalculatorMode =
      event.key === "Home"
        ? "quick"
        : event.key === "End"
          ? "weigh_in"
          : mode === "quick"
            ? "weigh_in"
            : "quick";
    setMode(nextMode);
    if (nextMode === "quick") {
      quickTabRef.current?.focus();
    } else {
      weighInTabRef.current?.focus();
    }
  }

  function handleUnitToggle(nextUnit: WeightFluidUnitSystem): void {
    if (nextUnit === unitSystem) return;
    const converted = convertWeighInUnitValues(
      {
        preWeight: parsedPreWeight ?? lastValidPreWeight,
        postWeight: parsedPostWeight ?? lastValidPostWeight,
        fluidConsumed: parsedFluid ?? lastValidFluid,
        urineLoss: parsedUrine ?? lastValidUrine,
      },
      unitSystem,
      nextUnit,
    );
    setUnitSystem(nextUnit);
    setPreWeightText(converted.preWeight.toFixed(1));
    setLastValidPreWeight(converted.preWeight);
    setPostWeightText(converted.postWeight.toFixed(1));
    setLastValidPostWeight(converted.postWeight);
    setFluidText(String(converted.fluidConsumed));
    setLastValidFluid(converted.fluidConsumed);
    setUrineText(String(converted.urineLoss));
    setLastValidUrine(converted.urineLoss);
    setErrorAnnouncement("");
  }

  const result =
    mode === "quick"
      ? calculateQuickSweatSodium({
          durationMin: parsedQuickDuration ?? lastValidQuickDuration,
          temperatureBand,
          sweatRateLevel,
          saltinessLevel: quickSaltiness,
        })
      : calculateWeighInSweatSodium({
          unitSystem,
          preWeight: parsedPreWeight ?? lastValidPreWeight,
          postWeight: parsedPostWeight ?? lastValidPostWeight,
          fluidConsumed: parsedFluid ?? lastValidFluid,
          urineLoss: parsedUrine ?? lastValidUrine,
          durationMin: parsedWeighDuration ?? lastValidWeighDuration,
          saltinessLevel: weighSaltiness,
        });

  const activeSweatRates = QUICK_SWEAT_RATE_L_PER_H[temperatureBand];

  return (
    <section
      aria-label={t("regionLabel")}
      className={`not-prose ${styles.calculator}`}
    >
      <div className={styles.header}>
        <p className={styles.eyebrow}>{t("eyebrow")}</p>
        <p className={styles.title}>{t("title")}</p>
        <p className={styles.subtitle}>{t("subtitle")}</p>
      </div>

      <div
        role="tablist"
        aria-label={t("tabs.label")}
        className={styles.tabList}
      >
        <button
          ref={quickTabRef}
          type="button"
          role="tab"
          id="sweat-tab-quick"
          aria-selected={mode === "quick"}
          tabIndex={mode === "quick" ? 0 : -1}
          onClick={() => setMode("quick")}
          onKeyDown={handleTabKeyDown}
          className={styles.tabButton}
        >
          {t("tabs.quick")}
        </button>
        <button
          ref={weighInTabRef}
          type="button"
          role="tab"
          id="sweat-tab-weigh-in"
          aria-selected={mode === "weigh_in"}
          tabIndex={mode === "weigh_in" ? 0 : -1}
          onClick={() => setMode("weigh_in")}
          onKeyDown={handleTabKeyDown}
          className={styles.tabButton}
        >
          {t("tabs.weighIn")}
        </button>
      </div>

      <div
        role="tabpanel"
        aria-labelledby="sweat-tab-quick"
        hidden={mode !== "quick"}
        className={styles.tabPanel}
      >
        <div className={styles.panelBody}>
          <div className={styles.field}>
            <div className={styles.fieldHeader}>
              <label htmlFor="sweat-quick-duration" className={styles.label}>
                {t("quick.durationLabel")}
              </label>
              <span id="sweat-quick-duration-hint" className={styles.hint}>
                {t("quick.durationHint")}
              </span>
            </div>
            <input
              id="sweat-quick-duration"
              type="number"
              inputMode="numeric"
              min={MIN_DURATION_MIN}
              max={MAX_DURATION_MIN}
              step={5}
              value={quickDurationText}
              aria-invalid={fieldErrors.quickDuration ? "true" : "false"}
              aria-describedby={
                fieldErrors.quickDuration
                  ? "sweat-quick-duration-hint sweat-quick-duration-error"
                  : "sweat-quick-duration-hint"
              }
              onChange={(event) => {
                const next = event.target.value;
                setQuickDurationText(next);
                const valid = parseBoundedNumber(
                  next,
                  MIN_DURATION_MIN,
                  MAX_DURATION_MIN,
                );
                if (valid !== null) {
                  setLastValidQuickDuration(valid);
                  if (touched.quickDuration) setErrorAnnouncement("");
                }
              }}
              onBlur={() =>
                handleBlur(
                  "quickDuration",
                  parsedQuickDuration === null
                    ? t("validation.durationRange", {
                        min: MIN_DURATION_MIN,
                        max: MAX_DURATION_MIN,
                      })
                    : null,
                )
              }
              className={styles.numberInput}
            />
            {fieldErrors.quickDuration ? (
              <p id="sweat-quick-duration-error" className={styles.errorText}>
                {fieldErrors.quickDuration}
              </p>
            ) : null}
            <div
              role="group"
              aria-label={t("quick.durationPresetsLabel")}
              className={styles.presetChips}
            >
              {DURATION_QUICK_PRESETS_MIN.map((presetMin) => {
                const isSelected = parsedQuickDuration === presetMin;
                return (
                  <button
                    key={presetMin}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setQuickDurationText(String(presetMin));
                      setLastValidQuickDuration(presetMin);
                      setErrorAnnouncement("");
                    }}
                    className={styles.presetChip}
                  >
                    {t("quick.durationPreset", { minutes: presetMin })}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={styles.field}>
            <span className={styles.label}>{t("quick.temperatureLabel")}</span>
            <div
              role="group"
              aria-label={t("quick.temperatureLabel")}
              className={`${styles.choiceGrid} ${styles.choiceGridTwo}`}
            >
              {TEMPERATURE_BANDS.map((band) => (
                <button
                  key={band}
                  type="button"
                  aria-pressed={temperatureBand === band}
                  onClick={() => setTemperatureBand(band)}
                  className={styles.choiceButton}
                >
                  {t(`quick.temperatureOptions.${band}`)}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.field}>
            <span className={styles.label}>{t("quick.sweatRateLabel")}</span>
            <div
              role="group"
              aria-label={t("quick.sweatRateLabel")}
              className={`${styles.choiceGrid} ${styles.choiceGridThree}`}
            >
              {SWEAT_RATE_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={sweatRateLevel === level}
                  onClick={() => setSweatRateLevel(level)}
                  className={styles.choiceButton}
                >
                  {t(`quick.sweatRateOptions.${level}`, {
                    rate: activeSweatRates[level].toFixed(2),
                  })}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.field}>
            <span className={styles.label}>{t("quick.saltinessLabel")}</span>
            <div
              role="group"
              aria-label={t("quick.saltinessLabel")}
              className={`${styles.choiceGrid} ${styles.choiceGridThree}`}
            >
              {SALTINESS_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={quickSaltiness === level}
                  onClick={() => setQuickSaltiness(level)}
                  className={styles.choiceButton}
                >
                  {t(`quick.saltinessOptions.${level}`)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby="sweat-tab-weigh-in"
        hidden={mode !== "weigh_in"}
        className={styles.tabPanel}
      >
        <div className={styles.panelBody}>
          <div className={styles.field}>
            <span className={styles.label}>{t("weighIn.unitLabel")}</span>
            <div
              role="group"
              aria-label={t("weighIn.unitLabel")}
              className={`${styles.choiceGrid} ${styles.choiceGridTwo}`}
            >
              {(["metric", "imperial"] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  aria-pressed={unitSystem === unit}
                  onClick={() => handleUnitToggle(unit)}
                  className={styles.choiceButton}
                >
                  {t(`weighIn.unitOptions.${unit}`)}
                </button>
              ))}
            </div>
          </div>

          <div className={`${styles.fieldGrid} ${styles.fieldGridTwo}`}>
            <div className={styles.field}>
              <label htmlFor="sweat-pre-weight" className={styles.label}>
                {t("weighIn.preWeightLabel", { unit: weightUnitLabel })}
              </label>
              <input
                id="sweat-pre-weight"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={weightMin}
                max={weightMax}
                value={preWeightText}
                aria-invalid={fieldErrors.preWeight ? "true" : "false"}
                aria-describedby={
                  fieldErrors.preWeight ? "sweat-pre-weight-error" : undefined
                }
                onChange={(event) => {
                  const next = event.target.value;
                  setPreWeightText(next);
                  const valid = parseBoundedNumber(next, weightMin, weightMax);
                  if (valid !== null) {
                    setLastValidPreWeight(valid);
                    if (touched.preWeight) setErrorAnnouncement("");
                  }
                }}
                onBlur={() =>
                  handleBlur(
                    "preWeight",
                    parsedPreWeight === null
                      ? t("validation.weightRange", {
                          min: weightMin,
                          max: weightMax,
                          unit: weightUnitLabel,
                        })
                      : null,
                  )
                }
                className={styles.numberInput}
              />
              {fieldErrors.preWeight ? (
                <p id="sweat-pre-weight-error" className={styles.errorText}>
                  {fieldErrors.preWeight}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="sweat-post-weight" className={styles.label}>
                {t("weighIn.postWeightLabel", { unit: weightUnitLabel })}
              </label>
              <input
                id="sweat-post-weight"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={weightMin}
                max={weightMax}
                value={postWeightText}
                aria-invalid={fieldErrors.postWeight ? "true" : "false"}
                aria-describedby={
                  fieldErrors.postWeight ? "sweat-post-weight-error" : undefined
                }
                onChange={(event) => {
                  const next = event.target.value;
                  setPostWeightText(next);
                  const valid = parseBoundedNumber(next, weightMin, weightMax);
                  if (valid !== null) {
                    setLastValidPostWeight(valid);
                    if (touched.postWeight) setErrorAnnouncement("");
                  }
                }}
                onBlur={() =>
                  handleBlur(
                    "postWeight",
                    parsedPostWeight === null
                      ? t("validation.weightRange", {
                          min: weightMin,
                          max: weightMax,
                          unit: weightUnitLabel,
                        })
                      : null,
                  )
                }
                className={styles.numberInput}
              />
              {fieldErrors.postWeight ? (
                <p id="sweat-post-weight-error" className={styles.errorText}>
                  {fieldErrors.postWeight}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="sweat-fluid-consumed" className={styles.label}>
                {t("weighIn.fluidLabel", { unit: fluidUnitLabel })}
              </label>
              <input
                id="sweat-fluid-consumed"
                type="number"
                inputMode="decimal"
                step={unitSystem === "metric" ? "50" : "1"}
                min={fluidMin}
                max={fluidMax}
                value={fluidText}
                aria-invalid={fieldErrors.fluidConsumed ? "true" : "false"}
                aria-describedby={
                  fieldErrors.fluidConsumed
                    ? "sweat-fluid-consumed-error"
                    : undefined
                }
                onChange={(event) => {
                  const next = event.target.value;
                  setFluidText(next);
                  const valid = parseBoundedNumber(next, fluidMin, fluidMax);
                  if (valid !== null) {
                    setLastValidFluid(valid);
                    if (touched.fluidConsumed) setErrorAnnouncement("");
                  }
                }}
                onBlur={() =>
                  handleBlur(
                    "fluidConsumed",
                    parsedFluid === null
                      ? t("validation.fluidRange", {
                          min: fluidMin,
                          max: fluidMax,
                          unit: fluidUnitLabel,
                        })
                      : null,
                  )
                }
                className={styles.numberInput}
              />
              {fieldErrors.fluidConsumed ? (
                <p id="sweat-fluid-consumed-error" className={styles.errorText}>
                  {fieldErrors.fluidConsumed}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="sweat-urine-loss" className={styles.label}>
                {t("weighIn.urineLabel", { unit: fluidUnitLabel })}
              </label>
              <input
                id="sweat-urine-loss"
                type="number"
                inputMode="decimal"
                step={unitSystem === "metric" ? "50" : "1"}
                min={urineMin}
                max={urineMax}
                value={urineText}
                aria-invalid={fieldErrors.urineLoss ? "true" : "false"}
                aria-describedby={
                  fieldErrors.urineLoss ? "sweat-urine-loss-error" : undefined
                }
                onChange={(event) => {
                  const next = event.target.value;
                  setUrineText(next);
                  const valid = parseBoundedNumber(next, urineMin, urineMax);
                  if (valid !== null) {
                    setLastValidUrine(valid);
                    if (touched.urineLoss) setErrorAnnouncement("");
                  }
                }}
                onBlur={() =>
                  handleBlur(
                    "urineLoss",
                    parsedUrine === null
                      ? t("validation.urineRange", {
                          min: urineMin,
                          max: urineMax,
                          unit: fluidUnitLabel,
                        })
                      : null,
                  )
                }
                className={styles.numberInput}
              />
              {fieldErrors.urineLoss ? (
                <p id="sweat-urine-loss-error" className={styles.errorText}>
                  {fieldErrors.urineLoss}
                </p>
              ) : null}
            </div>
          </div>

          <div className={styles.field}>
            <label htmlFor="sweat-weigh-duration" className={styles.label}>
              {t("weighIn.durationLabel")}
            </label>
            <input
              id="sweat-weigh-duration"
              type="number"
              inputMode="numeric"
              min={MIN_DURATION_MIN}
              max={MAX_DURATION_MIN}
              step={5}
              value={weighDurationText}
              aria-invalid={fieldErrors.weighDuration ? "true" : "false"}
              aria-describedby={
                fieldErrors.weighDuration
                  ? "sweat-weigh-duration-error"
                  : undefined
              }
              onChange={(event) => {
                const next = event.target.value;
                setWeighDurationText(next);
                const valid = parseBoundedNumber(
                  next,
                  MIN_DURATION_MIN,
                  MAX_DURATION_MIN,
                );
                if (valid !== null) {
                  setLastValidWeighDuration(valid);
                  if (touched.weighDuration) setErrorAnnouncement("");
                }
              }}
              onBlur={() =>
                handleBlur(
                  "weighDuration",
                  parsedWeighDuration === null
                    ? t("validation.durationRange", {
                        min: MIN_DURATION_MIN,
                        max: MAX_DURATION_MIN,
                      })
                    : null,
                )
              }
              className={styles.numberInput}
            />
            {fieldErrors.weighDuration ? (
              <p id="sweat-weigh-duration-error" className={styles.errorText}>
                {fieldErrors.weighDuration}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <span className={styles.label}>{t("weighIn.saltinessLabel")}</span>
            <div
              role="group"
              aria-label={t("weighIn.saltinessLabel")}
              className={`${styles.choiceGrid} ${styles.choiceGridThree}`}
            >
              {SALTINESS_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={weighSaltiness === level}
                  onClick={() => setWeighSaltiness(level)}
                  className={styles.choiceButton}
                >
                  {t(`quick.saltinessOptions.${level}`)}
                </button>
              ))}
            </div>
          </div>

          <p className={styles.formulaHint}>{t("weighIn.formulaHint")}</p>
        </div>
      </div>

      <div className={styles.resultsSection} aria-live="polite">
        <div className={styles.resultsHeader}>
          <p className={styles.resultsHeading}>{t("results.heading")}</p>
          {result.status === "ok" ? (
            <span className={styles.priorityBadge}>
              {t(`results.priorityBadges.${result.hydrationPriority}`)}
            </span>
          ) : null}
        </div>

        {result.status === "non_positive_sweat_rate" ? (
          <div
            role="alert"
            data-testid="non-positive-sweat-warning"
            className={styles.warningBanner}
          >
            <p className={styles.warningTitle}>
              {t("validation.nonPositiveSweatRateTitle")}
            </p>
            <p className={styles.warningBody}>
              {t("validation.nonPositiveSweatRateBody", {
                rate: result.sweatRateLPerH.toFixed(2),
              })}
            </p>
          </div>
        ) : (
          <>
            {result.isExtremeSweatRate ? (
              <div
                role="status"
                data-testid="extreme-sweat-warning"
                className={styles.warningBanner}
              >
                <p className={styles.warningBody}>
                  {t("validation.extremeSweatRateNote")}
                </p>
              </div>
            ) : null}

            <dl className={styles.metricsGrid}>
              <div className={styles.metricCard}>
                <dt className={styles.metricLabel}>
                  {t("results.estimatedLossLabel")}
                </dt>
                <dd
                  data-testid="estimated-sodium-loss"
                  className={styles.metricValue}
                >
                  {t("results.estimatedLossValue", {
                    mg: formatInteger(result.hourlySodiumLossMg),
                  })}
                </dd>
                <p className={styles.metricSub}>
                  {t("results.estimatedLossSub", {
                    liters: result.sweatRateLPerH.toFixed(2),
                    oz: result.sweatRateOzPerH.toFixed(1),
                    conc: formatInteger(result.sweatSodiumConcMgPerL),
                  })}
                </p>
              </div>

              <div
                className={`${styles.metricCard} ${styles.metricCardPrimary}`}
              >
                <dt className={styles.metricLabel}>
                  {t("results.recommendedSodiumLabel")}
                </dt>
                <dd
                  data-testid="recommended-sodium-target"
                  className={styles.metricValue}
                >
                  {t("results.recommendedSodiumValue", {
                    min: formatInteger(result.targetSodiumMinMgPerH),
                    max: formatInteger(result.targetSodiumMaxMgPerH),
                  })}
                </dd>
                <p className={styles.metricSub}>
                  {t("results.recommendedSodiumSub")}
                </p>
              </div>

              <div className={styles.metricCard}>
                <dt className={styles.metricLabel}>
                  {t("results.recommendedFluidLabel")}
                </dt>
                <dd
                  data-testid="recommended-fluid-target"
                  className={styles.metricValue}
                >
                  {t("results.recommendedFluidValue", {
                    minMl: formatInteger(result.targetFluidMinMlPerH),
                    maxMl: formatInteger(result.targetFluidMaxMlPerH),
                  })}
                </dd>
                <p className={styles.metricSub}>
                  {t("results.recommendedFluidSub", {
                    minOz: formatInteger(result.targetFluidMinOzPerH),
                    maxOz: formatInteger(result.targetFluidMaxOzPerH),
                  })}
                </p>
              </div>

              <div className={styles.metricCard}>
                <dt className={styles.metricLabel}>
                  {t("results.totalRunLabel", {
                    duration: formatInteger(result.durationMin),
                  })}
                </dt>
                <dd
                  data-testid="total-run-sodium-target"
                  className={styles.metricValue}
                >
                  {t("results.totalRunValue", {
                    sodiumMin: formatInteger(result.totalSodiumMinMg),
                    sodiumMax: formatInteger(result.totalSodiumMaxMg),
                  })}
                </dd>
                <p
                  data-testid="total-run-fluid-target"
                  className={styles.metricSub}
                >
                  {t("results.totalRunSub", {
                    fluidMinMl: formatInteger(result.totalFluidMinMl),
                    fluidMaxMl: formatInteger(result.totalFluidMaxMl),
                    fluidMinOz: formatInteger(result.totalFluidMinOz),
                    fluidMaxOz: formatInteger(result.totalFluidMaxOz),
                    lossTotal: formatInteger(result.totalSodiumLossMg),
                  })}
                </p>
              </div>
            </dl>

            {result.carbTargetGPerH ? (
              <div className={styles.carbBar}>
                <span className={styles.carbLabel}>
                  {t("results.carbGuidanceLabel")}
                </span>
                <span className={styles.carbValue}>
                  {t("results.carbGuidanceValue", {
                    min: result.carbTargetGPerH.min,
                    max: result.carbTargetGPerH.max,
                  })}
                </span>
              </div>
            ) : null}
          </>
        )}

        <p className={styles.safetyNote}>{t("results.hyponatremiaNote")}</p>
      </div>

      <div aria-live="polite" className={styles.visuallyHidden}>
        {errorAnnouncement}
      </div>
    </section>
  );
}
