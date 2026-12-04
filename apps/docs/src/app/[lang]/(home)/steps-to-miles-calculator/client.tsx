"use client";

import { useState } from "react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  ACTIVITY_PRESETS,
  CM_PER_INCH,
  LBS_PER_KG,
  STEP_PRESETS,
  buildHeightReferenceTable,
  buildStepsReferenceTable,
  calculateDistanceToSteps,
  calculateStepsToDistance,
  cmToFeetInches,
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

export function StepsToMilesClient({
  blog5kHref,
}: {
  blog5kHref: string;
}) {
  const [direction, setDirection] = useState<Direction>("steps_to_distance");
  const [stepsText, setStepsText] = useState("5000");
  const [distanceText, setDistanceText] = useState("2.25");
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("mi");

  const [activityMode, setActivityMode] =
    useState<StepActivityMode>("average_walk");
  const [sex, setSex] = useState<StepSex>("average");

  const [heightUnit, setHeightUnit] = useState<HeightUnit>("imperial");
  const [heightFeet, setHeightFeet] = useState("5");
  const [heightInches, setHeightInches] = useState("7");
  const [heightCmText, setHeightCmText] = useState("170");

  const [useCustomStep, setUseCustomStep] = useState(false);
  const [customStepText, setCustomStepText] = useState("28");

  const [weightUnit, setWeightUnit] = useState<WeightUnit>("lbs");
  const [weightText, setWeightText] = useState("160");

  const heightCm =
    heightUnit === "imperial"
      ? feetInchesToCm(Number(heightFeet || 0), Number(heightInches || 0))
      : Number(heightCmText || 170);

  const safeHeightCm =
    Number.isFinite(heightCm) && heightCm >= 120 ? heightCm : 170;

  const customStepLengthCm = (() => {
    if (!useCustomStep) return null;
    const raw = Number(customStepText);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return heightUnit === "imperial" ? raw * CM_PER_INCH : raw;
  })();

  const weightKg = (() => {
    const raw = Number(weightText);
    if (!Number.isFinite(raw) || raw <= 0) return 72;
    return weightUnit === "lbs" ? raw / LBS_PER_KG : raw;
  })();

  const result =
    direction === "steps_to_distance"
      ? calculateStepsToDistance({
          steps: Number(stepsText),
          heightCm: safeHeightCm,
          sex,
          mode: activityMode,
          customStepLengthCm,
          weightKg,
        })
      : calculateDistanceToSteps({
          distance: Number(distanceText),
          unit: distanceUnit,
          heightCm: safeHeightCm,
          sex,
          mode: activityMode,
          customStepLengthCm,
          weightKg,
        });

  const referenceRows = buildStepsReferenceTable({
    heightCm: safeHeightCm,
    sex,
    mode: activityMode,
    customStepLengthCm,
    weightKg,
  });

  const handleHeightUnitChange = (next: HeightUnit) => {
    if (next === heightUnit) return;
    if (next === "metric") {
      setHeightCmText(String(Math.round(safeHeightCm)));
      if (useCustomStep) {
        const inches = Number(customStepText);
        if (Number.isFinite(inches) && inches > 0) {
          setCustomStepText((inches * CM_PER_INCH).toFixed(1));
        }
      }
    } else {
      const { feet, inches } = cmToFeetInches(safeHeightCm);
      setHeightFeet(String(feet));
      setHeightInches(String(inches));
      if (useCustomStep) {
        const cm = Number(customStepText);
        if (Number.isFinite(cm) && cm > 0) {
          setCustomStepText((cm / CM_PER_INCH).toFixed(1));
        }
      }
    }
    setHeightUnit(next);
  };

  const handleWeightUnitChange = (next: WeightUnit) => {
    if (next === weightUnit) return;
    const raw = Number(weightText);
    if (Number.isFinite(raw) && raw > 0) {
      const converted = next === "kg" ? raw / LBS_PER_KG : raw * LBS_PER_KG;
      setWeightText(String(Math.round(converted)));
    }
    setWeightUnit(next);
  };

  const activeStepsNum = Number(stepsText);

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

          <div
            className={styles.modeTabs}
            role="tablist"
            aria-label="Conversion direction"
          >
            <button
              type="button"
              role="tab"
              aria-selected={direction === "steps_to_distance"}
              data-active={direction === "steps_to_distance"}
              className={styles.modeTab}
              onClick={() => setDirection("steps_to_distance")}
            >
              Steps → Miles
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={direction === "distance_to_steps"}
              data-active={direction === "distance_to_steps"}
              className={styles.modeTab}
              onClick={() => setDirection("distance_to_steps")}
            >
              Miles → Steps
            </button>
          </div>

          {direction === "steps_to_distance" ? (
            <Field>
              <FieldLabel htmlFor="steps-count-input">Step count</FieldLabel>
              <Input
                id="steps-count-input"
                type="number"
                inputMode="numeric"
                min="1"
                step="100"
                value={stepsText}
                onChange={(e) => setStepsText(e.target.value)}
              />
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
            <Field>
              <div className={styles.fieldRowHead}>
                <FieldLabel htmlFor="distance-input">Target distance</FieldLabel>
                <ToolChoiceGroup
                  label="Distance unit"
                  value={distanceUnit}
                  onValueChange={(v) => setDistanceUnit(v as DistanceUnit)}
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
                min="0.1"
                step="0.25"
                value={distanceText}
                onChange={(e) => setDistanceText(e.target.value)}
              />
            </Field>
          )}

          <Field>
            <FieldLabel>Activity &amp; pace</FieldLabel>
            <div
              className={styles.activityGrid}
              role="radiogroup"
              aria-label="Activity and pace"
            >
              {ACTIVITY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={activityMode === preset.id}
                  data-active={activityMode === preset.id}
                  className={styles.activityBtn}
                  onClick={() => setActivityMode(preset.id)}
                >
                  <span className={styles.activityName}>
                    {preset.shortLabel}
                  </span>
                  <span className={styles.activityMeta}>
                    {preset.speedMph.toFixed(1)} mph / {preset.speedKph.toFixed(1)} km/h
                  </span>
                </button>
              ))}
            </div>
          </Field>

          <Field>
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
                        min="4"
                        max="7"
                        value={heightFeet}
                        onChange={(e) => setHeightFeet(e.target.value)}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="height-in-input">Inches</FieldLabel>
                      <Input
                        id="height-in-input"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="11"
                        value={heightInches}
                        onChange={(e) => setHeightInches(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <Input
                    id="height-cm-input"
                    aria-label="Height in centimeters"
                    type="number"
                    inputMode="numeric"
                    min="120"
                    max="240"
                    value={heightCmText}
                    onChange={(e) => setHeightCmText(e.target.value)}
                  />
                )}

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
                min="12"
                max="150"
                step="0.5"
                value={customStepText}
                onChange={(e) => setCustomStepText(e.target.value)}
                placeholder={heightUnit === "imperial" ? "28 in" : "71 cm"}
              />
            )}
          </Field>

          <Field>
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
              inputMode="numeric"
              min="65"
              max="500"
              value={weightText}
              onChange={(e) => setWeightText(e.target.value)}
            />
          </Field>
        </section>

        <div className={styles.resultsCol} aria-live="polite">
          <div className={styles.resultGrid}>
            <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
              <span className={styles.metricLabel}>
                {direction === "steps_to_distance" ? "Distance (Miles)" : "Estimated Steps"}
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
        <h2 className={styles.sectionTitle}>
          Steps to Miles Conversion Chart (Personalized to Your Settings)
        </h2>
        <p className={styles.sectionLead}>
          This table updates automatically using your current height or custom
          step length, activity pace, and body weight. Highlighted rows show
          5,000 steps (a practical daily baseline) and 10,000 steps.
        </p>
        <div className={styles.tableWrap}>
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
                    {row.steps === 5000 ? (
                      <a href={blog5kHref} className={styles.tableLink}>
                        {row.steps.toLocaleString("en-US")} steps
                      </a>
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
        <h2 className={styles.sectionTitle}>
          5,000 &amp; 10,000 Steps to Miles by Height
        </h2>
        <p className={styles.sectionLead}>
          Taller walkers take longer steps, so the same 5,000-step count covers
          more ground. Running lengthens stride further because of the flight
          phase, adding roughly 45–50% more distance per 5,000 steps than
          everyday walking.
        </p>
        <div className={styles.tableWrap}>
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
