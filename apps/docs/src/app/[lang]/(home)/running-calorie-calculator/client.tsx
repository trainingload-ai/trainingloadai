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
import { withLocalePath } from "@/lib/locale-url";
import { trackToolEvent } from "@/lib/tool-analytics";
import { useCommittedFields } from "@/lib/use-committed-fields";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import {
  DURATION_PRESETS_MIN,
  MAX_DISTANCE_KM,
  MAX_DISTANCE_MI,
  MAX_DURATION_MIN,
  MAX_ELEVATION_FT,
  MAX_ELEVATION_M,
  MAX_GRADE_PERCENT,
  MAX_PACE_SEC_PER_KM,
  MAX_PACE_SEC_PER_MI,
  MAX_WEIGHT_KG,
  MAX_WEIGHT_LBS,
  MIN_DISTANCE_KM,
  MIN_DISTANCE_MI,
  MIN_DURATION_MIN,
  MIN_ELEVATION_FT,
  MIN_ELEVATION_M,
  MIN_GRADE_PERCENT,
  MIN_PACE_SEC_PER_KM,
  MIN_PACE_SEC_PER_MI,
  MIN_WEIGHT_KG,
  MIN_WEIGHT_LBS,
  RACE_PRESETS,
  TERRAIN_PRESETS,
  calculateRunningCalories,
  createDefaultRunningQueryState,
  feetToMeters,
  formatDurationClock,
  formatPaceMMSS,
  kgToLbs,
  kmToMiles,
  lbsToKg,
  metersToFeet,
  milesToKm,
  pacePartsToSeconds,
  paceToSecPerKm,
  parseRunningQuery,
  secPerKmToPaceUnit,
  secondsToPaceParts,
  serializeRunningQuery,
  weightToKg,
  type RacePresetId,
  type RunningDistanceUnit,
  type RunningElevationUnit,
  type RunningInputMode,
  type RunningPaceUnit,
  type RunningQueryState,
  type RunningTerrainMode,
  type WeightUnit,
} from "@/lib/running-calories";
import styles from "./running-calorie-calculator.module.css";

function parseFinite(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function parseNonNegativeInt(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function formatClean(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "";
  return String(Number(value.toFixed(decimals)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatGels(gels: number): string {
  return Number.isInteger(gels) ? String(gels) : gels.toFixed(1);
}

export function RunningCalorieClient({ lang = "en" }: { lang?: string }) {
  const t = useTranslations("runningCalorieCalculator.client");
  const fuelingGuideHref =
    lang === "ja"
      ? withLocalePath(lang, "/pace-charts/marathon")
      : "/blog/what-to-eat-before-running";
  const paceCalculatorHref = withLocalePath(lang, "/running-pace-calculator");
  const [state, setState] = useState<RunningQueryState>(() =>
    createDefaultRunningQueryState(),
  );
  const [urlReady, setUrlReady] = useState(false);
  const committed = useCommittedFields();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">(
    "idle",
  );
  const [linkCopied, setLinkCopied] = useState(false);

  // Restore shared URL query parameters before paint without flushing defaults first.
  useLayoutEffect(() => {
    const search = window.location.search;
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if (search) {
      setState(parseRunningQuery(search));
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeRunningQuery(state);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, urlReady]);

  const weightMin = state.weightUnit === "kg" ? MIN_WEIGHT_KG : MIN_WEIGHT_LBS;
  const weightMax = state.weightUnit === "kg" ? MAX_WEIGHT_KG : MAX_WEIGHT_LBS;
  const distanceMin =
    state.distanceUnit === "km" ? MIN_DISTANCE_KM : MIN_DISTANCE_MI;
  const distanceMax =
    state.distanceUnit === "km" ? MAX_DISTANCE_KM : MAX_DISTANCE_MI;
  const paceMinSec =
    state.paceUnit === "min_per_km" ? MIN_PACE_SEC_PER_KM : MIN_PACE_SEC_PER_MI;
  const paceMaxSec =
    state.paceUnit === "min_per_km" ? MAX_PACE_SEC_PER_KM : MAX_PACE_SEC_PER_MI;
  const elevMin =
    state.elevationUnit === "m" ? MIN_ELEVATION_M : MIN_ELEVATION_FT;
  const elevMax =
    state.elevationUnit === "m" ? MAX_ELEVATION_M : MAX_ELEVATION_FT;

  // Weight validation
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

  // Distance validation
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

  // Duration validation
  const durationVal = parseFinite(state.durationText);
  const durationInvalid =
    state.mode === "duration" &&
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

  // Pace validation
  const paceMinVal = parseNonNegativeInt(state.paceMinText);
  const paceSecVal = parseNonNegativeInt(state.paceSecText);
  const paceTotalSec =
    paceMinVal != null &&
    paceSecVal != null &&
    paceSecVal >= 0 &&
    paceSecVal <= 59
      ? pacePartsToSeconds(paceMinVal, paceSecVal)
      : null;
  const paceInvalid =
    paceTotalSec == null ||
    paceTotalSec < paceMinSec ||
    paceTotalSec > paceMaxSec;
  const paceCompositeKey = `${state.paceMinText}:${state.paceSecText}`;
  const showPaceError =
    paceInvalid && committed.isCommitted("pace", paceCompositeKey);
  const paceErrorText = showPaceError
    ? t("errors.pace", {
        min: formatPaceMMSS(paceMinSec),
        max: formatPaceMMSS(paceMaxSec),
        unit: t(`paceUnits.${state.paceUnit}`),
      })
    : null;

  // Grade / Elevation validation
  const gradeVal = parseFinite(state.gradeText);
  const gradeInvalid =
    state.terrainMode === "grade" &&
    (gradeVal == null ||
      gradeVal < MIN_GRADE_PERCENT ||
      gradeVal > MAX_GRADE_PERCENT);
  const showGradeError =
    gradeInvalid && committed.isCommitted("grade", state.gradeText);
  const gradeErrorText = showGradeError
    ? t("errors.grade", {
        min: MIN_GRADE_PERCENT,
        max: MAX_GRADE_PERCENT,
      })
    : null;

  const elevationVal = parseFinite(state.elevationText);
  const elevationInvalid =
    state.terrainMode === "elevation" &&
    (elevationVal == null || elevationVal < elevMin || elevationVal > elevMax);
  const showElevationError =
    elevationInvalid && committed.isCommitted("elevation", state.elevationText);
  const elevationErrorText = showElevationError
    ? t("errors.elevation", {
        min: elevMin,
        max: elevMax,
        unit: t(`elevationUnits.${state.elevationUnit}`),
      })
    : null;

  const anyError =
    weightInvalid ||
    distanceInvalid ||
    durationInvalid ||
    paceInvalid ||
    gradeInvalid ||
    elevationInvalid;

  const liveErrorAnnouncement =
    weightErrorText ??
    distanceErrorText ??
    durationErrorText ??
    paceErrorText ??
    gradeErrorText ??
    elevationErrorText ??
    "";

  const result = useMemo(() => {
    if (
      anyError ||
      weightVal == null ||
      paceTotalSec == null
    ) {
      return null;
    }

    const weightKg = weightToKg(weightVal, state.weightUnit);
    const paceSecPerKm = paceToSecPerKm(paceTotalSec, state.paceUnit);

    return calculateRunningCalories({
      mode: state.mode,
      weightKg,
      paceSecPerKm,
      distanceKm:
        state.mode === "distance" && distanceVal != null
          ? state.distanceUnit === "mi"
            ? milesToKm(distanceVal)
            : distanceVal
          : undefined,
      durationMinutes:
        state.mode === "duration" && durationVal != null
          ? durationVal
          : undefined,
      gradePercent:
        state.terrainMode === "grade" && gradeVal != null
          ? gradeVal
          : undefined,
      elevationGainMeters:
        state.terrainMode === "elevation" && elevationVal != null
          ? state.elevationUnit === "ft"
            ? feetToMeters(elevationVal)
            : elevationVal
          : undefined,
    });
  }, [
    anyError,
    distanceVal,
    durationVal,
    elevationVal,
    gradeVal,
    paceTotalSec,
    state.distanceUnit,
    state.elevationUnit,
    state.mode,
    state.paceUnit,
    state.terrainMode,
    state.weightUnit,
    weightVal,
  ]);

  useInstantToolAnalytics(
    "running_pace_calculator",
    "running_calorie_calculator",
    result != null,
  );

  const activeRacePresetId = useMemo<RacePresetId | null>(() => {
    if (state.mode !== "distance" || distanceVal == null) return null;
    const currentKm =
      state.distanceUnit === "mi" ? milesToKm(distanceVal) : distanceVal;
    for (const preset of RACE_PRESETS) {
      if (Math.abs(currentKm - preset.distanceKm) < 0.08) {
        return preset.id;
      }
    }
    return null;
  }, [distanceVal, state.distanceUnit, state.mode]);

  function handleWeightUnitChange(nextUnit: WeightUnit) {
    if (nextUnit === state.weightUnit) return;
    setState((current) => {
      const parsed = parseFinite(current.weightText);
      const nextMin = nextUnit === "kg" ? MIN_WEIGHT_KG : MIN_WEIGHT_LBS;
      const nextMax = nextUnit === "kg" ? MAX_WEIGHT_KG : MAX_WEIGHT_LBS;
      let nextText = current.weightText;
      if (parsed != null) {
        const converted =
          nextUnit === "kg" ? lbsToKg(parsed) : kgToLbs(parsed);
        const clamped = clamp(converted, nextMin, nextMax);
        nextText = formatClean(clamped, 1);
      }
      return {
        ...current,
        weightUnit: nextUnit,
        weightText: nextText,
      };
    });
  }

  function handleDistanceUnitChange(nextUnit: RunningDistanceUnit) {
    if (nextUnit === state.distanceUnit) return;
    setState((current) => {
      const parsed = parseFinite(current.distanceText);
      const nextMin = nextUnit === "km" ? MIN_DISTANCE_KM : MIN_DISTANCE_MI;
      const nextMax = nextUnit === "km" ? MAX_DISTANCE_KM : MAX_DISTANCE_MI;
      let nextText = current.distanceText;
      if (parsed != null) {
        const converted =
          nextUnit === "km" ? milesToKm(parsed) : kmToMiles(parsed);
        const clamped = clamp(converted, nextMin, nextMax);
        nextText = formatClean(clamped, 2);
      }
      return {
        ...current,
        distanceUnit: nextUnit,
        distanceText: nextText,
      };
    });
  }

  function handlePaceUnitChange(nextUnit: RunningPaceUnit) {
    if (nextUnit === state.paceUnit) return;
    setState((current) => {
      const mins = parseNonNegativeInt(current.paceMinText);
      const secs = parseNonNegativeInt(current.paceSecText);
      if (mins == null || secs == null || secs > 59) {
        return { ...current, paceUnit: nextUnit };
      }
      const currentSec = pacePartsToSeconds(mins, secs);
      const secPerKm = paceToSecPerKm(currentSec, current.paceUnit);
      const convertedSec = secPerKmToPaceUnit(secPerKm, nextUnit);
      const targetMin =
        nextUnit === "min_per_km" ? MIN_PACE_SEC_PER_KM : MIN_PACE_SEC_PER_MI;
      const targetMax =
        nextUnit === "min_per_km" ? MAX_PACE_SEC_PER_KM : MAX_PACE_SEC_PER_MI;
      const clampedSec = Math.round(clamp(convertedSec, targetMin, targetMax));
      const parts = secondsToPaceParts(clampedSec);
      return {
        ...current,
        paceUnit: nextUnit,
        paceMinText: String(parts.minutes),
        paceSecText: String(parts.seconds).padStart(2, "0"),
      };
    });
  }

  function handleTerrainModeChange(nextMode: RunningTerrainMode) {
    if (nextMode === state.terrainMode) return;
    setState((current) => {
      const currentDistanceKm = result?.distanceKm ?? 5;
      const distanceMeters = Math.max(100, currentDistanceKm * 1000);
      if (nextMode === "elevation") {
        const g = parseFinite(current.gradeText) ?? 0;
        const meters = clamp(
          (g / 100) * distanceMeters,
          MIN_ELEVATION_M,
          MAX_ELEVATION_M,
        );
        const displayVal =
          current.elevationUnit === "ft"
            ? clamp(metersToFeet(meters), MIN_ELEVATION_FT, MAX_ELEVATION_FT)
            : meters;
        return {
          ...current,
          terrainMode: "elevation",
          elevationText: String(Math.round(displayVal)),
        };
      }
      const rawElev = parseFinite(current.elevationText) ?? 0;
      const elevMeters =
        current.elevationUnit === "ft" ? feetToMeters(rawElev) : rawElev;
      const gradePct = clamp(
        (elevMeters / distanceMeters) * 100,
        MIN_GRADE_PERCENT,
        MAX_GRADE_PERCENT,
      );
      return {
        ...current,
        terrainMode: "grade",
        gradeText: formatClean(gradePct, 1),
      };
    });
  }

  function handleElevationUnitChange(nextUnit: RunningElevationUnit) {
    if (nextUnit === state.elevationUnit) return;
    setState((current) => {
      const parsed = parseFinite(current.elevationText);
      const nextMin = nextUnit === "m" ? MIN_ELEVATION_M : MIN_ELEVATION_FT;
      const nextMax = nextUnit === "m" ? MAX_ELEVATION_M : MAX_ELEVATION_FT;
      let nextText = current.elevationText;
      if (parsed != null) {
        const converted =
          nextUnit === "m" ? feetToMeters(parsed) : metersToFeet(parsed);
        nextText = String(Math.round(clamp(converted, nextMin, nextMax)));
      }
      return {
        ...current,
        elevationUnit: nextUnit,
        elevationText: nextText,
      };
    });
  }

  function applyRacePreset(presetId: RacePresetId) {
    const preset = RACE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setState((current) => ({
      ...current,
      mode: "distance",
      distanceText:
        current.distanceUnit === "mi"
          ? formatClean(preset.distanceMiles, 2)
          : formatClean(preset.distanceKm, 3),
    }));
  }

  function handleReset() {
    setState(createDefaultRunningQueryState());
    setCopyStatus("idle");
    setLinkCopied(false);
  }

  async function handleCopySummary() {
    if (!result) return;
    const fuelingLabel =
      result.fueling.fuelingTier === "short"
        ? t("fueling.shortHeadline")
        : t("fueling.fuelHeadline", {
            rate: result.fueling.recommendedIntakeGramsPerHour,
            total: result.fueling.recommendedIntakeTotalGrams,
            gels: formatGels(result.fueling.recommendedGels),
          });
    const summary = t("copyTemplate", {
      distance: `${result.distanceKm.toFixed(2)} km (${result.distanceMiles.toFixed(2)} mi)`,
      duration: formatDurationClock(result.durationMinutes),
      pace: `${formatPaceMMSS(result.paceSecPerKm)} /km (${formatPaceMMSS(result.paceSecPerMile)} /mi)`,
      weight: `${state.weightText} ${t(`weightUnits.${state.weightUnit}`)}`,
      grade: formatClean(result.effectiveGradePercent, 1),
      gross: Math.round(result.grossKcal).toLocaleString("en-US"),
      net: Math.round(result.netKcal).toLocaleString("en-US"),
      perKm: Math.round(result.grossKcalPerKm),
      perMi: Math.round(result.grossKcalPerMile),
      carbs: result.fueling.carbsBurnedGrams,
      fueling: fuelingLabel,
    });
    try {
      await navigator.clipboard.writeText(summary);
      setCopyStatus("copied");
      trackToolEvent("tool_result_copied", "running_pace_calculator", {
        action: "running_calorie_summary",
      });
      window.setTimeout(() => setCopyStatus("idle"), 2000);
    } catch {
      setCopyStatus("error");
      window.setTimeout(() => setCopyStatus("idle"), 2000);
    }
  }

  async function handleShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      trackToolEvent("tool_result_copied", "running_pace_calculator", {
        action: "running_calorie_share_link",
      });
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setLinkCopied(false);
    }
  }

  function handlePrint() {
    trackToolEvent("tool_exported", "running_pace_calculator", {
      output_format: "print",
      action: "running_calorie_print",
    });
    window.print();
  }

  const fuelingHeadline = result
    ? result.fueling.fuelingTier === "short"
      ? t("fueling.shortHeadline")
      : t("fueling.fuelHeadline", {
          rate: result.fueling.recommendedIntakeGramsPerHour,
          total: result.fueling.recommendedIntakeTotalGrams,
          gels: formatGels(result.fueling.recommendedGels),
        })
    : "";

  const fuelingDetail = result
    ? result.fueling.fuelingTier === "short"
      ? t("fueling.shortDetail")
      : result.fueling.fuelingTier === "standard"
        ? t("fueling.standardDetail")
        : result.fueling.fuelingTier === "extended"
          ? t("fueling.extendedDetail")
          : t("fueling.ultraDetail")
    : "";

  return (
    <section
      id="calculator"
      className={styles.workbench}
      aria-label={t("panelTitle")}
    >
      <FieldErrorAnnouncement message={liveErrorAnnouncement} />

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>{t("panelTitle")}</h2>
          <button
            type="button"
            onClick={handleReset}
            className={styles.resetButton}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {t("reset")}
          </button>
        </div>

        {/* Mode Tabs: Distance + Pace vs Duration + Pace */}
        <Tabs
          value={state.mode}
          onValueChange={(nextMode) =>
            setState((current) => ({
              ...current,
              mode: nextMode as RunningInputMode,
            }))
          }
        >
          <ToolTabsList
            value={state.mode}
            label={t("modeLabel")}
            options={[
              { value: "distance", label: t("modes.distance") },
              { value: "duration", label: t("modes.duration") },
            ]}
          />

          <TabsContent value="distance" className={styles.tabPanel}>
            <Field>
              <div className={styles.fieldRowHead}>
                <FieldLabel htmlFor="running-distance">
                  {t("distanceLabel")}
                </FieldLabel>
                <ToolChoiceGroup
                  label={t("distanceUnitLabel")}
                  value={state.distanceUnit}
                  onValueChange={(unit) =>
                    handleDistanceUnitChange(unit as RunningDistanceUnit)
                  }
                  options={[
                    {
                      value: "km",
                      label: t("distanceUnits.km"),
                      id: "running-distance-unit-km",
                    },
                    {
                      value: "mi",
                      label: t("distanceUnits.mi"),
                      id: "running-distance-unit-mi",
                    },
                  ]}
                />
              </div>
              <Input
                id="running-distance"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={distanceMin}
                max={distanceMax}
                value={state.distanceText}
                aria-invalid={showDistanceError ? "true" : "false"}
                aria-describedby={
                  showDistanceError ? "running-distance-error" : undefined
                }
                onChange={(e) =>
                  setState((current) => ({
                    ...current,
                    distanceText: e.target.value,
                  }))
                }
                onBlur={(e) => committed.commit("distance", e.target.value)}
                className={formStyles.input}
              />
              {distanceErrorText ? (
                <p id="running-distance-error" className={styles.fieldError}>
                  {distanceErrorText}
                </p>
              ) : null}
              <div
                className={styles.presetRow}
                role="group"
                aria-label={t("presetsLabel")}
              >
                {RACE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-active={
                      activeRacePresetId === preset.id ? "true" : "false"
                    }
                    onClick={() => applyRacePreset(preset.id)}
                    className={styles.presetChip}
                  >
                    {t(`presets.${preset.id}`)}
                  </button>
                ))}
              </div>
            </Field>
          </TabsContent>

          <TabsContent value="duration" className={styles.tabPanel}>
            <Field>
              <FieldLabel htmlFor="running-duration">
                {t("durationLabel")}
              </FieldLabel>
              <Input
                id="running-duration"
                type="number"
                inputMode="decimal"
                step="1"
                min={MIN_DURATION_MIN}
                max={MAX_DURATION_MIN}
                value={state.durationText}
                aria-invalid={showDurationError ? "true" : "false"}
                aria-describedby={
                  showDurationError ? "running-duration-error" : undefined
                }
                onChange={(e) =>
                  setState((current) => ({
                    ...current,
                    durationText: e.target.value,
                  }))
                }
                onBlur={(e) => committed.commit("duration", e.target.value)}
                className={formStyles.input}
              />
              {durationErrorText ? (
                <p id="running-duration-error" className={styles.fieldError}>
                  {durationErrorText}
                </p>
              ) : null}
              <div
                className={styles.presetRow}
                role="group"
                aria-label={t("durationPresetsLabel")}
              >
                {DURATION_PRESETS_MIN.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    data-active={
                      durationVal != null && Math.abs(durationVal - minutes) < 0.1
                        ? "true"
                        : "false"
                    }
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        durationText: String(minutes),
                      }))
                    }
                    className={styles.presetChip}
                  >
                    {t("durationPresetChip", { minutes })}
                  </button>
                ))}
              </div>
            </Field>
          </TabsContent>
        </Tabs>

        {/* Pace Inputs */}
        <Field>
          <div className={styles.fieldRowHead}>
            <FieldLabel htmlFor="running-pace-min">{t("paceLabel")}</FieldLabel>
            <ToolChoiceGroup
              label={t("paceUnitLabel")}
              value={state.paceUnit}
              onValueChange={(unit) =>
                handlePaceUnitChange(unit as RunningPaceUnit)
              }
              options={[
                {
                  value: "min_per_km",
                  label: t("paceUnits.min_per_km"),
                  id: "running-pace-unit-km",
                },
                {
                  value: "min_per_mi",
                  label: t("paceUnits.min_per_mi"),
                  id: "running-pace-unit-mi",
                },
              ]}
            />
          </div>
          <div className={styles.paceInputs}>
            <div className={styles.paceFieldSub}>
              <label htmlFor="running-pace-min" className={styles.paceSubLabel}>
                {t("paceMinutesLabel")}
              </label>
              <Input
                id="running-pace-min"
                type="number"
                inputMode="numeric"
                min={Math.floor(paceMinSec / 60)}
                max={Math.floor(paceMaxSec / 60)}
                value={state.paceMinText}
                aria-invalid={showPaceError ? "true" : "false"}
                aria-describedby={
                  showPaceError ? "running-pace-error" : undefined
                }
                onChange={(e) =>
                  setState((current) => ({
                    ...current,
                    paceMinText: e.target.value,
                  }))
                }
                onBlur={(e) =>
                  committed.commit(
                    "pace",
                    `${e.target.value}:${state.paceSecText}`,
                  )
                }
                className={formStyles.input}
              />
            </div>
            <div className={styles.paceFieldSub}>
              <label htmlFor="running-pace-sec" className={styles.paceSubLabel}>
                {t("paceSecondsLabel")}
              </label>
              <Input
                id="running-pace-sec"
                type="number"
                inputMode="numeric"
                min={0}
                max={59}
                value={state.paceSecText}
                aria-invalid={showPaceError ? "true" : "false"}
                aria-describedby={
                  showPaceError ? "running-pace-error" : undefined
                }
                onChange={(e) =>
                  setState((current) => ({
                    ...current,
                    paceSecText: e.target.value,
                  }))
                }
                onBlur={(e) =>
                  committed.commit(
                    "pace",
                    `${state.paceMinText}:${e.target.value}`,
                  )
                }
                className={formStyles.input}
              />
            </div>
          </div>
          {paceErrorText ? (
            <p id="running-pace-error" className={styles.fieldError}>
              {paceErrorText}
            </p>
          ) : null}
        </Field>

        {/* Body Weight */}
        <Field>
          <div className={styles.fieldRowHead}>
            <FieldLabel htmlFor="running-weight">{t("weightLabel")}</FieldLabel>
            <ToolChoiceGroup
              label={t("weightUnitLabel")}
              value={state.weightUnit}
              onValueChange={(unit) =>
                handleWeightUnitChange(unit as WeightUnit)
              }
              options={[
                {
                  value: "kg",
                  label: t("weightUnits.kg"),
                  id: "running-weight-unit-kg",
                },
                {
                  value: "lbs",
                  label: t("weightUnits.lbs"),
                  id: "running-weight-unit-lbs",
                },
              ]}
            />
          </div>
          <Input
            id="running-weight"
            type="number"
            inputMode="decimal"
            step="0.5"
            min={weightMin}
            max={weightMax}
            value={state.weightText}
            aria-invalid={showWeightError ? "true" : "false"}
            aria-describedby={
              showWeightError ? "running-weight-error" : undefined
            }
            onChange={(e) =>
              setState((current) => ({
                ...current,
                weightText: e.target.value,
              }))
            }
            onBlur={(e) => committed.commit("weight", e.target.value)}
            className={formStyles.input}
          />
          {weightErrorText ? (
            <p id="running-weight-error" className={styles.fieldError}>
              {weightErrorText}
            </p>
          ) : null}
        </Field>

        {/* Terrain: Incline Grade % or Elevation Gain */}
        <div className={styles.subBox}>
          <div className={styles.fieldRowHead}>
            <FieldLabel
              htmlFor={
                state.terrainMode === "grade"
                  ? "running-grade"
                  : "running-elevation"
              }
            >
              {t("terrainLabel")}
            </FieldLabel>
            <ToolChoiceGroup
              label={t("terrainModeLabel")}
              value={state.terrainMode}
              onValueChange={(mode) =>
                handleTerrainModeChange(mode as RunningTerrainMode)
              }
              options={[
                {
                  value: "grade",
                  label: t("terrainModes.grade"),
                  id: "running-terrain-mode-grade",
                },
                {
                  value: "elevation",
                  label: t("terrainModes.elevation"),
                  id: "running-terrain-mode-elevation",
                },
              ]}
            />
          </div>

          {state.terrainMode === "grade" ? (
            <Field>
              <Input
                id="running-grade"
                type="number"
                inputMode="decimal"
                step="0.5"
                min={MIN_GRADE_PERCENT}
                max={MAX_GRADE_PERCENT}
                value={state.gradeText}
                aria-label={t("gradeLabel")}
                aria-invalid={showGradeError ? "true" : "false"}
                aria-describedby={
                  showGradeError ? "running-grade-error" : undefined
                }
                onChange={(e) =>
                  setState((current) => ({
                    ...current,
                    gradeText: e.target.value,
                  }))
                }
                onBlur={(e) => committed.commit("grade", e.target.value)}
                className={formStyles.input}
              />
              {gradeErrorText ? (
                <p id="running-grade-error" className={styles.fieldError}>
                  {gradeErrorText}
                </p>
              ) : (
                <p className={styles.fieldHint}>{t("gradeHint")}</p>
              )}
              <div
                className={styles.presetRow}
                role="group"
                aria-label={t("terrainPresetsLabel")}
              >
                {TERRAIN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-active={
                      gradeVal != null &&
                      Math.abs(gradeVal - preset.gradePercent) < 0.05
                        ? "true"
                        : "false"
                    }
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        gradeText: String(preset.gradePercent),
                      }))
                    }
                    className={styles.presetChip}
                  >
                    {t(`terrainPresets.${preset.id}`)}
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <Field>
              <div className={styles.fieldRowHead}>
                <span className={styles.paceSubLabel}>
                  {t("elevationLabel")}
                </span>
                <ToolChoiceGroup
                  label={t("elevationUnitLabel")}
                  value={state.elevationUnit}
                  onValueChange={(unit) =>
                    handleElevationUnitChange(unit as RunningElevationUnit)
                  }
                  options={[
                    {
                      value: "m",
                      label: t("elevationUnits.m"),
                      id: "running-elevation-unit-m",
                    },
                    {
                      value: "ft",
                      label: t("elevationUnits.ft"),
                      id: "running-elevation-unit-ft",
                    },
                  ]}
                />
              </div>
              <Input
                id="running-elevation"
                type="number"
                inputMode="numeric"
                step="10"
                min={elevMin}
                max={elevMax}
                value={state.elevationText}
                aria-label={t("elevationLabel")}
                aria-invalid={showElevationError ? "true" : "false"}
                aria-describedby={
                  showElevationError ? "running-elevation-error" : undefined
                }
                onChange={(e) =>
                  setState((current) => ({
                    ...current,
                    elevationText: e.target.value,
                  }))
                }
                onBlur={(e) => committed.commit("elevation", e.target.value)}
                className={formStyles.input}
              />
              {elevationErrorText ? (
                <p id="running-elevation-error" className={styles.fieldError}>
                  {elevationErrorText}
                </p>
              ) : (
                <p className={styles.fieldHint}>
                  {result?.gradeCapped
                    ? t("gradeCappedNote")
                    : t("elevationHint")}
                </p>
              )}
            </Field>
          )}
        </div>
      </div>

      {/* Results Column */}
      <div className={styles.resultsCol}>
        <div className={styles.resultsHead}>
          <h2 className={styles.resultsTitle}>{t("resultsTitle")}</h2>
          <div className={styles.resultActions}>
            <button
              type="button"
              onClick={handleCopySummary}
              disabled={!result}
              className={styles.actionButton}
            >
              {copyStatus === "copied" ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
              {copyStatus === "copied"
                ? t("actions.copied")
                : copyStatus === "error"
                  ? t("actions.copyError")
                  : t("actions.copy")}
            </button>
            <button
              type="button"
              onClick={handleShareLink}
              className={styles.actionButton}
            >
              {linkCopied ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Link2 className="size-3.5" aria-hidden="true" />
              )}
              {linkCopied ? t("actions.linkCopied") : t("actions.share")}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className={styles.actionButton}
            >
              <Printer className="size-3.5" aria-hidden="true" />
              {t("actions.print")}
            </button>
          </div>
        </div>

        {result ? (
          <>
            <div className={styles.primaryMetrics}>
              <div
                className={`${styles.metricCard} ${styles.metricCardPrimary}`}
              >
                <span className={styles.metricLabel}>
                  {t("metrics.grossLabel")}
                </span>
                <span
                  data-testid="gross-kcal"
                  className={styles.metricValue}
                >
                  {t("metrics.kcalValue", {
                    kcal: Math.round(result.grossKcal).toLocaleString("en-US"),
                  })}
                </span>
                <span className={styles.metricSub}>
                  {t("metrics.grossSub", {
                    resting: Math.round(result.restingKcal).toLocaleString(
                      "en-US",
                    ),
                  })}
                </span>
              </div>

              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {t("metrics.netLabel")}
                </span>
                <span data-testid="net-kcal" className={styles.metricValue}>
                  {t("metrics.kcalValue", {
                    kcal: Math.round(result.netKcal).toLocaleString("en-US"),
                  })}
                </span>
                <span className={styles.metricSub}>
                  {t("metrics.netSub")}
                </span>
              </div>
            </div>

            <div className={styles.resultGrid}>
              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {t("metrics.perKmLabel")}
                </span>
                <span
                  data-testid="per-km-kcal"
                  className={styles.metricValueCompact}
                >
                  {t("metrics.kcalValue", {
                    kcal: Math.round(result.grossKcalPerKm),
                  })}
                </span>
                <span className={styles.metricSub}>
                  {t("metrics.perKmSub", {
                    net: Math.round(result.netKcalPerKm),
                  })}
                </span>
              </div>

              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {t("metrics.perMileLabel")}
                </span>
                <span
                  data-testid="per-mile-kcal"
                  className={styles.metricValueCompact}
                >
                  {t("metrics.kcalValue", {
                    kcal: Math.round(result.grossKcalPerMile),
                  })}
                </span>
                <span className={styles.metricSub}>
                  {t("metrics.perMileSub", {
                    net: Math.round(result.netKcalPerMile),
                  })}
                </span>
              </div>

              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>
                  {t("metrics.perHourLabel")}
                </span>
                <span
                  data-testid="per-hour-kcal"
                  className={styles.metricValueCompact}
                >
                  {t("metrics.kcalPerHrValue", {
                    kcal: Math.round(result.grossKcalPerHour).toLocaleString(
                      "en-US",
                    ),
                  })}
                </span>
                <span className={styles.metricSub}>
                  {t("metrics.perHourSub", {
                    met: result.met.toFixed(1),
                    vo2: result.vo2.toFixed(1),
                  })}
                </span>
              </div>
            </div>

            <dl className={styles.summaryStrip}>
              <div>
                <dt>{t("summary.duration")}</dt>
                <dd data-testid="summary-duration">
                  {formatDurationClock(result.durationMinutes)}
                </dd>
              </div>
              <div>
                <dt>{t("summary.distance")}</dt>
                <dd data-testid="summary-distance">
                  {t("summary.distancePair", {
                    km: result.distanceKm.toFixed(2),
                    mi: result.distanceMiles.toFixed(2),
                  })}
                </dd>
              </div>
              <div>
                <dt>{t("summary.pace")}</dt>
                <dd data-testid="summary-pace">
                  {t("summary.pacePair", {
                    km: formatPaceMMSS(result.paceSecPerKm),
                    mi: formatPaceMMSS(result.paceSecPerMile),
                  })}
                </dd>
              </div>
              <div>
                <dt>{t("summary.grade")}</dt>
                <dd data-testid="summary-grade">
                  {t("summary.gradeValue", {
                    grade: formatClean(result.effectiveGradePercent, 1),
                    elev: Math.round(result.elevationGainMeters),
                  })}
                </dd>
              </div>
            </dl>

            {/* Glycogen & Race Fueling Callout */}
            <div className={styles.fuelingCard}>
              <div className={styles.fuelingHead}>
                <span className={styles.fuelingEyebrow}>
                  {t("fueling.eyebrow")}
                </span>
                <span
                  data-testid="carbs-burned"
                  className={styles.fuelingCarbsBadge}
                >
                  {t("fueling.carbsBurned", {
                    grams: result.fueling.carbsBurnedGrams,
                  })}
                </span>
              </div>
              <p
                data-testid="fueling-headline"
                className={styles.fuelingHeadline}
              >
                {fuelingHeadline}
              </p>
              <p className={styles.fuelingDetail}>{fuelingDetail}</p>
              <div className={styles.fuelingFooter}>
                <span>
                  {t("fueling.carbShare", {
                    pct: Math.round(result.fueling.carbFraction * 100),
                  })}
                </span>
                <Link href={fuelingGuideHref}>
                  {t("fueling.guideLink")} →
                </Link>
              </div>
            </div>
          </>
        ) : (
          <div role="alert" className={styles.invalidBanner}>
            {t("errors.invalidBanner")}
          </div>
        )}

        <p className={styles.acsmNote}>{t("acsmNote")}</p>

        <div className={styles.calloutLink}>
          <span>{t("paceHandoff")}</span>
          <Link href={paceCalculatorHref}>{t("paceHandoffLink")} →</Link>
        </div>
      </div>
    </section>
  );
}
