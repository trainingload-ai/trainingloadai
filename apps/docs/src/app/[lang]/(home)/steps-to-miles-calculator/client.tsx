"use client";

import { useState } from "react";
import Link from "next/link";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  ACTIVITY_PRESETS,
  CM_PER_INCH,
  LBS_PER_KG,
  KM_PER_MILE,
  MIN_HEIGHT_CM,
  MAX_HEIGHT_CM,
  MIN_STEP_LENGTH_CM,
  MAX_STEP_LENGTH_CM,
  MIN_WEIGHT_KG,
  MAX_WEIGHT_KG,
  STEP_PRESETS,
  buildHeightReferenceTable,
  buildStepsReferenceTable,
  calculateDistanceToSteps,
  calculateStepsToDistance,
  feetInchesToCm,
  formatDurationMinutes,
  type DistanceUnit,
  type HeightUnit,
  type StepActivityMode,
  type StepSex,
  type WeightUnit,
} from "@/lib/steps-to-miles";
import styles from "./steps-to-miles-calculator.module.css";

type Direction = "steps_to_distance" | "distance_to_steps";

const HEIGHT_REFERENCE_ROWS = buildHeightReferenceTable();

function readNumber(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function displayNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  return String(
    Number(
      value !== 0 && Math.abs(value) < 0.01
        ? value.toPrecision(3)
        : value.toFixed(2),
    ),
  );
}

function displayMeasurement(
  value: number,
  minimum: number,
  maximum: number,
): string {
  const text = displayNumber(value);
  if (value >= minimum && value <= maximum) {
    if (Number(text) < minimum) return String(Math.ceil(minimum * 100) / 100);
    if (Number(text) > maximum) return String(Math.floor(maximum * 100) / 100);
  }
  return text;
}

function readImperialHeight(
  feetText: string,
  inchesText: string,
): number | null {
  const feet = readNumber(feetText);
  const inches = readNumber(inchesText);
  if (
    feet == null ||
    inches == null ||
    !Number.isInteger(feet) ||
    feet < 0 ||
    inches < 0 ||
    inches >= 12
  )
    return null;
  return feetInchesToCm(feet, inches);
}

type InputKey = "steps" | "distance" | "height" | "customStep" | "weight";

export function StepsToMilesClient({ blog5kHref }: { blog5kHref: string }) {
  const [direction, setDirection] = useState<Direction>("steps_to_distance");
  const [stepsText, setStepsText] = useState("5000");
  const [distance, setDistance] = useState<{
    text: string;
    kilometers: number | null;
  }>({ text: "2.25", kilometers: 2.25 * KM_PER_MILE });
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("mi");

  const [activityMode, setActivityMode] =
    useState<StepActivityMode>("average_walk");
  const [sex, setSex] = useState<StepSex>("average");

  const [heightUnit, setHeightUnit] = useState<HeightUnit>("imperial");
  const [height, setHeight] = useState<{
    feet: string;
    inches: string;
    text: string;
    centimeters: number | null;
  }>({
    feet: "5",
    inches: "7",
    text: "170.18",
    centimeters: feetInchesToCm(5, 7),
  });

  const [useCustomStep, setUseCustomStep] = useState(false);
  const [customStep, setCustomStep] = useState<{
    text: string;
    centimeters: number | null;
  }>({ text: "28", centimeters: 28 * CM_PER_INCH });

  const [weightUnit, setWeightUnit] = useState<WeightUnit>("lbs");
  const [weight, setWeight] = useState<{
    text: string;
    kilograms: number | null;
  }>({ text: "160", kilograms: 160 / LBS_PER_KG });
  const [shownErrors, setShownErrors] = useState<
    Partial<Record<InputKey, boolean>>
  >({});

  // Physical values remain unchanged when only their displayed units change.
  const heightCm = height.centimeters ?? NaN;
  const customStepLengthCm = useCustomStep
    ? (customStep.centimeters ?? NaN)
    : null;
  const weightKg = weight.kilograms ?? NaN;
  const activeStepsNum = Number(stepsText);
  const errors: Record<InputKey, string | null> = {
    steps:
      Number.isSafeInteger(activeStepsNum) && activeStepsNum > 0
        ? null
        : "Enter a positive whole number of steps.",
    distance:
      distance.kilometers != null && distance.kilometers > 0
        ? null
        : "Enter a positive distance.",
    height:
      heightCm >= MIN_HEIGHT_CM && heightCm <= MAX_HEIGHT_CM
        ? null
        : "Enter a height between 120 and 240 cm (about 3 ft 11 in to 7 ft 10 in).",
    customStep:
      customStepLengthCm != null &&
      customStepLengthCm >= MIN_STEP_LENGTH_CM &&
      customStepLengthCm <= MAX_STEP_LENGTH_CM
        ? null
        : "Enter a measured step length between 20 and 250 cm (about 7.9 to 98.4 in).",
    weight:
      weightKg >= MIN_WEIGHT_KG && weightKg <= MAX_WEIGHT_KG
        ? null
        : "Enter a body weight between 30 and 250 kg (about 66 to 551 lbs).",
  };
  const clearError = (key: InputKey) =>
    setShownErrors((current) =>
      current[key] ? { ...current, [key]: false } : current,
    );
  const validate = (key: InputKey) =>
    setShownErrors((current) => ({ ...current, [key]: Boolean(errors[key]) }));
  const invalid = (key: InputKey) => Boolean(shownErrors[key] && errors[key]);
  const errorMessage = (key: InputKey) =>
    invalid(key) ? (
      <FieldError id={`steps-${key}-error`}>{errors[key]}</FieldError>
    ) : null;

  const result =
    direction === "steps_to_distance"
      ? calculateStepsToDistance({
          steps: Number(stepsText),
          heightCm,
          sex,
          mode: activityMode,
          customStepLengthCm,
          weightKg,
        })
      : calculateDistanceToSteps({
          distance: distance.kilometers ?? NaN,
          unit: "km",
          heightCm,
          sex,
          mode: activityMode,
          customStepLengthCm,
          weightKg,
        });

  const referenceRows = buildStepsReferenceTable({
    heightCm,
    sex,
    mode: activityMode,
    customStepLengthCm,
    weightKg,
  });

  const handleHeightUnitChange = (next: HeightUnit) => {
    if (next === heightUnit) return;
    if (next === "metric") {
      setHeight((current) => ({
        ...current,
        text:
          current.centimeters == null ? "" : displayNumber(current.centimeters),
      }));
    } else {
      setHeight((current) => {
        if (current.centimeters == null || current.centimeters <= 0)
          return { ...current, feet: "", inches: "" };
        const totalInches = current.centimeters / CM_PER_INCH;
        let feet = Math.floor(totalInches / 12);
        if (Number((totalInches - feet * 12).toFixed(2)) === 12) {
          feet += 1;
        }
        return {
          ...current,
          feet: String(feet),
          inches: displayMeasurement(
            Math.max(0, totalInches - feet * 12),
            MIN_HEIGHT_CM / CM_PER_INCH - feet * 12,
            MAX_HEIGHT_CM / CM_PER_INCH - feet * 12,
          ),
        };
      });
    }
    setCustomStep((current) => ({
      ...current,
      text:
        current.centimeters == null
          ? ""
          : displayMeasurement(
              next === "metric"
                ? current.centimeters
                : current.centimeters / CM_PER_INCH,
              MIN_STEP_LENGTH_CM / (next === "metric" ? 1 : CM_PER_INCH),
              MAX_STEP_LENGTH_CM / (next === "metric" ? 1 : CM_PER_INCH),
            ),
    }));
    setHeightUnit(next);
  };

  const handleWeightUnitChange = (next: WeightUnit) => {
    if (next === weightUnit) return;
    setWeight((current) => ({
      ...current,
      text:
        current.kilograms == null
          ? ""
          : displayMeasurement(
              next === "kg"
                ? current.kilograms
                : current.kilograms * LBS_PER_KG,
              MIN_WEIGHT_KG * (next === "kg" ? 1 : LBS_PER_KG),
              MAX_WEIGHT_KG * (next === "kg" ? 1 : LBS_PER_KG),
            ),
    }));
    setWeightUnit(next);
  };

  const handleDistanceUnitChange = (next: DistanceUnit) => {
    if (next === distanceUnit) return;
    setDistance((current) => ({
      ...current,
      text:
        current.kilometers == null
          ? ""
          : displayNumber(
              next === "km"
                ? current.kilometers
                : current.kilometers / KM_PER_MILE,
            ),
    }));
    setDistanceUnit(next);
  };

  const handleDirectionChange = (next: Direction) => {
    if (next === direction) return;
    if (result) {
      if (next === "distance_to_steps") {
        setDistance({
          text: displayNumber(
            distanceUnit === "km" ? result.kilometers : result.miles,
          ),
          kilometers: result.kilometers,
        });
      } else {
        setStepsText(String(result.steps));
      }
    }
    setDirection(next);
  };

  return (
    <>
      <div className={styles.workbench}>
        <section
          className={styles.panel}
          aria-labelledby="steps-calculator-title"
        >
          <div className={styles.panelHead}>
            <h2 id="steps-calculator-title" className={styles.panelTitle}>
              Step Converter
            </h2>
            <ToolChoiceGroup
              label="Height and step length unit"
              value={heightUnit}
              onValueChange={(v) => handleHeightUnitChange(v as HeightUnit)}
              options={[
                { value: "imperial", label: "ft / in" },
                { value: "metric", label: "cm" },
              ]}
            />
          </div>

          <ToolChoiceGroup
            label="Conversion direction"
            value={direction}
            onValueChange={(value) => handleDirectionChange(value as Direction)}
            fullWidth
            options={[
              { value: "steps_to_distance", label: "Steps → Distance" },
              { value: "distance_to_steps", label: "Distance → Steps" },
            ]}
          />

          {direction === "steps_to_distance" ? (
            <Field data-invalid={invalid("steps")}>
              <FieldLabel htmlFor="steps-count-input">Step count</FieldLabel>
              <Input
                id="steps-count-input"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                max={Number.MAX_SAFE_INTEGER}
                value={stepsText}
                aria-invalid={invalid("steps")}
                aria-describedby={
                  invalid("steps") ? "steps-steps-error" : undefined
                }
                onBlur={() => validate("steps")}
                onChange={(e) => {
                  clearError("steps");
                  setStepsText(e.target.value);
                }}
              />
              {errorMessage("steps")}
              <div className={styles.presetRow} aria-label="Common step counts">
                {STEP_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={styles.presetChip}
                    data-active={activeStepsNum === preset}
                    onClick={() => setStepsText(String(preset))}
                  >
                    {preset.toLocaleString("en-US")}
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <Field data-invalid={invalid("distance")}>
              <div className={styles.fieldRowHead}>
                <FieldLabel htmlFor="distance-input">
                  Target distance
                </FieldLabel>
                <ToolChoiceGroup
                  label="Distance unit"
                  value={distanceUnit}
                  onValueChange={(v) =>
                    handleDistanceUnitChange(v as DistanceUnit)
                  }
                  options={[
                    { value: "mi", label: "mi" },
                    { value: "km", label: "km" },
                  ]}
                />
              </div>
              <Input
                id="distance-input"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={distance.text}
                aria-invalid={invalid("distance")}
                aria-describedby={
                  invalid("distance") ? "steps-distance-error" : undefined
                }
                onBlur={() => validate("distance")}
                onChange={(e) => {
                  clearError("distance");
                  const raw = readNumber(e.target.value);
                  const kilometers =
                    raw == null
                      ? null
                      : raw * (distanceUnit === "mi" ? KM_PER_MILE : 1);
                  setDistance({
                    text: e.target.value,
                    kilometers:
                      kilometers != null && Number.isFinite(kilometers)
                        ? kilometers
                        : null,
                  });
                }}
              />
              {errorMessage("distance")}
            </Field>
          )}

          <Field>
            <FieldLabel>Activity &amp; pace</FieldLabel>
            <div className={styles.activityGrid}>
              <ToolChoiceGroup
                label="Activity and pace"
                value={activityMode}
                presentation="chips"
                onValueChange={(value) =>
                  setActivityMode(value as StepActivityMode)
                }
                options={ACTIVITY_PRESETS.map((preset) => ({
                  value: preset.id,
                  label: (
                    <span className={styles.activityLabel}>
                      <span className={styles.activityName}>
                        {preset.shortLabel}
                      </span>
                      <span className={styles.activityMeta}>
                        {preset.speedMph.toFixed(1)} mph /{" "}
                        {preset.speedKph.toFixed(1)} km/h
                      </span>
                    </span>
                  ),
                }))}
              />
            </div>
          </Field>

          <Field
            data-invalid={invalid(useCustomStep ? "customStep" : "height")}
          >
            <div className={styles.fieldRowHead}>
              <FieldLabel>Step length source</FieldLabel>
              <ToolChoiceGroup
                label="Step length source"
                value={useCustomStep ? "custom" : "height"}
                onValueChange={(v) => setUseCustomStep(v === "custom")}
                options={[
                  { value: "height", label: "By height" },
                  { value: "custom", label: "Custom" },
                ]}
              />
            </div>

            {!useCustomStep ? (
              <>
                {heightUnit === "imperial" ? (
                  <div className={styles.twoColInputs}>
                    <div>
                      <FieldLabel htmlFor="height-ft-input">Feet</FieldLabel>
                      <Input
                        id="height-ft-input"
                        type="number"
                        inputMode="numeric"
                        min="3"
                        max="7"
                        value={height.feet}
                        aria-invalid={invalid("height")}
                        aria-describedby={
                          invalid("height") ? "steps-height-error" : undefined
                        }
                        onBlur={() => validate("height")}
                        onChange={(e) => {
                          clearError("height");
                          setHeight((current) => ({
                            ...current,
                            feet: e.target.value,
                            centimeters: readImperialHeight(
                              e.target.value,
                              current.inches,
                            ),
                          }));
                        }}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="height-in-input">Inches</FieldLabel>
                      <Input
                        id="height-in-input"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max="11.99"
                        step="any"
                        value={height.inches}
                        aria-invalid={invalid("height")}
                        aria-describedby={
                          invalid("height") ? "steps-height-error" : undefined
                        }
                        onBlur={() => validate("height")}
                        onChange={(e) => {
                          clearError("height");
                          setHeight((current) => ({
                            ...current,
                            inches: e.target.value,
                            centimeters: readImperialHeight(
                              current.feet,
                              e.target.value,
                            ),
                          }));
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <Input
                    id="height-cm-input"
                    aria-label="Height in centimeters"
                    type="number"
                    inputMode="decimal"
                    min="120"
                    max="240"
                    step="any"
                    value={height.text}
                    aria-invalid={invalid("height")}
                    aria-describedby={
                      invalid("height") ? "steps-height-error" : undefined
                    }
                    onBlur={() => validate("height")}
                    onChange={(e) => {
                      clearError("height");
                      setHeight((current) => ({
                        ...current,
                        text: e.target.value,
                        centimeters: readNumber(e.target.value),
                      }));
                    }}
                  />
                )}
                {errorMessage("height")}

                <ToolChoiceGroup
                  label="Default stride profile"
                  value={sex}
                  onValueChange={(v) => setSex(v as StepSex)}
                  options={[
                    { value: "female", label: "Female" },
                    { value: "average", label: "Average" },
                    { value: "male", label: "Male" },
                  ]}
                />
              </>
            ) : (
              <Input
                id="custom-step-input"
                aria-label={
                  heightUnit === "imperial"
                    ? "Step length in inches"
                    : "Step length in centimeters"
                }
                type="number"
                inputMode="decimal"
                min={
                  heightUnit === "imperial"
                    ? MIN_STEP_LENGTH_CM / CM_PER_INCH
                    : MIN_STEP_LENGTH_CM
                }
                max={
                  heightUnit === "imperial"
                    ? MAX_STEP_LENGTH_CM / CM_PER_INCH
                    : MAX_STEP_LENGTH_CM
                }
                step="any"
                value={customStep.text}
                aria-invalid={invalid("customStep")}
                aria-describedby={
                  invalid("customStep") ? "steps-customStep-error" : undefined
                }
                onBlur={() => validate("customStep")}
                onChange={(e) => {
                  clearError("customStep");
                  const raw = readNumber(e.target.value);
                  setCustomStep({
                    text: e.target.value,
                    centimeters:
                      raw == null
                        ? null
                        : raw * (heightUnit === "imperial" ? CM_PER_INCH : 1),
                  });
                }}
                placeholder={heightUnit === "imperial" ? "28 in" : "71 cm"}
              />
            )}
            {useCustomStep ? errorMessage("customStep") : null}
          </Field>

          <Field data-invalid={invalid("weight")}>
            <div className={styles.fieldRowHead}>
              <FieldLabel htmlFor="weight-input">
                Body weight (for calories)
              </FieldLabel>
              <ToolChoiceGroup
                label="Weight unit"
                value={weightUnit}
                onValueChange={(v) => handleWeightUnitChange(v as WeightUnit)}
                options={[
                  { value: "lbs", label: "lbs" },
                  { value: "kg", label: "kg" },
                ]}
              />
            </div>
            <Input
              id="weight-input"
              type="number"
              inputMode="decimal"
              min={
                weightUnit === "kg" ? MIN_WEIGHT_KG : MIN_WEIGHT_KG * LBS_PER_KG
              }
              max={
                weightUnit === "kg" ? MAX_WEIGHT_KG : MAX_WEIGHT_KG * LBS_PER_KG
              }
              step="any"
              value={weight.text}
              aria-invalid={invalid("weight")}
              aria-describedby={
                invalid("weight") ? "steps-weight-error" : undefined
              }
              onBlur={() => validate("weight")}
              onChange={(e) => {
                clearError("weight");
                const raw = readNumber(e.target.value);
                setWeight({
                  text: e.target.value,
                  kilograms:
                    raw == null
                      ? null
                      : weightUnit === "lbs"
                        ? raw / LBS_PER_KG
                        : raw,
                });
              }}
            />
            {errorMessage("weight")}
          </Field>
        </section>

        <div className={styles.resultsCol} aria-live="polite">
          <div className={styles.resultGrid}>
            <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
              <span className={styles.metricLabel}>
                {direction === "steps_to_distance"
                  ? "Distance (Miles)"
                  : "Estimated Steps"}
              </span>
              <span className={styles.metricValue}>
                {result
                  ? direction === "steps_to_distance"
                    ? `${result.miles.toFixed(2)} mi`
                    : result.steps.toLocaleString("en-US")
                  : "—"}
              </span>
              <span className={styles.metricSub}>
                {result
                  ? direction === "steps_to_distance"
                    ? `${result.steps.toLocaleString("en-US")} steps`
                    : `${result.miles.toFixed(2)} mi / ${result.kilometers.toFixed(2)} km`
                  : "Enter a valid number"}
              </span>
            </div>

            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Kilometers</span>
              <span className={styles.metricValue}>
                {result ? `${result.kilometers.toFixed(2)} km` : "—"}
              </span>
              <span className={styles.metricSub}>
                {result
                  ? `${result.stepsPerKm.toLocaleString("en-US")} steps / km`
                  : "Metric distance"}
              </span>
            </div>

            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Estimated Time</span>
              <span className={styles.metricValue}>
                {result ? formatDurationMinutes(result.durationMinutes) : "—"}
              </span>
              <span className={styles.metricSub}>
                {result
                  ? `${result.speedMph.toFixed(1)} mph · ~${result.cadenceSpm} spm`
                  : "At selected pace"}
              </span>
            </div>

            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Calories Burned</span>
              <span className={styles.metricValue}>
                {result ? `~${result.caloriesGross} kcal` : "—"}
              </span>
              <span className={styles.metricSub}>
                {result
                  ? `~${result.caloriesNet} kcal net above rest`
                  : "MET-based estimate"}
              </span>
            </div>
          </div>

          <dl className={styles.summaryStrip}>
            <div>
              <dt>Steps per mile</dt>
              <dd>
                {result ? result.stepsPerMile.toLocaleString("en-US") : "—"}
              </dd>
            </div>
            <div>
              <dt>Step length</dt>
              <dd>
                {result
                  ? `${result.stepLengthInches.toFixed(1)} in (${Math.round(result.stepLengthCm)} cm)`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Speed</dt>
              <dd>
                {result
                  ? `${result.speedMph.toFixed(1)} mph / ${result.speedKph.toFixed(1)} km/h`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Cadence</dt>
              <dd>{result ? `~${result.cadenceSpm} steps/min` : "—"}</dd>
            </div>
          </dl>

          <div className={styles.calloutLink}>
            <span>
              Looking specifically at a 5,000-step daily goal (walking pad,
              30-minute pace, calories, and whether 5,000 steps is enough)?
            </span>
            <a href={blog5kHref}>Read the complete 5,000 steps guide →</a>
          </div>
        </div>
      </div>

      <section id="steps-chart" className={styles.section}>
        <h2 id="steps-chart-title" className={styles.sectionTitle}>
          Steps to Miles Conversion Chart (Personalized to Your Settings)
        </h2>
        <p className={styles.sectionLead}>
          This table updates automatically using your current height or custom
          step length, activity pace, and body weight. Highlighted rows show
          5,000 steps (a practical daily baseline) and 10,000 steps.
        </p>
        <div
          className={styles.tableWrap}
          role="region"
          tabIndex={0}
          aria-labelledby="steps-chart-title"
        >
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Steps</th>
                <th scope="col">Miles</th>
                <th scope="col">Kilometers</th>
                <th scope="col">Est. Time</th>
                <th scope="col">Calories (Total)</th>
                <th scope="col">Calories (Net)</th>
              </tr>
            </thead>
            <tbody>
              {referenceRows.map((row) => (
                <tr
                  key={row.steps}
                  className={row.highlight ? styles.highlightRow : undefined}
                >
                  <th scope="row">
                    {row.steps === 5000 || row.steps === 10000 ? (
                      <Link
                        href={
                          row.steps === 5000
                            ? blog5kHref
                            : "/blog/how-many-miles-is-10000-steps"
                        }
                        className={styles.tableLink}
                      >
                        {row.steps.toLocaleString("en-US")} steps
                      </Link>
                    ) : (
                      `${row.steps.toLocaleString("en-US")} steps`
                    )}
                  </th>
                  <td>{row.miles.toFixed(2)} mi</td>
                  <td>{row.kilometers.toFixed(2)} km</td>
                  <td>{formatDurationMinutes(row.durationMinutes)}</td>
                  <td>~{row.caloriesGross} kcal</td>
                  <td>~{row.caloriesNet} kcal</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="height-chart" className={styles.section}>
        <h2 id="height-chart-title" className={styles.sectionTitle}>
          5,000 &amp; 10,000 Steps to Miles by Height
        </h2>
        <p className={styles.sectionLead}>
          Taller walkers take longer steps, so the same 5,000-step count covers
          more ground. Running lengthens stride further because of the flight
          phase, adding roughly 45–50% more distance per 5,000 steps than
          everyday walking.
        </p>
        <div
          className={styles.tableWrap}
          role="region"
          tabIndex={0}
          aria-labelledby="height-chart-title"
        >
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Height</th>
                <th scope="col">5,000 Steps (Walk)</th>
                <th scope="col">5,000 Steps (km)</th>
                <th scope="col">5,000 Steps (Run)</th>
                <th scope="col">10,000 Steps (Walk)</th>
                <th scope="col">Steps / Mile (Walk)</th>
              </tr>
            </thead>
            <tbody>
              {HEIGHT_REFERENCE_ROWS.map((row) => (
                <tr key={row.heightCm}>
                  <th scope="row">{row.heightLabel}</th>
                  <td>{row.walk5kMiles.toFixed(2)} mi</td>
                  <td>{row.walk5kKm.toFixed(2)} km</td>
                  <td>{row.run5kMiles.toFixed(2)} mi</td>
                  <td>{row.walk10kMiles.toFixed(2)} mi</td>
                  <td>{row.stepsPerMileWalk.toLocaleString("en-US")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
