"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, Link2, Printer, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { ToolTabsList } from "@/components/ToolTabsList";
import formStyles from "@/components/tool-form-controls.module.css";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useCommittedFields } from "@/lib/use-committed-fields";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import { trackToolEvent } from "@/lib/tool-analytics";
import {
  DEFAULT_STRIDE_METERS,
  DISTANCE_PRESETS_KM,
  DISTANCE_PRESETS_MI,
  DURATION_PRESETS_MIN,
  MAX_DISTANCE_KM,
  MAX_DISTANCE_MI,
  MAX_DURATION_MIN,
  MAX_GRADE_PERCENT,
  MAX_HEIGHT_CM,
  MAX_PACK_KG,
  MAX_PACK_LBS,
  MAX_SPEED_KPH,
  MAX_SPEED_MPH,
  MAX_STEPS,
  MAX_STRIDE_INCHES,
  MAX_STRIDE_METERS,
  MAX_WEIGHT_KG,
  MAX_WEIGHT_LBS,
  MIN_DISTANCE_KM,
  MIN_DISTANCE_MI,
  MIN_DURATION_MIN,
  MIN_GRADE_PERCENT,
  MIN_HEIGHT_CM,
  MIN_PACK_WEIGHT,
  MIN_SPEED_KPH,
  MIN_SPEED_MPH,
  MIN_STEPS,
  MIN_STRIDE_INCHES,
  MIN_STRIDE_METERS,
  MIN_WEIGHT_KG,
  MIN_WEIGHT_LBS,
  PACK_PRESETS_KG,
  PACK_PRESETS_LBS,
  SPEED_PRESETS,
  STEPS_PRESETS,
  TERRAIN_PRESETS,
  calculateWalkingCalories,
  cmToFeetInches,
  createDefaultWalkingQueryState,
  feetInchesToCm,
  inchesToMeters,
  kgToLbs,
  kmToMiles,
  kphToMph,
  lbsToKg,
  metersToInches,
  milesToKm,
  mphToKph,
  parseWalkingQuery,
  serializeWalkingQuery,
  strideMetersFromHeightCm,
  type DistanceUnit,
  type HeightUnit,
  type SpeedUnit,
  type StrideSource,
  type StrideUnit,
  type WalkingInputMode,
  type WalkingQueryState,
  type WalkingUnitSystem,
  type WeightUnit,
} from "@/lib/walking-calories";
import styles from "./walking-calorie-calculator.module.css";

function parseFinite(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function formatClean(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "";
  return String(Number(value.toFixed(decimals)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function WalkingCalorieClient({
  stepsCalculatorHref,
  unitSystem = "imperial",
}: {
  stepsCalculatorHref: string;
  unitSystem?: WalkingUnitSystem;
}) {
  const t = useTranslations("walkingCalorieCalculator.client");
  const [state, setState] = useState<WalkingQueryState>(() =>
    createDefaultWalkingQueryState(unitSystem),
  );
  const [urlReady, setUrlReady] = useState(false);
  const committed = useCommittedFields();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">(
    "idle",
  );
  const [linkCopied, setLinkCopied] = useState(false);

  useLayoutEffect(() => {
    const search = window.location.search;
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if (search) {
      setState(parseWalkingQuery(search, unitSystem));
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [unitSystem]);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeWalkingQuery(state, unitSystem);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, unitSystem, urlReady]);

  const weightMin =
    state.weightUnit === "kg" ? MIN_WEIGHT_KG : MIN_WEIGHT_LBS;
  const weightMax =
    state.weightUnit === "kg" ? MAX_WEIGHT_KG : MAX_WEIGHT_LBS;
  const packMax = state.weightUnit === "kg" ? MAX_PACK_KG : MAX_PACK_LBS;
  const distanceMin =
    state.distanceUnit === "km" ? MIN_DISTANCE_KM : MIN_DISTANCE_MI;
  const distanceMax =
    state.distanceUnit === "km" ? MAX_DISTANCE_KM : MAX_DISTANCE_MI;
  const speedMin = state.speedUnit === "kph" ? MIN_SPEED_KPH : MIN_SPEED_MPH;
  const speedMax = state.speedUnit === "kph" ? MAX_SPEED_KPH : MAX_SPEED_MPH;
  const strideMin =
    state.strideUnit === "m" ? MIN_STRIDE_METERS : MIN_STRIDE_INCHES;
  const strideMax =
    state.strideUnit === "m" ? MAX_STRIDE_METERS : MAX_STRIDE_INCHES;

  const weightVal = parseFinite(state.weightText);
  const weightInvalid =
    weightVal == null || weightVal < weightMin || weightVal > weightMax;
  const showWeightError =
    weightInvalid && committed.isCommitted("weight", state.weightText);
  const weightErrorText = showWeightError
    ? t("errors.weight", {
        min: weightMin,
        max: weightMax,
        unit: t(`weightUnits.${state.weightUnit}`),
      })
    : null;

  const distanceVal = parseFinite(state.distanceText);
  const distanceInvalid =
    state.mode === "distance" &&
    (distanceVal == null ||
      distanceVal < distanceMin ||
      distanceVal > distanceMax);
  const showDistanceError =
    distanceInvalid && committed.isCommitted("distance", state.distanceText);
  const distanceErrorText = showDistanceError
    ? t("errors.distance", {
        min: distanceMin,
        max: distanceMax,
        unit: t(`distanceUnits.${state.distanceUnit}`),
      })
    : null;

  const durationVal = parseFinite(state.durationText);
  const durationInvalid =
    state.mode === "time" &&
    (durationVal == null ||
      durationVal < MIN_DURATION_MIN ||
      durationVal > MAX_DURATION_MIN);
  const showDurationError =
    durationInvalid && committed.isCommitted("duration", state.durationText);
  const durationErrorText = showDurationError
    ? t("errors.duration", {
        min: MIN_DURATION_MIN,
        max: MAX_DURATION_MIN,
      })
    : null;

  const stepsVal = parseFinite(state.stepsText);
  const stepsInvalid =
    state.mode === "steps" &&
    (stepsVal == null ||
      !Number.isInteger(stepsVal) ||
      stepsVal < MIN_STEPS ||
      stepsVal > MAX_STEPS);
  const showStepsError =
    stepsInvalid && committed.isCommitted("steps", state.stepsText);
  const stepsErrorText = showStepsError
    ? t("errors.steps", {
        min: MIN_STEPS.toLocaleString("en-US"),
        max: MAX_STEPS.toLocaleString("en-US"),
      })
    : null;

  const speedVal = parseFinite(state.speedText);
  const speedInvalid =
    speedVal == null || speedVal < speedMin || speedVal > speedMax;
  const showSpeedError =
    speedInvalid && committed.isCommitted("speed", state.speedText);
  const speedErrorText = showSpeedError
    ? t("errors.speed", {
        min: speedMin,
        max: speedMax,
        unit: t(`speedUnits.${state.speedUnit}`),
      })
    : null;

  const gradeVal = parseFinite(state.gradeText);
  const gradeInvalid =
    gradeVal == null ||
    gradeVal < MIN_GRADE_PERCENT ||
    gradeVal > MAX_GRADE_PERCENT;
  const showGradeError =
    gradeInvalid && committed.isCommitted("grade", state.gradeText);
  const gradeErrorText = showGradeError
    ? t("errors.incline", {
        min: MIN_GRADE_PERCENT,
        max: MAX_GRADE_PERCENT,
      })
    : null;

  const packVal = parseFinite(state.packText);
  const packInvalid =
    packVal == null || packVal < MIN_PACK_WEIGHT || packVal > packMax;
  const showPackError =
    packInvalid && committed.isCommitted("pack", state.packText);
  const packErrorText = showPackError
    ? t("errors.pack", {
        max: packMax,
        unit: t(`weightUnits.${state.weightUnit}`),
      })
    : null;

  const resolvedHeightCm = useMemo(() => {
    if (state.heightUnit === "metric") {
      return parseFinite(state.heightCmText);
    }
    const ft = parseFinite(state.heightFeetText);
    const inches = parseFinite(state.heightInchesText);
    if (
      ft == null ||
      inches == null ||
      !Number.isInteger(ft) ||
      ft < 0 ||
      inches < 0 ||
      inches >= 12
    ) {
      return null;
    }
    return feetInchesToCm(ft, inches);
  }, [
    state.heightUnit,
    state.heightCmText,
    state.heightFeetText,
    state.heightInchesText,
  ]);

  const heightKey =
    state.heightUnit === "metric"
      ? state.heightCmText
      : `${state.heightFeetText}:${state.heightInchesText}`;
  const heightInvalid =
    state.mode === "steps" &&
    state.strideSource === "height" &&
    (resolvedHeightCm == null ||
      resolvedHeightCm < MIN_HEIGHT_CM ||
      resolvedHeightCm > MAX_HEIGHT_CM);
  const showHeightError =
    heightInvalid && committed.isCommitted("height", heightKey);
  const heightErrorText = showHeightError
    ? state.heightUnit === "metric"
      ? t("errors.heightMetric")
      : t("errors.heightImperial")
    : null;

  const customStrideVal = parseFinite(state.customStrideText);
  const strideInvalid =
    state.mode === "steps" &&
    state.strideSource === "custom" &&
    (customStrideVal == null ||
      customStrideVal < strideMin ||
      customStrideVal > strideMax);
  const showStrideError =
    strideInvalid && committed.isCommitted("stride", state.customStrideText);
  const strideErrorText = showStrideError
    ? t("errors.stride", {
        min: strideMin,
        max: strideMax,
        unit: t(`strideUnits.${state.strideUnit}`),
      })
    : null;

  const activeStrideMeters = useMemo(() => {
    if (state.mode !== "steps" || state.strideSource === "default") {
      return DEFAULT_STRIDE_METERS;
    }
    if (state.strideSource === "height") {
      if (
        resolvedHeightCm == null ||
        resolvedHeightCm < MIN_HEIGHT_CM ||
        resolvedHeightCm > MAX_HEIGHT_CM
      ) {
        return null;
      }
      return strideMetersFromHeightCm(resolvedHeightCm);
    }
    if (
      customStrideVal == null ||
      customStrideVal < strideMin ||
      customStrideVal > strideMax
    ) {
      return null;
    }
    return state.strideUnit === "m"
      ? customStrideVal
      : inchesToMeters(customStrideVal);
  }, [
    state.mode,
    state.strideSource,
    state.strideUnit,
    resolvedHeightCm,
    customStrideVal,
    strideMin,
    strideMax,
  ]);

  const result = useMemo(() => {
    if (
      weightInvalid ||
      speedInvalid ||
      gradeInvalid ||
      packInvalid ||
      distanceInvalid ||
      durationInvalid ||
      stepsInvalid ||
      heightInvalid ||
      strideInvalid ||
      activeStrideMeters == null
    ) {
      return null;
    }

    const bodyWeightKg =
      state.weightUnit === "kg" ? weightVal! : lbsToKg(weightVal!);
    const packWeightKg =
      state.weightUnit === "kg" ? packVal! : lbsToKg(packVal!);
    const speedMph =
      state.speedUnit === "mph" ? speedVal! : kphToMph(speedVal!);
    const distanceMiles =
      state.mode === "distance"
        ? state.distanceUnit === "mi"
          ? distanceVal!
          : kmToMiles(distanceVal!)
        : undefined;

    return calculateWalkingCalories({
      mode: state.mode,
      bodyWeightKg,
      packWeightKg,
      speedMph,
      gradePercent: gradeVal!,
      distanceMiles,
      durationMinutes: state.mode === "time" ? durationVal! : undefined,
      steps: state.mode === "steps" ? stepsVal! : undefined,
      strideMeters: activeStrideMeters,
    });
  }, [
    weightInvalid,
    speedInvalid,
    gradeInvalid,
    packInvalid,
    distanceInvalid,
    durationInvalid,
    stepsInvalid,
    heightInvalid,
    strideInvalid,
    activeStrideMeters,
    state.weightUnit,
    state.speedUnit,
    state.mode,
    state.distanceUnit,
    weightVal,
    packVal,
    speedVal,
    gradeVal,
    distanceVal,
    durationVal,
    stepsVal,
  ]);

  useInstantToolAnalytics(
    "walking_calorie_calculator",
    `walking_calorie_${state.mode}`,
    Boolean(result),
  );

  const firstVisibleError =
    weightErrorText ??
    distanceErrorText ??
    durationErrorText ??
    stepsErrorText ??
    heightErrorText ??
    strideErrorText ??
    speedErrorText ??
    gradeErrorText ??
    packErrorText ??
    "";

  function formatDuration(minutes: number): string {
    const rounded = Math.round(minutes);
    if (rounded < 1) return t("durationUnderMinute");
    if (rounded < 60) return t("durationMinutesOnly", { minutes: rounded });
    const hours = Math.floor(rounded / 60);
    const rem = rounded % 60;
    return rem === 0
      ? t("durationHoursOnly", { hours })
      : t("durationHoursMinutes", { hours, minutes: rem });
  }

  function handleWeightUnitChange(nextUnit: WeightUnit) {
    if (nextUnit === state.weightUnit) return;
    setState((current) => {
      const w = parseFinite(current.weightText);
      const pk = parseFinite(current.packText);
      const nextWeight =
        w == null
          ? nextUnit === "kg"
            ? "70"
            : "155"
          : formatClean(
              nextUnit === "kg"
                ? clamp(lbsToKg(w), MIN_WEIGHT_KG, MAX_WEIGHT_KG)
                : clamp(kgToLbs(w), MIN_WEIGHT_LBS, MAX_WEIGHT_LBS),
              0,
            );
      const nextPack =
        pk == null
          ? "0"
          : formatClean(
              nextUnit === "kg"
                ? clamp(lbsToKg(pk), 0, MAX_PACK_KG)
                : clamp(kgToLbs(pk), 0, MAX_PACK_LBS),
              pk === 0 ? 0 : 1,
            );
      return {
        ...current,
        weightUnit: nextUnit,
        weightText: nextWeight,
        packText: nextPack,
      };
    });
  }

  function handleDistanceUnitChange(nextUnit: DistanceUnit) {
    if (nextUnit === state.distanceUnit) return;
    setState((current) => {
      const d = parseFinite(current.distanceText);
      const nextDist =
        d == null
          ? nextUnit === "km"
            ? "5.0"
            : "3.0"
          : formatClean(
              nextUnit === "km"
                ? clamp(milesToKm(d), MIN_DISTANCE_KM, MAX_DISTANCE_KM)
                : clamp(kmToMiles(d), MIN_DISTANCE_MI, MAX_DISTANCE_MI),
              2,
            );
      return {
        ...current,
        distanceUnit: nextUnit,
        distanceText: nextDist,
      };
    });
  }

  function handleSpeedUnitChange(nextUnit: SpeedUnit) {
    if (nextUnit === state.speedUnit) return;
    setState((current) => {
      const s = parseFinite(current.speedText);
      const nextSpeed =
        s == null
          ? nextUnit === "kph"
            ? "5.1"
            : "3.2"
          : formatClean(
              nextUnit === "kph"
                ? clamp(mphToKph(s), MIN_SPEED_KPH, MAX_SPEED_KPH)
                : clamp(kphToMph(s), MIN_SPEED_MPH, MAX_SPEED_MPH),
              1,
            );
      return {
        ...current,
        speedUnit: nextUnit,
        speedText: nextSpeed,
      };
    });
  }

  function handleHeightUnitChange(nextUnit: HeightUnit) {
    if (nextUnit === state.heightUnit) return;
    setState((current) => {
      if (nextUnit === "metric") {
        const ft = parseFinite(current.heightFeetText) ?? 5;
        const inches = parseFinite(current.heightInchesText) ?? 8;
        const cm = clamp(
          Math.round(feetInchesToCm(ft, inches)),
          MIN_HEIGHT_CM,
          MAX_HEIGHT_CM,
        );
        return { ...current, heightUnit: "metric", heightCmText: String(cm) };
      }
      const cm = parseFinite(current.heightCmText) ?? 173;
      const { feet, inches } = cmToFeetInches(
        clamp(cm, MIN_HEIGHT_CM, MAX_HEIGHT_CM),
      );
      return {
        ...current,
        heightUnit: "imperial",
        heightFeetText: String(feet),
        heightInchesText: String(inches),
      };
    });
  }

  function handleStrideUnitChange(nextUnit: StrideUnit) {
    if (nextUnit === state.strideUnit) return;
    setState((current) => {
      const val = parseFinite(current.customStrideText);
      const nextVal =
        val == null
          ? nextUnit === "m"
            ? "0.72"
            : "28.3"
          : nextUnit === "m"
            ? formatClean(
                clamp(inchesToMeters(val), MIN_STRIDE_METERS, MAX_STRIDE_METERS),
                2,
              )
            : formatClean(
                clamp(
                  metersToInches(val),
                  MIN_STRIDE_INCHES,
                  MAX_STRIDE_INCHES,
                ),
                1,
              );
      return {
        ...current,
        strideUnit: nextUnit,
        customStrideText: nextVal,
      };
    });
  }

  async function handleCopySummary() {
    if (!result) return;
    const summaryText = t("summaryClipboard", {
      gross: Math.round(result.grossKcal),
      net: Math.round(result.netKcal),
      distance: t("distanceSummaryValue", {
        miles: result.distanceMiles.toFixed(2),
        km: result.distanceKm.toFixed(2),
      }),
      duration: formatDuration(result.durationMinutes),
      steps: result.estimatedSteps.toLocaleString("en-US"),
      speed: state.speedText,
      speedUnit: t(`speedUnits.${state.speedUnit}`),
      grade: state.gradeText,
      pack: state.packText,
      weightUnit: t(`weightUnits.${state.weightUnit}`),
    });
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopyStatus("copied");
      trackToolEvent("tool_result_copied", "walking_calorie_calculator", {
        action: "walking_calorie_summary",
      });
      window.setTimeout(() => setCopyStatus("idle"), 2000);
    } catch {
      setCopyStatus("error");
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      trackToolEvent("tool_result_copied", "walking_calorie_calculator", {
        action: "walking_calorie_link",
      });
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setCopyStatus("error");
    }
  }

  const distancePresets =
    state.distanceUnit === "km" ? DISTANCE_PRESETS_KM : DISTANCE_PRESETS_MI;
  const packPresets =
    state.weightUnit === "kg" ? PACK_PRESETS_KG : PACK_PRESETS_LBS;

  const primaryPerDistanceValue =
    result &&
    (state.distanceUnit === "km"
      ? Math.round(result.kcalPerKm)
      : Math.round(result.kcalPerMile));
  const primaryPerDistanceNet =
    result &&
    (state.distanceUnit === "km"
      ? Math.round(result.netKcalPerKm)
      : Math.round(result.netKcalPerMile));

  const effectiveLoadDisplay = useMemo(() => {
    if (!result) return "";
    const unitLabel = t(`weightUnits.${state.weightUnit}`);
    const body =
      state.weightUnit === "kg"
        ? formatClean(result.bodyWeightKg, 1)
        : formatClean(kgToLbs(result.bodyWeightKg), 0);
    const pack =
      state.weightUnit === "kg"
        ? formatClean(result.packWeightKg, 1)
        : formatClean(kgToLbs(result.packWeightKg), 0);
    if (result.packWeightKg > 0) {
      return t("effectiveLoadWithPack", { body, pack, unit: unitLabel });
    }
    return t("effectiveLoadValue", { total: body, unit: unitLabel });
  }, [result, state.weightUnit, t]);

  return (
    <section
      id="calculator"
      className={`${styles.workbench} ${formStyles.fields}`}
      aria-label={t("panelTitle")}
    >
      <FieldErrorAnnouncement message={firstVisibleError} />

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>{t("panelTitle")}</h2>
          <button
            type="button"
            className={styles.resetButton}
            onClick={() => setState(createDefaultWalkingQueryState(unitSystem))}
          >
            <RotateCcw className="mr-1 inline size-3.5" aria-hidden="true" />
            {t("reset")}
          </button>
        </div>

        <Tabs
          value={state.mode}
          onValueChange={(next) =>
            setState((current) => ({
              ...current,
              mode: next as WalkingInputMode,
            }))
          }
        >
          <ToolTabsList
            value={state.mode}
            label={t("modeLabel")}
            options={[
              { value: "distance", label: t("modes.distance") },
              { value: "time", label: t("modes.time") },
              { value: "steps", label: t("modes.steps") },
            ]}
          />

          <TabsContent value="distance" className={styles.tabPanel}>
            <Field data-invalid={showDistanceError || undefined}>
              <div className={styles.fieldRowHead}>
                <FieldLabel htmlFor="walking-distance">
                  {t("distanceLabel")}
                </FieldLabel>
                <ToolChoiceGroup
                  value={state.distanceUnit}
                  onValueChange={handleDistanceUnitChange}
                  label={t("distanceUnitsLabel")}
                  options={[
                    {
                      value: "mi",
                      label: t("distanceUnits.mi"),
                      id: "walking-distance-unit-mi",
                    },
                    {
                      value: "km",
                      label: t("distanceUnits.km"),
                      id: "walking-distance-unit-km",
                    },
                  ]}
                />
              </div>
              <Input
                id="walking-distance"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={distanceMin}
                max={distanceMax}
                value={state.distanceText}
                aria-invalid={showDistanceError ? "true" : "false"}
                aria-describedby={
                  showDistanceError ? "walking-distance-error" : undefined
                }
                onChange={(event) =>
                  setState((current) => ({
                    ...current,
                    distanceText: event.target.value,
                  }))
                }
                onBlur={() => committed.commit("distance", state.distanceText)}
              />
              {distanceErrorText ? (
                <p id="walking-distance-error" className={styles.fieldError}>
                  {distanceErrorText}
                </p>
              ) : null}
              <div className={styles.presetRow}>
                {distancePresets.map((preset) => {
                  const presetText = formatClean(preset, 1);
                  const active =
                    distanceVal != null && Math.abs(distanceVal - preset) < 0.05;
                  return (
                    <button
                      key={preset}
                      type="button"
                      className={styles.presetChip}
                      data-active={active}
                      onClick={() =>
                        setState((current) => ({
                          ...current,
                          distanceText: presetText,
                        }))
                      }
                    >
                      {state.distanceUnit === "km"
                        ? t("distancePresetUnitKm", { value: preset })
                        : t("distancePresetUnitMi", { value: preset })}
                    </button>
                  );
                })}
              </div>
            </Field>
          </TabsContent>

          <TabsContent value="time" className={styles.tabPanel}>
            <Field data-invalid={showDurationError || undefined}>
              <FieldLabel htmlFor="walking-duration">
                {t("durationLabel")} ({t("durationUnit")})
              </FieldLabel>
              <Input
                id="walking-duration"
                type="number"
                inputMode="numeric"
                step="1"
                min={MIN_DURATION_MIN}
                max={MAX_DURATION_MIN}
                value={state.durationText}
                aria-invalid={showDurationError ? "true" : "false"}
                aria-describedby={
                  showDurationError ? "walking-duration-error" : undefined
                }
                onChange={(event) =>
                  setState((current) => ({
                    ...current,
                    durationText: event.target.value,
                  }))
                }
                onBlur={() => committed.commit("duration", state.durationText)}
              />
              {durationErrorText ? (
                <p id="walking-duration-error" className={styles.fieldError}>
                  {durationErrorText}
                </p>
              ) : null}
              <div className={styles.presetRow}>
                {DURATION_PRESETS_MIN.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    className={styles.presetChip}
                    data-active={durationVal === minutes}
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        durationText: String(minutes),
                      }))
                    }
                  >
                    {t("durationPresetLabel", { value: minutes })}
                  </button>
                ))}
              </div>
            </Field>
          </TabsContent>

          <TabsContent value="steps" className={styles.tabPanel}>
            <Field data-invalid={showStepsError || undefined}>
              <FieldLabel htmlFor="walking-steps">
                {t("stepsLabel")}
              </FieldLabel>
              <Input
                id="walking-steps"
                type="number"
                inputMode="numeric"
                step="500"
                min={MIN_STEPS}
                max={MAX_STEPS}
                value={state.stepsText}
                aria-invalid={showStepsError ? "true" : "false"}
                aria-describedby={
                  showStepsError ? "walking-steps-error" : undefined
                }
                onChange={(event) =>
                  setState((current) => ({
                    ...current,
                    stepsText: event.target.value,
                  }))
                }
                onBlur={() => committed.commit("steps", state.stepsText)}
              />
              {stepsErrorText ? (
                <p id="walking-steps-error" className={styles.fieldError}>
                  {stepsErrorText}
                </p>
              ) : null}
              <div className={styles.presetRow}>
                {STEPS_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={styles.presetChip}
                    data-active={stepsVal === preset}
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        stepsText: String(preset),
                      }))
                    }
                  >
                    {t("stepsPresetLabel", {
                      value: preset.toLocaleString("en-US"),
                    })}
                  </button>
                ))}
              </div>
            </Field>

            <div className={styles.subBox}>
              <span className="text-xs font-semibold text-muted-foreground">
                {t("strideHeading")}
              </span>
              <ToolChoiceGroup
                value={state.strideSource}
                onValueChange={(next) =>
                  setState((current) => ({
                    ...current,
                    strideSource: next as StrideSource,
                  }))
                }
                label={t("strideModesLabel")}
                presentation="chips"
                options={[
                  { value: "default", label: t("strideModes.default") },
                  { value: "height", label: t("strideModes.height") },
                  { value: "custom", label: t("strideModes.custom") },
                ]}
              />

              {state.strideSource === "default" ? (
                <p className={styles.fieldHint}>{t("strideDefaultNote")}</p>
              ) : null}

              {state.strideSource === "height" ? (
                <Field data-invalid={showHeightError || undefined}>
                  <div className={styles.fieldRowHead}>
                    <FieldLabel
                      htmlFor={
                        state.heightUnit === "metric"
                          ? "walking-height-cm"
                          : "walking-height-feet"
                      }
                    >
                      {t("heightLabel")}
                    </FieldLabel>
                    <ToolChoiceGroup
                      value={state.heightUnit}
                      onValueChange={handleHeightUnitChange}
                      label={t("heightUnitsLabel")}
                      options={[
                        { value: "imperial", label: t("heightUnits.imperial") },
                        { value: "metric", label: t("heightUnits.metric") },
                      ]}
                    />
                  </div>
                  {state.heightUnit === "imperial" ? (
                    <div className={styles.twoColInputs}>
                      <div>
                        <label
                          htmlFor="walking-height-feet"
                          className="mb-1 block text-xs text-muted-foreground"
                        >
                          {t("feetLabel")}
                        </label>
                        <Input
                          id="walking-height-feet"
                          type="number"
                          inputMode="numeric"
                          min={4}
                          max={7}
                          value={state.heightFeetText}
                          aria-invalid={showHeightError ? "true" : "false"}
                          aria-describedby={
                            showHeightError ? "walking-height-error" : undefined
                          }
                          onChange={(event) =>
                            setState((current) => ({
                              ...current,
                              heightFeetText: event.target.value,
                            }))
                          }
                          onBlur={() => committed.commit("height", heightKey)}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="walking-height-inches"
                          className="mb-1 block text-xs text-muted-foreground"
                        >
                          {t("inchesLabel")}
                        </label>
                        <Input
                          id="walking-height-inches"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={11}
                          value={state.heightInchesText}
                          aria-invalid={showHeightError ? "true" : "false"}
                          aria-describedby={
                            showHeightError ? "walking-height-error" : undefined
                          }
                          onChange={(event) =>
                            setState((current) => ({
                              ...current,
                              heightInchesText: event.target.value,
                            }))
                          }
                          onBlur={() => committed.commit("height", heightKey)}
                        />
                      </div>
                    </div>
                  ) : (
                    <Input
                      id="walking-height-cm"
                      type="number"
                      inputMode="decimal"
                      min={MIN_HEIGHT_CM}
                      max={MAX_HEIGHT_CM}
                      value={state.heightCmText}
                      aria-invalid={showHeightError ? "true" : "false"}
                      aria-describedby={
                        showHeightError ? "walking-height-error" : undefined
                      }
                      onChange={(event) =>
                        setState((current) => ({
                          ...current,
                          heightCmText: event.target.value,
                        }))
                      }
                      onBlur={() => committed.commit("height", heightKey)}
                    />
                  )}
                  {heightErrorText ? (
                    <p id="walking-height-error" className={styles.fieldError}>
                      {heightErrorText}
                    </p>
                  ) : null}
                  {activeStrideMeters != null ? (
                    <p className={styles.fieldHint}>
                      {t("effectiveStrideNote", {
                        meters: activeStrideMeters.toFixed(2),
                        inches: metersToInches(activeStrideMeters).toFixed(1),
                      })}
                    </p>
                  ) : null}
                </Field>
              ) : null}

              {state.strideSource === "custom" ? (
                <Field data-invalid={showStrideError || undefined}>
                  <div className={styles.fieldRowHead}>
                    <FieldLabel htmlFor="walking-custom-stride">
                      {t("customStrideLabel")}
                    </FieldLabel>
                    <ToolChoiceGroup
                      value={state.strideUnit}
                      onValueChange={handleStrideUnitChange}
                      label={t("strideUnitsLabel")}
                      options={[
                        { value: "in", label: t("strideUnits.in") },
                        { value: "m", label: t("strideUnits.m") },
                      ]}
                    />
                  </div>
                  <Input
                    id="walking-custom-stride"
                    type="number"
                    inputMode="decimal"
                    step={state.strideUnit === "m" ? "0.01" : "0.1"}
                    min={strideMin}
                    max={strideMax}
                    value={state.customStrideText}
                    aria-invalid={showStrideError ? "true" : "false"}
                    aria-describedby={
                      showStrideError ? "walking-stride-error" : undefined
                    }
                    onChange={(event) =>
                      setState((current) => ({
                        ...current,
                        customStrideText: event.target.value,
                      }))
                    }
                    onBlur={() =>
                      committed.commit("stride", state.customStrideText)
                    }
                  />
                  {strideErrorText ? (
                    <p id="walking-stride-error" className={styles.fieldError}>
                      {strideErrorText}
                    </p>
                  ) : null}
                </Field>
              ) : null}
            </div>
          </TabsContent>
        </Tabs>

        <Field data-invalid={showWeightError || undefined}>
          <div className={styles.fieldRowHead}>
            <FieldLabel htmlFor="walking-weight">{t("weightLabel")}</FieldLabel>
            <ToolChoiceGroup
              value={state.weightUnit}
              onValueChange={handleWeightUnitChange}
              label={t("weightUnitsLabel")}
              options={[
                {
                  value: "lbs",
                  label: t("weightUnits.lbs"),
                  id: "walking-weight-unit-lbs",
                },
                {
                  value: "kg",
                  label: t("weightUnits.kg"),
                  id: "walking-weight-unit-kg",
                },
              ]}
            />
          </div>
          <Input
            id="walking-weight"
            type="number"
            inputMode="decimal"
            step="1"
            min={weightMin}
            max={weightMax}
            value={state.weightText}
            aria-invalid={showWeightError ? "true" : "false"}
            aria-describedby={
              showWeightError ? "walking-weight-error" : undefined
            }
            onChange={(event) =>
              setState((current) => ({
                ...current,
                weightText: event.target.value,
              }))
            }
            onBlur={() => committed.commit("weight", state.weightText)}
          />
          {weightErrorText ? (
            <p id="walking-weight-error" className={styles.fieldError}>
              {weightErrorText}
            </p>
          ) : null}
        </Field>

        <Field data-invalid={showSpeedError || undefined}>
          <div className={styles.fieldRowHead}>
            <FieldLabel htmlFor="walking-speed">{t("speedLabel")}</FieldLabel>
            <ToolChoiceGroup
              value={state.speedUnit}
              onValueChange={handleSpeedUnitChange}
              label={t("speedUnitsLabel")}
              options={[
                {
                  value: "mph",
                  label: t("speedUnits.mph"),
                  id: "walking-speed-unit-mph",
                },
                {
                  value: "kph",
                  label: t("speedUnits.kph"),
                  id: "walking-speed-unit-kph",
                },
              ]}
            />
          </div>
          <Input
            id="walking-speed"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={speedMin}
            max={speedMax}
            value={state.speedText}
            aria-invalid={showSpeedError ? "true" : "false"}
            aria-describedby={
              showSpeedError ? "walking-speed-error" : undefined
            }
            onChange={(event) =>
              setState((current) => ({
                ...current,
                speedText: event.target.value,
              }))
            }
            onBlur={() => committed.commit("speed", state.speedText)}
          />
          {speedErrorText ? (
            <p id="walking-speed-error" className={styles.fieldError}>
              {speedErrorText}
            </p>
          ) : null}
          <div
            className={styles.presetRow}
            role="group"
            aria-label={t("speedPresetsLabel")}
          >
            {SPEED_PRESETS.map((preset) => {
              const target =
                state.speedUnit === "kph" ? preset.speedKph : preset.speedMph;
              const active =
                speedVal != null && Math.abs(speedVal - target) < 0.08;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={styles.presetChip}
                  data-active={active}
                  onClick={() =>
                    setState((current) => ({
                      ...current,
                      speedText: target.toFixed(1),
                    }))
                  }
                >
                  {t(`speedPresets.${preset.id}`)} {target.toFixed(1)}
                </button>
              );
            })}
          </div>
        </Field>

        <Field data-invalid={showGradeError || undefined}>
          <FieldLabel htmlFor="walking-incline">{t("terrainLabel")}</FieldLabel>
          <div
            className={styles.presetRow}
            role="group"
            aria-label={t("terrainPresetsLabel")}
          >
            {TERRAIN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={styles.presetChip}
                data-active={gradeVal === preset.gradePercent}
                onClick={() =>
                  setState((current) => ({
                    ...current,
                    gradeText: String(preset.gradePercent),
                  }))
                }
              >
                {t(`terrainPresets.${preset.id}`)}
              </button>
            ))}
          </div>
          <label
            htmlFor="walking-incline"
            className="mt-1 block text-xs text-muted-foreground"
          >
            {t("inclineLabel")}
          </label>
          <Input
            id="walking-incline"
            type="number"
            inputMode="decimal"
            step="0.5"
            min={MIN_GRADE_PERCENT}
            max={MAX_GRADE_PERCENT}
            value={state.gradeText}
            aria-invalid={showGradeError ? "true" : "false"}
            aria-describedby={
              showGradeError ? "walking-incline-error" : undefined
            }
            onChange={(event) =>
              setState((current) => ({
                ...current,
                gradeText: event.target.value,
              }))
            }
            onBlur={() => committed.commit("grade", state.gradeText)}
          />
          {gradeErrorText ? (
            <p id="walking-incline-error" className={styles.fieldError}>
              {gradeErrorText}
            </p>
          ) : null}
        </Field>

        <Field data-invalid={showPackError || undefined}>
          <FieldLabel htmlFor="walking-pack">
            {t("packLabel")} ({t(`weightUnits.${state.weightUnit}`)})
          </FieldLabel>
          <p id="walking-pack-hint" className={styles.fieldHint}>
            {t("packHint", {
              max: packMax,
              unit: t(`weightUnits.${state.weightUnit}`),
            })}
          </p>
          <Input
            id="walking-pack"
            type="number"
            inputMode="decimal"
            step="1"
            min={MIN_PACK_WEIGHT}
            max={packMax}
            value={state.packText}
            aria-invalid={showPackError ? "true" : "false"}
            aria-describedby={
              showPackError
                ? "walking-pack-hint walking-pack-error"
                : "walking-pack-hint"
            }
            onChange={(event) =>
              setState((current) => ({
                ...current,
                packText: event.target.value,
              }))
            }
            onBlur={() => committed.commit("pack", state.packText)}
          />
          {packErrorText ? (
            <p id="walking-pack-error" className={styles.fieldError}>
              {packErrorText}
            </p>
          ) : null}
          <div className={styles.presetRow}>
            {packPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                className={styles.presetChip}
                data-active={packVal === preset}
                onClick={() =>
                  setState((current) => ({
                    ...current,
                    packText: String(preset),
                  }))
                }
              >
                {t("packPresetLabel", {
                  value: preset,
                  unit: t(`weightUnits.${state.weightUnit}`),
                })}
              </button>
            ))}
          </div>
        </Field>
      </div>

      <div id="result" className={styles.resultsCol}>
        <div className={styles.resultsHead}>
          <h2 className={styles.resultsTitle}>{t("resultsHeading")}</h2>
          <div className={styles.resultActions}>
            <button
              type="button"
              className={styles.actionButton}
              disabled={!result}
              onClick={handleCopySummary}
            >
              {copyStatus === "copied" ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
              {copyStatus === "copied"
                ? t("copied")
                : copyStatus === "error"
                  ? t("copyError")
                  : t("copySummary")}
            </button>
            <button
              type="button"
              className={styles.actionButton}
              onClick={handleCopyLink}
            >
              {linkCopied ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Link2 className="size-3.5" aria-hidden="true" />
              )}
              {linkCopied ? t("linkCopied") : t("shareLink")}
            </button>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => window.print()}
            >
              <Printer className="size-3.5" aria-hidden="true" />
              {t("printButton")}
            </button>
          </div>
        </div>

        {result ? (
          <>
            <div className={styles.primaryMetrics}>
              <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
                <span className={styles.metricLabel}>{t("grossLabel")}</span>
                <span className={styles.metricValue} data-testid="gross-kcal">
                  {Math.round(result.grossKcal).toLocaleString("en-US")}{" "}
                  {t("kcalUnit")}
                </span>
                <span className={styles.metricSub}>{t("grossSub")}</span>
              </div>

              <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
                <span className={styles.metricLabel}>{t("netLabel")}</span>
                <span className={styles.metricValue} data-testid="net-kcal">
                  {Math.round(result.netKcal).toLocaleString("en-US")}{" "}
                  {t("kcalUnit")}
                </span>
                <span className={styles.metricSub}>{t("netSub")}</span>
              </div>
            </div>

            <div className={styles.resultGrid}>
              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {state.distanceUnit === "km"
                    ? t("perKmLabel")
                    : t("perMileLabel")}
                </span>
                <span className={styles.metricValueCompact}>
                  {primaryPerDistanceValue} {t("kcalUnit")}
                </span>
                <span className={styles.metricSub}>
                  {t("perUnitNetSub", { net: primaryPerDistanceNet ?? 0 })}
                </span>
              </div>

              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>{t("perHourLabel")}</span>
                <span className={styles.metricValueCompact}>
                  {Math.round(result.kcalPerHour)} {t("kcalUnit")}
                </span>
                <span className={styles.metricSub}>
                  {t("perUnitNetSub", { net: Math.round(result.netKcalPerHour) })}
                </span>
              </div>

              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {t("durationResultLabel")}
                </span>
                <span
                  className={styles.metricValueCompact}
                  data-testid="estimated-duration"
                >
                  {formatDuration(result.durationMinutes)}
                </span>
                <span className={styles.metricSub}>
                  {result.speedMph.toFixed(1)} {t("speedUnits.mph")} ·{" "}
                  {result.speedKph.toFixed(1)} {t("speedUnits.kph")}
                </span>
              </div>

              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {t("stepsResultLabel")}
                </span>
                <span
                  className={styles.metricValueCompact}
                  data-testid="estimated-steps"
                >
                  {result.estimatedSteps.toLocaleString("en-US")}
                </span>
                <span className={styles.metricSub}>
                  {result.strideMeters.toFixed(2)} {t("strideUnits.m")} (
                  {metersToInches(result.strideMeters).toFixed(1)}{" "}
                  {t("strideUnits.in")})
                </span>
              </div>
            </div>

            <dl className={styles.summaryStrip}>
              <div>
                <dt>{t("distanceResultLabel")}</dt>
                <dd>
                  {t("distanceSummaryValue", {
                    miles: result.distanceMiles.toFixed(2),
                    km: result.distanceKm.toFixed(2),
                  })}
                </dd>
              </div>
              <div>
                <dt>{t("effectiveLoadLabel")}</dt>
                <dd>{effectiveLoadDisplay}</dd>
              </div>
              <div>
                <dt>{t("metLabel")}</dt>
                <dd>{t("metValue", { met: result.met.toFixed(1) })}</dd>
              </div>
              <div>
                <dt>{t("terrainLabel")}</dt>
                <dd>
                  {result.gradePercent}
                  {t("inclineUnit")}
                </dd>
              </div>
            </dl>

            <p className={styles.acsmNote}>
              {t("acsmNote", { effectiveKg: result.effectiveKg.toFixed(1) })}
            </p>
          </>
        ) : (
          <div className={styles.invalidBanner} role="status">
            {t("invalidPrompt")}
          </div>
        )}

        <div className={styles.calloutLink}>
          <span>{t("stepsCalloutPrompt")}</span>
          <Link href={stepsCalculatorHref}>{t("stepsCalloutLink")} →</Link>
        </div>
      </div>
    </section>
  );
}
