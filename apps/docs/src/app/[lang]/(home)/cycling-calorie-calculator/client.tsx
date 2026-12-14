"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { trackMarketingEvent } from "@/lib/analytics";
import {
  kgToLbs,
  kmhToMph,
  lbsToKg,
  mphToKmh,
  type FuelingEstimate,
  type SpeedUnit,
  type WeightUnit,
} from "@/lib/calorie-calculator";
import {
  CYCLING_DEFAULTS,
  CYCLING_INPUT_LIMITS,
  GROSS_EFFICIENCY_OPTIONS,
  STATIONARY_BIKE_METS,
  calculateCyclingCaloriesByPower,
  calculateCyclingCaloriesBySpeed,
  type BikeType,
  type CyclingCalculatorMode,
  type GrossEfficiency,
  type StationaryIntensity,
} from "@/lib/cycling-calories";
import styles from "./cycling-calorie-calculator.module.css";

type FieldKey = "weight" | "duration" | "speed" | "watts" | "powerDuration";

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: "cycling_calorie_calculator",
    lang: "en",
    ...properties,
  });
}

function parsePositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function isOutOfRange(raw: string, min: number, max: number): boolean {
  const parsed = parsePositiveNumber(raw);
  return parsed == null || parsed < min || parsed > max;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function serializeQuery({
  mode,
  bikeType,
  weight,
  weightUnit,
  duration,
  speed,
  speedUnit,
  stationaryIntensity,
  watts,
  powerDuration,
  efficiencyPct,
}: {
  mode: CyclingCalculatorMode;
  bikeType: BikeType;
  weight: string;
  weightUnit: WeightUnit;
  duration: string;
  speed: string;
  speedUnit: SpeedUnit;
  stationaryIntensity: StationaryIntensity;
  watts: string;
  powerDuration: string;
  efficiencyPct: string;
}): string {
  const params = new URLSearchParams();
  if (mode === "power") {
    params.set("mode", "power");
    if (watts.trim()) params.set("watts", watts.trim());
    if (powerDuration.trim()) params.set("min", powerDuration.trim());
    if (efficiencyPct !== "24") params.set("eff", efficiencyPct);
    return `?${params.toString()}`;
  }

  const isDefault =
    bikeType === CYCLING_DEFAULTS.bikeType &&
    weight.trim() === String(CYCLING_DEFAULTS.weightLbs) &&
    weightUnit === CYCLING_DEFAULTS.weightUnit &&
    duration.trim() === String(CYCLING_DEFAULTS.durationMin) &&
    speed.trim() === String(CYCLING_DEFAULTS.speedMph) &&
    speedUnit === CYCLING_DEFAULTS.speedUnit &&
    stationaryIntensity === CYCLING_DEFAULTS.stationaryIntensity;

  if (isDefault) return "";

  if (bikeType !== "road") params.set("bike", bikeType);
  if (weight.trim()) params.set("w", weight.trim());
  if (weightUnit !== "lbs") params.set("wu", weightUnit);
  if (duration.trim()) params.set("min", duration.trim());
  if (bikeType === "stationary") {
    params.set("int", stationaryIntensity);
  } else {
    if (speed.trim()) params.set("s", speed.trim());
    if (speedUnit !== "mph") params.set("su", speedUnit);
  }

  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function PrintCalorieChart() {
  const t = useTranslations("cyclingCalorieCalculator.client");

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

export function CyclingCalorieCalculatorClient() {
  const t = useTranslations("cyclingCalorieCalculator.client");
  const idPrefix = useId();

  const [mode, setMode] = useState<CyclingCalculatorMode>(
    CYCLING_DEFAULTS.mode,
  );
  const [bikeType, setBikeType] = useState<BikeType>(CYCLING_DEFAULTS.bikeType);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(
    CYCLING_DEFAULTS.weightUnit,
  );
  const [weightInput, setWeightInput] = useState<string>(
    String(CYCLING_DEFAULTS.weightLbs),
  );
  const [durationInput, setDurationInput] = useState<string>(
    String(CYCLING_DEFAULTS.durationMin),
  );
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>(
    CYCLING_DEFAULTS.speedUnit,
  );
  const [speedInput, setSpeedInput] = useState<string>(
    String(CYCLING_DEFAULTS.speedMph),
  );
  const [stationaryIntensity, setStationaryIntensity] =
    useState<StationaryIntensity>(CYCLING_DEFAULTS.stationaryIntensity);

  // Mode 2: Power meter watts
  const [wattsInput, setWattsInput] = useState<string>(
    String(CYCLING_DEFAULTS.avgWatts),
  );
  const [powerDurationInput, setPowerDurationInput] = useState<string>(
    String(CYCLING_DEFAULTS.durationMin),
  );
  const [efficiencyPct, setEfficiencyPct] = useState<string>("24");

  const [blurred, setBlurred] = useState<Record<FieldKey, boolean>>({
    weight: false,
    duration: false,
    speed: false,
    watts: false,
    powerDuration: false,
  });
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveErrorAnnouncement, setLiveErrorAnnouncement] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const started = useRef(false);
  const speedTabRef = useRef<HTMLButtonElement>(null);
  const powerTabRef = useRef<HTMLButtonElement>(null);

  // Restore shared URL query parameters after SSR so initial HTML stays deterministic.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    const paramMode = params.get("mode");
    if (paramMode === "power" || paramMode === "speed") {
      setMode(paramMode);
    }
    const paramBike = params.get("bike");
    if (
      paramBike === "road" ||
      paramBike === "mtb" ||
      paramBike === "stationary"
    ) {
      setBikeType(paramBike);
    }
    const paramWu = params.get("wu");
    if (paramWu === "lbs" || paramWu === "kg") {
      setWeightUnit(paramWu);
    }
    const paramW = params.get("w");
    if (paramW && /^\d+(\.\d+)?$/.test(paramW)) {
      setWeightInput(paramW);
    }
    const paramMin = params.get("min");
    if (paramMin && /^\d+(\.\d+)?$/.test(paramMin)) {
      setDurationInput(paramMin);
      setPowerDurationInput(paramMin);
    }
    const paramSu = params.get("su");
    if (paramSu === "mph" || paramSu === "kmh") {
      setSpeedUnit(paramSu);
    }
    const paramS = params.get("s");
    if (paramS && /^\d+(\.\d+)?$/.test(paramS)) {
      setSpeedInput(paramS);
    }
    const paramInt = params.get("int");
    if (
      paramInt === "light" ||
      paramInt === "moderate" ||
      paramInt === "vigorous"
    ) {
      setStationaryIntensity(paramInt);
    }
    const paramWatts = params.get("watts");
    if (paramWatts && /^\d+(\.\d+)?$/.test(paramWatts)) {
      setWattsInput(paramWatts);
    }
    const paramEff = params.get("eff");
    if (
      paramEff &&
      GROSS_EFFICIENCY_OPTIONS.some(
        (e) => String(Math.round(e * 100)) === paramEff,
      )
    ) {
      setEfficiencyPct(paramEff);
    }
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Keep URL query synchronized with calculator state
  useEffect(() => {
    if (!hydrated) return;
    const nextSearch = serializeQuery({
      mode,
      bikeType,
      weight: weightInput,
      weightUnit,
      duration: durationInput,
      speed: speedInput,
      speedUnit,
      stationaryIntensity,
      watts: wattsInput,
      powerDuration: powerDurationInput,
      efficiencyPct,
    });
    if (window.location.search !== nextSearch) {
      const targetUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", targetUrl);
    }
  }, [
    hydrated,
    mode,
    bikeType,
    weightInput,
    weightUnit,
    durationInput,
    speedInput,
    speedUnit,
    stationaryIntensity,
    wattsInput,
    powerDurationInput,
    efficiencyPct,
  ]);

  function markStarted(source: string) {
    if (!started.current) {
      started.current = true;
      track("tool_started", { source });
    }
  }

  function handleFieldChange(
    field: FieldKey,
    setter: (v: string) => void,
    value: string,
  ) {
    setter(value);
    setBlurred((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
    setLiveErrorAnnouncement("");
    markStarted(field);
  }

  function handleFieldBlur(field: FieldKey, errorMessage: string | null) {
    setBlurred((prev) => ({ ...prev, [field]: true }));
    if (errorMessage) {
      setLiveErrorAnnouncement(errorMessage);
    } else {
      setLiveErrorAnnouncement("");
      track("tool_completed", { mode });
    }
  }

  function switchWeightUnit(nextUnit: WeightUnit) {
    if (nextUnit === weightUnit) return;
    const current = parsePositiveNumber(weightInput);
    setWeightUnit(nextUnit);
    if (current != null && current > 0) {
      const targetLimits =
        nextUnit === "kg"
          ? CYCLING_INPUT_LIMITS.weightKg
          : CYCLING_INPUT_LIMITS.weightLbs;
      const converted =
        nextUnit === "kg"
          ? Math.round(lbsToKg(current) * 10) / 10
          : Math.round(kgToLbs(current));
      setWeightInput(
        String(clamp(converted, targetLimits.min, targetLimits.max)),
      );
    }
    setBlurred((prev) => ({ ...prev, weight: false }));
    markStarted("weight_unit");
  }

  function switchSpeedUnit(nextUnit: SpeedUnit) {
    if (nextUnit === speedUnit) return;
    const current = parsePositiveNumber(speedInput);
    setSpeedUnit(nextUnit);
    if (current != null && current > 0) {
      const targetLimits =
        nextUnit === "kmh"
          ? CYCLING_INPUT_LIMITS.speedKmh
          : CYCLING_INPUT_LIMITS.speedMph;
      const converted =
        nextUnit === "kmh"
          ? Math.round(mphToKmh(current) * 10) / 10
          : Math.round(kmhToMph(current) * 10) / 10;
      setSpeedInput(
        String(clamp(converted, targetLimits.min, targetLimits.max)),
      );
    }
    setBlurred((prev) => ({ ...prev, speed: false }));
    markStarted("speed_unit");
  }

  function selectMode(nextMode: CyclingCalculatorMode) {
    setMode(nextMode);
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
    const nextMode: CyclingCalculatorMode =
      event.key === "Home"
        ? "speed"
        : event.key === "End"
          ? "power"
          : mode === "speed"
            ? "power"
            : "speed";
    selectMode(nextMode);
    (nextMode === "speed" ? speedTabRef : powerTabRef).current?.focus();
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      track("tool_shared", { mode });
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  function resetDefaults() {
    setMode(CYCLING_DEFAULTS.mode);
    setBikeType(CYCLING_DEFAULTS.bikeType);
    setWeightUnit(CYCLING_DEFAULTS.weightUnit);
    setWeightInput(String(CYCLING_DEFAULTS.weightLbs));
    setDurationInput(String(CYCLING_DEFAULTS.durationMin));
    setSpeedUnit(CYCLING_DEFAULTS.speedUnit);
    setSpeedInput(String(CYCLING_DEFAULTS.speedMph));
    setStationaryIntensity(CYCLING_DEFAULTS.stationaryIntensity);
    setWattsInput(String(CYCLING_DEFAULTS.avgWatts));
    setPowerDurationInput(String(CYCLING_DEFAULTS.durationMin));
    setEfficiencyPct("24");
    setBlurred({
      weight: false,
      duration: false,
      speed: false,
      watts: false,
      powerDuration: false,
    });
    setLiveErrorAnnouncement("");
  }

  function formatFuelingSummary(fueling: FuelingEstimate): string {
    if (fueling.fuelingTier === "short") {
      return t("results.fuelingShort");
    }
    if (fueling.recommendedGels === 1) {
      return t("results.fuelingOneGel", {
        gramsPerHour: fueling.recommendedIntakeGramsPerHour,
      });
    }
    return t("results.fuelingMultiGels", {
      gramsPerHour: fueling.recommendedIntakeGramsPerHour,
      gels: fueling.recommendedGels,
    });
  }

  const bikeTypeOptions: readonly { value: BikeType; label: string }[] = [
    { value: "road", label: t("bikeTypes.road") },
    { value: "mtb", label: t("bikeTypes.mtb") },
    { value: "stationary", label: t("bikeTypes.stationary") },
  ];

  const stationaryOptions: readonly {
    value: StationaryIntensity;
    label: string;
  }[] = [
    {
      value: "light",
      label: t("stationary.options.light", {
        met: STATIONARY_BIKE_METS.light.toFixed(1),
      }),
    },
    {
      value: "moderate",
      label: t("stationary.options.moderate", {
        met: STATIONARY_BIKE_METS.moderate.toFixed(1),
      }),
    },
    {
      value: "vigorous",
      label: t("stationary.options.vigorous", {
        met: STATIONARY_BIKE_METS.vigorous.toFixed(1),
      }),
    },
  ];

  const efficiencyOptions: readonly { value: string; label: string }[] =
    GROSS_EFFICIENCY_OPTIONS.map((eff) => {
      const pct = Math.round(eff * 100);
      return {
        value: String(pct),
        label:
          eff === 0.24
            ? t("fields.efficiency.optionDefault", { pct })
            : t("fields.efficiency.option", { pct }),
      };
    });

  // Raw validation messages from en.json
  const weightLimits =
    weightUnit === "lbs"
      ? CYCLING_INPUT_LIMITS.weightLbs
      : CYCLING_INPUT_LIMITS.weightKg;
  const speedLimits =
    speedUnit === "mph"
      ? CYCLING_INPUT_LIMITS.speedMph
      : CYCLING_INPUT_LIMITS.speedKmh;

  const weightErrorRaw = isOutOfRange(
    weightInput,
    weightLimits.min,
    weightLimits.max,
  )
    ? weightUnit === "lbs"
      ? t("fields.weight.errorLbs")
      : t("fields.weight.errorKg")
    : null;
  const durationErrorRaw = isOutOfRange(
    durationInput,
    CYCLING_INPUT_LIMITS.durationMin.min,
    CYCLING_INPUT_LIMITS.durationMin.max,
  )
    ? t("fields.duration.error")
    : null;
  const speedRequired = bikeType === "road";
  const speedErrorRaw =
    bikeType === "stationary"
      ? null
      : !speedRequired && speedInput.trim() === ""
        ? null
        : isOutOfRange(speedInput, speedLimits.min, speedLimits.max)
          ? speedUnit === "mph"
            ? t("fields.speed.errorMph")
            : t("fields.speed.errorKmh")
          : null;
  const wattsErrorRaw = isOutOfRange(
    wattsInput,
    CYCLING_INPUT_LIMITS.avgWatts.min,
    CYCLING_INPUT_LIMITS.avgWatts.max,
  )
    ? t("fields.watts.error")
    : null;
  const powerDurationErrorRaw = isOutOfRange(
    powerDurationInput,
    CYCLING_INPUT_LIMITS.durationMin.min,
    CYCLING_INPUT_LIMITS.durationMin.max,
  )
    ? t("fields.powerDuration.error")
    : null;

  // Visible errors are strictly gated on blur so typing never flashes premature invalid states
  const weightError = blurred.weight ? weightErrorRaw : null;
  const durationError = blurred.duration ? durationErrorRaw : null;
  const speedError = blurred.speed ? speedErrorRaw : null;
  const wattsError = blurred.watts ? wattsErrorRaw : null;
  const powerDurationError = blurred.powerDuration
    ? powerDurationErrorRaw
    : null;

  const parsedWeight = parsePositiveNumber(weightInput);
  const parsedDuration = parsePositiveNumber(durationInput);
  const parsedSpeed = parsePositiveNumber(speedInput);
  const parsedWatts = parsePositiveNumber(wattsInput);
  const parsedPowerDuration = parsePositiveNumber(powerDurationInput);
  const parsedEfficiency = (Number(efficiencyPct) / 100) as GrossEfficiency;

  const speedResult =
    !weightErrorRaw &&
    !durationErrorRaw &&
    !speedErrorRaw &&
    parsedWeight != null &&
    parsedDuration != null
      ? calculateCyclingCaloriesBySpeed({
          bikeType,
          weight: parsedWeight,
          weightUnit,
          durationMin: parsedDuration,
          speed: parsedSpeed ?? undefined,
          speedUnit,
          stationaryIntensity,
        })
      : null;

  const powerResult =
    !wattsErrorRaw &&
    !powerDurationErrorRaw &&
    parsedWatts != null &&
    parsedPowerDuration != null
      ? calculateCyclingCaloriesByPower({
          avgWatts: parsedWatts,
          durationMin: parsedPowerDuration,
          grossEfficiency: parsedEfficiency,
        })
      : null;

  const speedTabId = `${idPrefix}-tab-speed`;
  const powerTabId = `${idPrefix}-tab-power`;

  const weightEquivalentText =
    parsedWeight && !weightErrorRaw
      ? weightUnit === "lbs"
        ? t("fields.weight.equivKg", {
            value: lbsToKg(parsedWeight).toFixed(1),
          })
        : t("fields.weight.equivLbs", {
            value: Math.round(kgToLbs(parsedWeight)),
          })
      : "";

  const speedEquivalentText =
    parsedSpeed && !speedErrorRaw
      ? speedUnit === "mph"
        ? t("fields.speed.equivKmh", {
            value: mphToKmh(parsedSpeed).toFixed(1),
          })
        : t("fields.speed.equivMph", {
            value: kmhToMph(parsedSpeed).toFixed(1),
          })
      : "";

  const effortLabel = speedResult
    ? t(`effortBands.${speedResult.effortBandId}`)
    : "";

  return (
    <section
      id="calculator"
      aria-label={t("regionLabel")}
      className={styles.calculator}
    >
      <div className={styles.calculatorTop}>
        <div
          role="tablist"
          aria-label={t("tablistLabel")}
          className={styles.tablist}
          onKeyDown={handleTabKeyDown}
        >
          <button
            ref={speedTabRef}
            type="button"
            role="tab"
            id={speedTabId}
            aria-selected={mode === "speed"}
            tabIndex={mode === "speed" ? 0 : -1}
            className={styles.tabButton}
            onClick={() => selectMode("speed")}
          >
            {t("tabs.speed")}
          </button>
          <button
            ref={powerTabRef}
            type="button"
            role="tab"
            id={powerTabId}
            aria-selected={mode === "power"}
            tabIndex={mode === "power" ? 0 : -1}
            className={styles.tabButton}
            onClick={() => selectMode("power")}
          >
            <span>{t("tabs.power")}</span>
            <span className={styles.tabBadge}>{t("tabs.powerBadge")}</span>
          </button>
        </div>
        <div className={styles.toolbarActions}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copyShareLink}
          >
            {copiedLink ? t("actions.linkCopied") : t("actions.copyLink")}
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

      {/* Mode 1 Panel: Speed & Bike Type (METs) */}
      <div
        role="tabpanel"
        aria-labelledby={speedTabId}
        hidden={mode !== "speed"}
      >
        <div className={styles.tabPanelWrapper}>
          <div className={styles.controlRow}>
            <span id="bike-type-label" className={styles.controlLabel}>
              {t("bikeTypes.label")}
            </span>
            <ToolChoiceGroup
              value={bikeType}
              onValueChange={(next) => {
                setBikeType(next);
                setBlurred((prev) => ({ ...prev, speed: false }));
                markStarted("bike_type");
              }}
              label={t("bikeTypes.label")}
              presentation="segmented"
              options={bikeTypeOptions}
            />
          </div>

          <FieldGroup className={styles.inputGrid}>
            <Field data-invalid={Boolean(weightError) || undefined}>
              <FieldLabel htmlFor="cycling-weight">
                {t("fields.weight.label")}
              </FieldLabel>
              <FieldDescription id="cycling-weight-hint">
                {weightUnit === "lbs"
                  ? t("fields.weight.rangeLbs")
                  : t("fields.weight.rangeKg")}
                {weightEquivalentText}
              </FieldDescription>
              <div className={styles.inputWithUnit}>
                <Input
                  id="cycling-weight"
                  name="cycling-weight"
                  type="text"
                  inputMode="decimal"
                  value={weightInput}
                  aria-invalid={weightError ? "true" : "false"}
                  aria-describedby={
                    weightError
                      ? "cycling-weight-hint cycling-weight-error"
                      : "cycling-weight-hint"
                  }
                  onChange={(e) =>
                    handleFieldChange("weight", setWeightInput, e.target.value)
                  }
                  onBlur={() => handleFieldBlur("weight", weightErrorRaw)}
                  autoComplete="off"
                />
                <div
                  className={styles.unitSwitch}
                  role="group"
                  aria-label={t("fields.weight.unitGroupLabel")}
                >
                  <button
                    type="button"
                    id="weight-unit-lbs"
                    className={styles.unitToggle}
                    aria-pressed={weightUnit === "lbs"}
                    onClick={() => switchWeightUnit("lbs")}
                  >
                    {t("fields.weight.unitLbs")}
                  </button>
                  <button
                    type="button"
                    id="weight-unit-kg"
                    className={styles.unitToggle}
                    aria-pressed={weightUnit === "kg"}
                    onClick={() => switchWeightUnit("kg")}
                  >
                    {t("fields.weight.unitKg")}
                  </button>
                </div>
              </div>
              {weightError ? (
                <p id="cycling-weight-error" className={styles.fieldError}>
                  {weightError}
                </p>
              ) : null}
            </Field>

            <Field data-invalid={Boolean(durationError) || undefined}>
              <FieldLabel htmlFor="cycling-duration">
                {t("fields.duration.label")}
              </FieldLabel>
              <FieldDescription id="cycling-duration-hint">
                {t("fields.duration.hint")}
              </FieldDescription>
              <Input
                id="cycling-duration"
                name="cycling-duration"
                type="text"
                inputMode="decimal"
                value={durationInput}
                aria-invalid={durationError ? "true" : "false"}
                aria-describedby={
                  durationError
                    ? "cycling-duration-hint cycling-duration-error"
                    : "cycling-duration-hint"
                }
                onChange={(e) =>
                  handleFieldChange(
                    "duration",
                    setDurationInput,
                    e.target.value,
                  )
                }
                onBlur={() => handleFieldBlur("duration", durationErrorRaw)}
                autoComplete="off"
              />
              {durationError ? (
                <p id="cycling-duration-error" className={styles.fieldError}>
                  {durationError}
                </p>
              ) : null}
            </Field>

            {bikeType === "stationary" ? (
              <div className={styles.controlRow}>
                <span className={styles.controlLabel}>
                  {t("stationary.label")}
                </span>
                <FieldDescription id="stationary-intensity-hint">
                  {t(`stationary.details.${stationaryIntensity}`)}
                </FieldDescription>
                <ToolChoiceGroup
                  value={stationaryIntensity}
                  onValueChange={(next) => {
                    setStationaryIntensity(next);
                    markStarted("stationary_intensity");
                  }}
                  label={t("stationary.groupLabel")}
                  presentation="chips"
                  options={stationaryOptions}
                />
              </div>
            ) : (
              <Field data-invalid={Boolean(speedError) || undefined}>
                <FieldLabel htmlFor="cycling-speed">
                  {bikeType === "mtb"
                    ? t("fields.speed.labelOptional")
                    : t("fields.speed.label")}
                </FieldLabel>
                <FieldDescription id="cycling-speed-hint">
                  {bikeType === "mtb"
                    ? t("fields.speed.mtbHint")
                    : `${
                        speedUnit === "mph"
                          ? t("fields.speed.rangeMph")
                          : t("fields.speed.rangeKmh")
                      }${speedEquivalentText}`}
                </FieldDescription>
                <div className={styles.inputWithUnit}>
                  <Input
                    id="cycling-speed"
                    name="cycling-speed"
                    type="text"
                    inputMode="decimal"
                    value={speedInput}
                    aria-invalid={speedError ? "true" : "false"}
                    aria-describedby={
                      speedError
                        ? "cycling-speed-hint cycling-speed-error"
                        : "cycling-speed-hint"
                    }
                    onChange={(e) =>
                      handleFieldChange("speed", setSpeedInput, e.target.value)
                    }
                    onBlur={() => handleFieldBlur("speed", speedErrorRaw)}
                    autoComplete="off"
                  />
                  <div
                    className={styles.unitSwitch}
                    role="group"
                    aria-label={t("fields.speed.unitGroupLabel")}
                  >
                    <button
                      type="button"
                      id="speed-unit-mph"
                      className={styles.unitToggle}
                      aria-pressed={speedUnit === "mph"}
                      onClick={() => switchSpeedUnit("mph")}
                    >
                      {t("fields.speed.unitMph")}
                    </button>
                    <button
                      type="button"
                      id="speed-unit-kmh"
                      className={styles.unitToggle}
                      aria-pressed={speedUnit === "kmh"}
                      onClick={() => switchSpeedUnit("kmh")}
                    >
                      {t("fields.speed.unitKmh")}
                    </button>
                  </div>
                </div>
                {speedError ? (
                  <p id="cycling-speed-error" className={styles.fieldError}>
                    {speedError}
                  </p>
                ) : null}
              </Field>
            )}
          </FieldGroup>

          {speedResult ? (
            <div className={styles.metaPillRow}>
              <span className={styles.metaPill}>
                {t("meta.metBadge", { met: speedResult.met.toFixed(1) })}
              </span>
              <span>{effortLabel}</span>
              {speedResult.distanceMiles != null &&
              speedResult.distanceKm != null ? (
                <span>
                  {speedUnit === "mph"
                    ? t("meta.distanceMph", {
                        miles: speedResult.distanceMiles.toFixed(1),
                        km: speedResult.distanceKm.toFixed(1),
                      })
                    : t("meta.distanceKmh", {
                        km: speedResult.distanceKm.toFixed(1),
                        miles: speedResult.distanceMiles.toFixed(1),
                      })}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Mode 2 Panel: Power Meter Watts */}
      <div
        role="tabpanel"
        aria-labelledby={powerTabId}
        hidden={mode !== "power"}
      >
        <div className={styles.tabPanelWrapper}>
          <FieldGroup className={styles.inputGridTwo}>
            <Field data-invalid={Boolean(wattsError) || undefined}>
              <FieldLabel htmlFor="cycling-watts">
                {t("fields.watts.label")}
              </FieldLabel>
              <FieldDescription id="cycling-watts-hint">
                {t("fields.watts.hint")}
              </FieldDescription>
              <Input
                id="cycling-watts"
                name="cycling-watts"
                type="text"
                inputMode="decimal"
                value={wattsInput}
                aria-invalid={wattsError ? "true" : "false"}
                aria-describedby={
                  wattsError
                    ? "cycling-watts-hint cycling-watts-error"
                    : "cycling-watts-hint"
                }
                onChange={(e) =>
                  handleFieldChange("watts", setWattsInput, e.target.value)
                }
                onBlur={() => handleFieldBlur("watts", wattsErrorRaw)}
                autoComplete="off"
              />
              {wattsError ? (
                <p id="cycling-watts-error" className={styles.fieldError}>
                  {wattsError}
                </p>
              ) : null}
            </Field>

            <Field data-invalid={Boolean(powerDurationError) || undefined}>
              <FieldLabel htmlFor="cycling-power-duration">
                {t("fields.powerDuration.label")}
              </FieldLabel>
              <FieldDescription id="cycling-power-duration-hint">
                {t("fields.powerDuration.hint")}
              </FieldDescription>
              <Input
                id="cycling-power-duration"
                name="cycling-power-duration"
                type="text"
                inputMode="decimal"
                value={powerDurationInput}
                aria-invalid={powerDurationError ? "true" : "false"}
                aria-describedby={
                  powerDurationError
                    ? "cycling-power-duration-hint cycling-power-duration-error"
                    : "cycling-power-duration-hint"
                }
                onChange={(e) =>
                  handleFieldChange(
                    "powerDuration",
                    setPowerDurationInput,
                    e.target.value,
                  )
                }
                onBlur={() =>
                  handleFieldBlur("powerDuration", powerDurationErrorRaw)
                }
                autoComplete="off"
              />
              {powerDurationError ? (
                <p
                  id="cycling-power-duration-error"
                  className={styles.fieldError}
                >
                  {powerDurationError}
                </p>
              ) : null}
            </Field>
          </FieldGroup>

          <div className={styles.controlRow}>
            <span className={styles.controlLabel}>
              {t("fields.efficiency.label")}
            </span>
            <FieldDescription>{t("fields.efficiency.hint")}</FieldDescription>
            <ToolChoiceGroup
              value={efficiencyPct}
              onValueChange={(next) => {
                setEfficiencyPct(next);
                markStarted("efficiency");
              }}
              label={t("fields.efficiency.label")}
              presentation="chips"
              options={efficiencyOptions}
            />
          </div>
        </div>
      </div>

      {/* Live Result Panel */}
      <div id="result" className={styles.resultPanel}>
        {mode === "speed" ? (
          speedResult ? (
            <>
              <div className={styles.resultHeader}>
                <h2>{t("results.speedTitle")}</h2>
                <span className={styles.resultContext}>
                  {t("results.speedContext", {
                    effort: effortLabel,
                    minutes: speedResult.durationMin,
                    weightKg: speedResult.weightKg.toFixed(1),
                  })}
                </span>
              </div>

              <dl className={styles.metricGrid}>
                <div className={styles.metricCard}>
                  <dt>{t("results.grossLabel")}</dt>
                  <dd data-testid="gross-kcal">
                    {t("results.kcalValue", {
                      value: formatNumber(speedResult.grossKcal),
                    })}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.grossSub")}
                  </span>
                </div>
                <div className={styles.metricCard}>
                  <dt>{t("results.netLabel")}</dt>
                  <dd data-testid="net-kcal">
                    {t("results.kcalValue", {
                      value: formatNumber(speedResult.netKcal),
                    })}
                  </dd>
                  <span className={styles.metricSub}>{t("results.netSub")}</span>
                </div>
                <div className={styles.metricCard}>
                  <dt>{t("results.rateLabel")}</dt>
                  <dd data-testid="kcal-per-hour">
                    {t("results.kcalPerHourValue", {
                      value: formatNumber(speedResult.kcalPerHour),
                    })}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.rateMetSub", {
                      met: speedResult.met.toFixed(1),
                    })}
                  </span>
                </div>
                <div className={styles.metricCard}>
                  <dt>
                    {speedUnit === "mph"
                      ? t("results.perMileLabel")
                      : t("results.perKmLabel")}
                  </dt>
                  <dd data-testid="kcal-per-distance">
                    {speedUnit === "mph"
                      ? speedResult.kcalPerMile != null
                        ? t("results.kcalPerMileValue", {
                            value: Math.round(speedResult.kcalPerMile),
                          })
                        : t("results.dash")
                      : speedResult.kcalPerKm != null
                        ? t("results.kcalPerKmValue", {
                            value: Math.round(speedResult.kcalPerKm),
                          })
                        : t("results.dash")}
                  </dd>
                  <span className={styles.metricSub}>
                    {bikeType === "stationary"
                      ? t("results.stationaryDistanceSub")
                      : speedUnit === "mph" && speedResult.kcalPerKm != null
                        ? t("results.kcalPerKmValue", {
                            value: Math.round(speedResult.kcalPerKm),
                          })
                        : speedResult.kcalPerMile != null
                          ? t("results.kcalPerMileValue", {
                              value: Math.round(speedResult.kcalPerMile),
                            })
                          : t("results.addSpeedSub")}
                  </span>
                </div>
              </dl>

              <div className={styles.fuelingBar}>
                <div className={styles.fuelingStats}>
                  <span className={styles.fuelingLabel}>
                    {t("results.carbsLabel")}
                  </span>
                  <span
                    className={styles.fuelingValue}
                    data-testid="carbs-grams"
                  >
                    {t("results.carbsValue", {
                      grams: speedResult.fueling.carbsBurnedGrams,
                    })}
                  </span>
                  <span className={styles.metricSub}>
                    {t("results.carbsShareMet", {
                      pct: Math.round(speedResult.fueling.carbFraction * 100),
                    })}
                  </span>
                </div>
                <div className={styles.fuelingGuide}>
                  {t("results.fuelingPrefix", {
                    summary: formatFuelingSummary(speedResult.fueling),
                  })}
                </div>
              </div>
            </>
          ) : (
            <p className={styles.invalidNotice}>
              {bikeType === "road"
                ? t("results.invalidSpeedRoad")
                : t("results.invalidSpeedOther")}
            </p>
          )
        ) : powerResult ? (
          <>
            <div className={styles.resultHeader}>
              <h2>{t("results.powerTitle")}</h2>
              <span className={styles.resultContext}>
                {t("results.powerContext", {
                  watts: powerResult.avgWatts,
                  minutes: powerResult.durationMin,
                  efficiencyPct: Math.round(powerResult.grossEfficiency * 100),
                })}
              </span>
            </div>

            <dl className={styles.metricGrid}>
              <div className={styles.metricCard}>
                <dt>{t("results.powerCaloriesLabel")}</dt>
                <dd data-testid="power-kcal">
                  {t("results.kcalValue", {
                    value: formatNumber(powerResult.grossKcal),
                  })}
                </dd>
                <span className={styles.metricSub}>
                  {t("results.powerCaloriesSub", {
                    efficiencyPct: Math.round(
                      powerResult.grossEfficiency * 100,
                    ),
                    kcalPerKj: powerResult.kcalPerKj.toFixed(3),
                  })}
                </span>
              </div>
              <div className={styles.metricCard}>
                <dt>{t("results.workLabel")}</dt>
                <dd data-testid="power-kj">
                  {t("results.kjValue", {
                    value: formatNumber(powerResult.kilojoules),
                  })}
                </dd>
                <span className={styles.metricSub}>{t("results.workSub")}</span>
              </div>
              <div className={styles.metricCard}>
                <dt>{t("results.rangeLabel")}</dt>
                <dd data-testid="power-range">
                  {t("results.kcalRangeValue", {
                    low: formatNumber(powerResult.kcalRangeLow),
                    high: formatNumber(powerResult.kcalRangeHigh),
                  })}
                </dd>
                <span className={styles.metricSub}>
                  {t("results.rangeSub")}
                </span>
              </div>
              <div className={styles.metricCard}>
                <dt>{t("results.rateLabel")}</dt>
                <dd data-testid="power-kcal-per-hour">
                  {t("results.kcalPerHourValue", {
                    value: formatNumber(powerResult.kcalPerHour),
                  })}
                </dd>
                <span className={styles.metricSub}>
                  {t("results.ratePowerSub")}
                </span>
              </div>
            </dl>

            <div className={styles.fuelingBar}>
              <div className={styles.fuelingStats}>
                <span className={styles.fuelingLabel}>
                  {t("results.carbsLabel")}
                </span>
                <span
                  className={styles.fuelingValue}
                  data-testid="power-carbs-grams"
                >
                  {t("results.carbsValue", {
                    grams: powerResult.fueling.carbsBurnedGrams,
                  })}
                </span>
                <span className={styles.metricSub}>
                  {t("results.carbsSharePower", {
                    pct: Math.round(powerResult.fueling.carbFraction * 100),
                  })}
                </span>
              </div>
              <div className={styles.fuelingGuide}>
                {t("results.fuelingPrefix", {
                  summary: formatFuelingSummary(powerResult.fueling),
                })}
              </div>
            </div>
          </>
        ) : (
          <p className={styles.invalidNotice}>{t("results.invalidPower")}</p>
        )}

        <div className={styles.resultCtas}>
          <TrackedLink
            href="/power-zones-calculator"
            className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
            eventName="related_tool_clicked"
            eventProperties={{
              tool_id: "cycling_calorie_calculator",
              location: "result_cta",
              href: "/power-zones-calculator",
              label: t("ctas.powerZones"),
            }}
          >
            <span>{t("ctas.powerZones")}</span>
            <span aria-hidden="true">→</span>
          </TrackedLink>
          <TrackedLink
            href="/ftp-calculator"
            className={styles.resultCtaLink}
            eventName="related_tool_clicked"
            eventProperties={{
              tool_id: "cycling_calorie_calculator",
              location: "result_cta",
              href: "/ftp-calculator",
              label: t("ctas.ftp"),
            }}
          >
            <span>{t("ctas.ftp")}</span>
            <span aria-hidden="true">→</span>
          </TrackedLink>
          <TrackedLink
            href="/critical-power-calculator"
            className={styles.resultCtaLink}
            eventName="related_tool_clicked"
            eventProperties={{
              tool_id: "cycling_calorie_calculator",
              location: "result_cta",
              href: "/critical-power-calculator",
              label: t("ctas.criticalPower"),
            }}
          >
            <span>{t("ctas.criticalPower")}</span>
            <span aria-hidden="true">→</span>
          </TrackedLink>
        </div>
      </div>

      {/* Single polite live region for blur-triggered field validation announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveErrorAnnouncement}
      </div>
    </section>
  );
}
