"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { AlertTriangle, ArrowRight, Check, Printer, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_HEAT_PACE_STATE,
  HEAT_WEATHER_PRESETS,
  MAX_DEW_POINT_C,
  MAX_DEW_POINT_F,
  MAX_HUMIDITY_PCT,
  MAX_TEMP_C,
  MAX_TEMP_F,
  MIN_DEW_POINT_C,
  MIN_DEW_POINT_F,
  MIN_HUMIDITY_PCT,
  MIN_TEMP_C,
  MIN_TEMP_F,
  buildHeatPaceSearch,
  calculateDewPointC,
  calculateHeatAdjustedPace,
  calculateRelativeHumidityPct,
  celsiusToFahrenheit,
  clampDewPoint,
  clampTemperature,
  convertPaceSec,
  convertTemperature,
  fahrenheitToCelsius,
  isValidDewPoint,
  isValidHumidity,
  isValidPaceSec,
  isValidTemperature,
  matchHeatWeatherPreset,
  parseHeatPaceQuery,
  splitPaceSec,
  type HeatInputMode,
  type HeatPaceUnit,
  type HeatWeatherPreset,
  type TemperatureUnit,
} from "@/lib/heat-adjusted-pace";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./heat-adjusted-pace-calculator.module.css";

function readNumber(text: string): number | null {
  if (!text.trim()) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function readNonNegativeInt(text: string): number | null {
  if (!text.trim()) return null;
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 0) return null;
  return parsed;
}

function formatInputNumber(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "";
  return String(Number(value.toFixed(decimals)));
}

function parsePaceInputs(minText: string, secText: string): number | null {
  const mins = readNonNegativeInt(minText);
  const secs = secText.trim() === "" ? 0 : readNonNegativeInt(secText);
  if (mins == null || secs == null || secs >= 60) return null;
  return mins * 60 + secs;
}

export function HeatAdjustedPaceClient() {
  const t = useTranslations("heatAdjustedPaceCalculator.client");
  const committed = useCommittedFields();

  const initialPace = splitPaceSec(DEFAULT_HEAT_PACE_STATE.basePaceSecPerUnit);

  const [inputMode, setInputMode] = useState<HeatInputMode>(
    DEFAULT_HEAT_PACE_STATE.inputMode,
  );
  const [tempUnit, setTempUnit] = useState<TemperatureUnit>(
    DEFAULT_HEAT_PACE_STATE.tempUnit,
  );
  const [paceUnit, setPaceUnit] = useState<HeatPaceUnit>(
    DEFAULT_HEAT_PACE_STATE.paceUnit,
  );
  const [paceMinText, setPaceMinText] = useState(String(initialPace.minutes));
  const [paceSecText, setPaceSecText] = useState(
    String(initialPace.seconds).padStart(2, "0"),
  );
  const [tempText, setTempText] = useState(
    String(DEFAULT_HEAT_PACE_STATE.tempValue),
  );
  const [humidityText, setHumidityText] = useState(
    String(DEFAULT_HEAT_PACE_STATE.humidityPct),
  );
  const [dewPointText, setDewPointText] = useState(
    String(DEFAULT_HEAT_PACE_STATE.dewPointValue),
  );
  const [acclimated, setAcclimated] = useState(
    DEFAULT_HEAT_PACE_STATE.acclimated,
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle",
  );
  const [urlReady, setUrlReady] = useState(false);

  // Restore shared URL query parameters before first paint so SSR HTML never flashes.
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if ([...params.keys()].length > 0) {
      const parsed = parseHeatPaceQuery(params);
      const parts = splitPaceSec(parsed.basePaceSecPerUnit);
      setInputMode(parsed.inputMode);
      setTempUnit(parsed.tempUnit);
      setPaceUnit(parsed.paceUnit);
      setPaceMinText(String(parts.minutes));
      setPaceSecText(String(parts.seconds).padStart(2, "0"));
      setTempText(formatInputNumber(parsed.tempValue, 1));
      setHumidityText(String(parsed.humidityPct));
      setDewPointText(formatInputNumber(parsed.dewPointValue, 1));
      setAcclimated(parsed.acclimated);
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const basePaceSec = parsePaceInputs(paceMinText, paceSecText);
  const tempNum = readNumber(tempText);
  const humidityNum = readNumber(humidityText);
  const dewPointNum = readNumber(dewPointText);

  const dewPointMin = tempUnit === "F" ? MIN_DEW_POINT_F : MIN_DEW_POINT_C;
  const dewPointMax = tempUnit === "F" ? MAX_DEW_POINT_F : MAX_DEW_POINT_C;
  const tempMin = tempUnit === "F" ? MIN_TEMP_F : MIN_TEMP_C;
  const tempMax = tempUnit === "F" ? MAX_TEMP_F : MAX_TEMP_C;

  const rawPaceError = isValidPaceSec(basePaceSec, paceUnit)
    ? null
    : t("errors.pace");
  const rawTempError = isValidTemperature(tempNum, tempUnit)
    ? null
    : t("errors.temperature");
  const rawHumidityError =
    inputMode === "humidity" && !isValidHumidity(humidityNum)
      ? t("errors.humidity")
      : null;

  let rawDewPointError: string | null = null;
  if (inputMode === "dew_point") {
    if (
      dewPointNum == null ||
      dewPointNum < dewPointMin - 1e-6 ||
      dewPointNum > dewPointMax + 1e-6
    ) {
      rawDewPointError = t("errors.dewPointRange");
    } else if (tempNum != null && dewPointNum > tempNum + 1e-6) {
      rawDewPointError = t("errors.dewPointExceedsTemp");
    }
  }

  const paceCommitKey = `${paceMinText}:${paceSecText}`;
  const dewPointCommitKey = `${dewPointText}|${tempText}`;

  const paceError = committed.isCommitted("pace", paceCommitKey)
    ? rawPaceError
    : null;
  const tempError = committed.isCommitted("temp", tempText)
    ? rawTempError
    : null;
  const humidityError =
    inputMode === "humidity" && committed.isCommitted("humidity", humidityText)
      ? rawHumidityError
      : null;
  const dewPointError =
    inputMode === "dew_point" &&
    committed.isCommitted("dewPoint", dewPointCommitKey)
      ? rawDewPointError
      : null;

  const announcedError =
    paceError ?? tempError ?? humidityError ?? dewPointError ?? "";

  const result = useMemo(() => {
    if (basePaceSec == null || tempNum == null) return null;
    if (inputMode === "humidity") {
      if (humidityNum == null) return null;
      return calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit,
        paceUnit,
        basePaceSecPerUnit: basePaceSec,
        temperature: tempNum,
        humidityPct: humidityNum,
        acclimated,
      });
    }
    if (dewPointNum == null) return null;
    return calculateHeatAdjustedPace({
      inputMode: "dew_point",
      tempUnit,
      paceUnit,
      basePaceSecPerUnit: basePaceSec,
      temperature: tempNum,
      dewPoint: dewPointNum,
      acclimated,
    });
  }, [
    inputMode,
    tempUnit,
    paceUnit,
    basePaceSec,
    tempNum,
    humidityNum,
    dewPointNum,
    acclimated,
  ]);

  useEffect(() => {
    if (!urlReady || !result || basePaceSec == null || tempNum == null) return;
    const nextSearch = buildHeatPaceSearch({
      inputMode,
      tempUnit,
      paceUnit,
      basePaceSecPerUnit: basePaceSec,
      tempValue: tempNum,
      humidityPct:
        inputMode === "humidity" && humidityNum != null
          ? humidityNum
          : result.humidityPct,
      dewPointValue:
        inputMode === "dew_point" && dewPointNum != null
          ? dewPointNum
          : tempUnit === "F"
            ? result.dewPointF
            : result.dewPointC,
      acclimated,
    });
    if (nextSearch !== window.location.search) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [
    urlReady,
    result,
    inputMode,
    tempUnit,
    paceUnit,
    basePaceSec,
    tempNum,
    humidityNum,
    dewPointNum,
    acclimated,
  ]);

  const activePresetId = matchHeatWeatherPreset({
    inputMode,
    tempF:
      tempNum != null
        ? tempUnit === "F"
          ? tempNum
          : celsiusToFahrenheit(tempNum)
        : null,
    humidityPct: humidityNum,
  });

  const switchInputMode = (nextMode: HeatInputMode) => {
    if (nextMode === inputMode) return;
    setInputMode(nextMode);
    if (nextMode === "dew_point") {
      if (
        isValidTemperature(tempNum, tempUnit) &&
        isValidHumidity(humidityNum)
      ) {
        const tempC = tempUnit === "C" ? tempNum : fahrenheitToCelsius(tempNum);
        const dpC = calculateDewPointC(tempC, humidityNum);
        const dpInUnit = tempUnit === "C" ? dpC : celsiusToFahrenheit(dpC);
        const clamped = clampDewPoint(
          Number(dpInUnit.toFixed(1)),
          tempUnit,
          tempNum,
        );
        setDewPointText(formatInputNumber(clamped, 1));
      }
    } else if (
      isValidTemperature(tempNum, tempUnit) &&
      isValidDewPoint(dewPointNum, tempUnit, tempNum)
    ) {
      const tempC = tempUnit === "C" ? tempNum : fahrenheitToCelsius(tempNum);
      const dpC =
        tempUnit === "C" ? dewPointNum : fahrenheitToCelsius(dewPointNum);
      const rh = Math.min(
        MAX_HUMIDITY_PCT,
        Math.max(MIN_HUMIDITY_PCT, Math.round(calculateRelativeHumidityPct(tempC, dpC))),
      );
      setHumidityText(String(rh));
    }
  };

  const switchTempUnit = (nextUnit: TemperatureUnit) => {
    if (nextUnit === tempUnit) return;
    setTempUnit(nextUnit);

    let nextTempVal: number | undefined;
    if (tempNum != null) {
      const converted = convertTemperature(tempNum, tempUnit, nextUnit);
      const clamped = clampTemperature(Number(converted.toFixed(1)), nextUnit);
      nextTempVal = clamped;
      setTempText(formatInputNumber(clamped, 1));
    }

    if (dewPointNum != null) {
      const convertedDp = convertTemperature(dewPointNum, tempUnit, nextUnit);
      const clampedDp = clampDewPoint(
        Number(convertedDp.toFixed(1)),
        nextUnit,
        nextTempVal,
      );
      setDewPointText(formatInputNumber(clampedDp, 1));
    }
  };

  const switchPaceUnit = (nextUnit: HeatPaceUnit) => {
    if (nextUnit === paceUnit) return;
    setPaceUnit(nextUnit);
    if (basePaceSec != null) {
      const convertedSec = convertPaceSec(basePaceSec, paceUnit, nextUnit);
      const parts = splitPaceSec(convertedSec);
      setPaceMinText(String(parts.minutes));
      setPaceSecText(String(parts.seconds).padStart(2, "0"));
    }
  };

  const applyPreset = (preset: HeatWeatherPreset) => {
    setInputMode("humidity");
    const displayTemp =
      tempUnit === "F"
        ? preset.tempF
        : clampTemperature(
            Number(fahrenheitToCelsius(preset.tempF).toFixed(1)),
            "C",
          );
    setTempText(formatInputNumber(displayTemp, 1));
    setHumidityText(String(preset.humidityPct));
    const dpC = calculateDewPointC(
      fahrenheitToCelsius(preset.tempF),
      preset.humidityPct,
    );
    const displayDp =
      tempUnit === "F" ? celsiusToFahrenheit(dpC) : dpC;
    setDewPointText(
      formatInputNumber(
        clampDewPoint(Number(displayDp.toFixed(1)), tempUnit, displayTemp),
        1,
      ),
    );
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
      window.setTimeout(() => setCopyState("idle"), 2000);
    }
  };

  const clampedSliderHumidity =
    humidityNum != null
      ? Math.min(MAX_HUMIDITY_PCT, Math.max(MIN_HUMIDITY_PCT, humidityNum))
      : DEFAULT_HEAT_PACE_STATE.humidityPct;

  const sliderStyle = {
    "--attr-min": String(MIN_HUMIDITY_PCT),
    "--attr-max": String(MAX_HUMIDITY_PCT),
    "--control-value": String(clampedSliderHumidity),
  } as CSSProperties;

  const paceMinBound = paceUnit === "min_per_mi" ? 4 : 2;
  const paceMaxBound = paceUnit === "min_per_mi" ? 32 : 20;
  const tempUnitLabel =
    tempUnit === "F" ? t("fields.tempUnitF") : t("fields.tempUnitC");

  const primaryAdjustedPace = result
    ? paceUnit === "min_per_mi"
      ? t("results.paceValueMi", { pace: result.adjustedPacePerMile })
      : t("results.paceValueKm", { pace: result.adjustedPacePerKm })
    : t("results.empty");

  const primaryAdjustedSub = result
    ? paceUnit === "min_per_mi"
      ? t("results.adjustedPaceSubMi", {
          delta: String(Math.round(result.deltaSecPerMile)),
          base: result.basePacePerMile,
          alt: result.adjustedPacePerKm,
        })
      : t("results.adjustedPaceSubKm", {
          delta: String(Math.round(result.deltaSecPerKm)),
          base: result.basePacePerKm,
          alt: result.adjustedPacePerMile,
        })
    : t("results.empty");

  const dewPointPrimaryValue = result
    ? tempUnit === "F"
      ? t("results.tempValueF", { value: result.dewPointF.toFixed(1) })
      : t("results.tempValueC", { value: result.dewPointC.toFixed(1) })
    : t("results.empty");

  const dewPointAltText = result
    ? tempUnit === "F"
      ? t("results.tempValueC", { value: result.dewPointC.toFixed(1) })
      : t("results.tempValueF", { value: result.dewPointF.toFixed(1) })
    : t("results.empty");

  const dewPointInputMax =
    tempNum != null && isValidTemperature(tempNum, tempUnit)
      ? Math.min(dewPointMax, tempNum)
      : dewPointMax;

  return (
    <div className={styles.workbench}>
      <FieldErrorAnnouncement message={announcedError} />

      <section
        className={styles.panel}
        aria-labelledby="heat-pace-inputs-title"
      >
        <div className={styles.panelHead}>
          <h2 id="heat-pace-inputs-title" className={styles.panelTitle}>
            {t("panelTitle")}
          </h2>
        </div>

        <ToolChoiceGroup
          value={inputMode}
          onValueChange={(next) => switchInputMode(next as HeatInputMode)}
          label={t("modeAria")}
          fullWidth
          options={[
            { value: "humidity", label: t("modeHumidity") },
            { value: "dew_point", label: t("modeDewPoint") },
          ]}
        />

        <div className={styles.presetGroup}>
          <span className={styles.presetLabel}>{t("presetsLabel")}</span>
          <div className={styles.presetGrid}>
            {HEAT_WEATHER_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id;
              const shortValue =
                tempUnit === "F"
                  ? `${preset.tempF}°F`
                  : `${Math.round(fahrenheitToCelsius(preset.tempF))}°C`;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-preset={preset.id}
                  data-active={isActive ? "true" : undefined}
                  aria-pressed={isActive}
                  title={t(`presets.${preset.id}.meta`)}
                  className={styles.presetButton}
                  onClick={() => applyPreset(preset)}
                >
                  <span className={styles.presetName}>
                    {t(`presets.${preset.id}.name`)}
                  </span>
                  <span className={styles.presetMeta}>{shortValue}</span>
                </button>
              );
            })}
          </div>
        </div>

        <Field className="gap-1.5" data-invalid={paceError ? "true" : undefined}>
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="heat-pace-min-input">
              {t("fields.paceLabel")}
            </FieldLabel>
            <ToolChoiceGroup
              value={paceUnit}
              onValueChange={(next) => switchPaceUnit(next as HeatPaceUnit)}
              label={t("fields.paceUnitAria")}
              options={[
                { value: "min_per_mi", label: t("fields.paceMinMi") },
                { value: "min_per_km", label: t("fields.paceMinKm") },
              ]}
            />
          </div>
          <div className={styles.paceInputRow}>
            <div className={styles.pacePart}>
              <Input
                id="heat-pace-min-input"
                type="number"
                inputMode="numeric"
                min={paceMinBound}
                max={paceMaxBound}
                step="1"
                value={paceMinText}
                aria-label={t("fields.paceMinutesAria")}
                aria-invalid={paceError ? "true" : "false"}
                aria-describedby={paceError ? "heat-pace-error" : undefined}
                onChange={(e) => setPaceMinText(e.target.value)}
                onBlur={(e) =>
                  committed.commit("pace", `${e.target.value}:${paceSecText}`)
                }
              />
              <span className={styles.paceUnitSuffix} aria-hidden="true">
                {t("fields.paceMinutesSuffix")}
              </span>
            </div>
            <span className={styles.paceColon} aria-hidden="true">
              :
            </span>
            <div className={styles.pacePart}>
              <Input
                id="heat-pace-sec-input"
                type="number"
                inputMode="numeric"
                min={0}
                max={59}
                step="1"
                value={paceSecText}
                aria-label={t("fields.paceSecondsAria")}
                aria-invalid={paceError ? "true" : "false"}
                aria-describedby={paceError ? "heat-pace-error" : undefined}
                onChange={(e) => setPaceSecText(e.target.value)}
                onBlur={(e) =>
                  committed.commit("pace", `${paceMinText}:${e.target.value}`)
                }
              />
              <span className={styles.paceUnitSuffix} aria-hidden="true">
                {t("fields.paceSecondsSuffix")}
              </span>
            </div>
          </div>
          <p className={styles.fieldHint}>{t("fields.paceHint")}</p>
          {paceError ? (
            <FieldError id="heat-pace-error">{paceError}</FieldError>
          ) : null}
        </Field>

        <Field className="gap-1.5" data-invalid={tempError ? "true" : undefined}>
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="heat-temp-input">
              {t("fields.tempLabel")} ({tempUnitLabel})
            </FieldLabel>
            <ToolChoiceGroup
              value={tempUnit}
              onValueChange={(next) => switchTempUnit(next as TemperatureUnit)}
              label={t("fields.tempUnitAria")}
              options={[
                { value: "F", label: t("fields.tempUnitF") },
                { value: "C", label: t("fields.tempUnitC") },
              ]}
            />
          </div>
          <Input
            id="heat-temp-input"
            type="number"
            inputMode="decimal"
            min={tempMin}
            max={tempMax}
            step="0.5"
            value={tempText}
            aria-invalid={tempError ? "true" : "false"}
            aria-describedby={tempError ? "heat-temp-error" : undefined}
            onChange={(e) => setTempText(e.target.value)}
            onBlur={(e) => {
              const nextVal = e.target.value;
              committed.commit("temp", nextVal);
              if (inputMode === "dew_point") {
                committed.commit("dewPoint", `${dewPointText}|${nextVal}`);
              }
            }}
          />
          {tempError ? (
            <FieldError id="heat-temp-error">{tempError}</FieldError>
          ) : null}
        </Field>

        {inputMode === "humidity" ? (
          <Field
            className="gap-1.5"
            data-invalid={humidityError ? "true" : undefined}
          >
            <FieldLabel htmlFor="heat-humidity-input">
              {t("fields.humidityLabel")}
            </FieldLabel>
            <div className={styles.sliderControlRow}>
              <input
                id="heat-humidity-slider"
                type="range"
                min={MIN_HUMIDITY_PCT}
                max={MAX_HUMIDITY_PCT}
                step={1}
                value={clampedSliderHumidity}
                style={sliderStyle}
                aria-label={t("fields.humiditySliderAria")}
                aria-valuetext={t("fields.humidityValueText", {
                  humidity: String(Math.round(clampedSliderHumidity)),
                })}
                className={styles.rangeInput}
                onChange={(e) => {
                  setHumidityText(e.target.value);
                  committed.commit("humidity", e.target.value);
                }}
              />
              <Input
                id="heat-humidity-input"
                type="number"
                inputMode="numeric"
                min={MIN_HUMIDITY_PCT}
                max={MAX_HUMIDITY_PCT}
                step="1"
                aria-label={t("fields.humidityNumberAria")}
                value={humidityText}
                aria-invalid={humidityError ? "true" : "false"}
                aria-describedby={
                  humidityError ? "heat-humidity-error" : undefined
                }
                onChange={(e) => setHumidityText(e.target.value)}
                onBlur={(e) => committed.commit("humidity", e.target.value)}
              />
            </div>
            <div className={styles.sliderTicks} aria-hidden="true">
              <span>5%</span>
              <span>30%</span>
              <span>50%</span>
              <span>70%</span>
              <span>100%</span>
            </div>
            {humidityError ? (
              <FieldError id="heat-humidity-error">{humidityError}</FieldError>
            ) : null}
          </Field>
        ) : (
          <Field
            className="gap-1.5"
            data-invalid={dewPointError ? "true" : undefined}
          >
            <FieldLabel htmlFor="heat-dew-point-input">
              {t("fields.dewPointLabel")} ({tempUnitLabel})
            </FieldLabel>
            <Input
              id="heat-dew-point-input"
              type="number"
              inputMode="decimal"
              min={dewPointMin}
              max={dewPointInputMax}
              step="0.5"
              value={dewPointText}
              aria-invalid={dewPointError ? "true" : "false"}
              aria-describedby={
                dewPointError ? "heat-dew-point-error" : undefined
              }
              onChange={(e) => setDewPointText(e.target.value)}
              onBlur={(e) =>
                committed.commit("dewPoint", `${e.target.value}|${tempText}`)
              }
            />
            <p className={styles.fieldHint}>{t("fields.dewPointHint")}</p>
            {dewPointError ? (
              <FieldError id="heat-dew-point-error">{dewPointError}</FieldError>
            ) : null}
          </Field>
        )}

        <Field className="gap-1.5">
          <FieldLabel>{t("fields.acclimationLabel")}</FieldLabel>
          <ToolChoiceGroup
            value={acclimated ? "acclimated" : "unacclimated"}
            onValueChange={(next) => setAcclimated(next === "acclimated")}
            label={t("fields.acclimationAria")}
            fullWidth
            options={[
              {
                value: "unacclimated",
                label: t("fields.acclimationUnacclimated"),
              },
              {
                value: "acclimated",
                label: t("fields.acclimationAcclimated"),
              },
            ]}
          />
          <p className={styles.fieldHint}>
            {acclimated
              ? t("fields.acclimationAcclimatedHint")
              : t("fields.acclimationUnacclimatedHint")}
          </p>
        </Field>
      </section>

      <div id="result" className={styles.resultsCol} aria-live="polite">
        <div className={styles.heroResultGrid}>
          <div
            className={`${styles.metricCard} ${
              result?.isExtremeHeatCaution
                ? styles.metricCardExtreme
                : styles.metricCardPrimary
            }`}
          >
            <span className={styles.metricLabel}>
              {t("results.adjustedPaceLabel")}
            </span>
            <strong
              className={styles.metricValueHero}
              data-testid="adjusted-pace-value"
            >
              {primaryAdjustedPace}
            </strong>
            <span className={styles.metricSub}>{primaryAdjustedSub}</span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.slowdownLabel")}
            </span>
            <strong
              className={styles.metricValueHero}
              data-testid="slowdown-pct-value"
            >
              {result
                ? t("results.slowdownValue", {
                    pct: result.effectiveSlowdownPct.toFixed(1),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? result.acclimated
                  ? t("results.slowdownSubAcclimated", {
                      basePct: result.baseSlowdownPct.toFixed(1),
                    })
                  : t("results.slowdownSubUnacclimated", {
                      basePct: result.baseSlowdownPct.toFixed(1),
                    })
                : t("results.empty")}
            </span>
          </div>
        </div>

        <div className={styles.secondaryResultGrid}>
          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {inputMode === "humidity"
                ? t("results.dewPointLabel")
                : t("results.dewPointLabelDirect")}
            </span>
            <strong className={styles.metricValue} data-testid="dew-point-value">
              {dewPointPrimaryValue}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.dewPointSub", {
                    altTemp: dewPointAltText,
                    rh: String(Math.round(result.humidityPct)),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.combinedLabel")}
            </span>
            <strong
              className={styles.metricValue}
              data-testid="combined-index-value"
            >
              {result
                ? t("results.combinedValue", {
                    indexF: result.combinedIndexF.toFixed(1),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.combinedSub", {
                    tempF: result.tempF.toFixed(1),
                    dpF: result.dewPointF.toFixed(1),
                    indexC: result.combinedIndexC.toFixed(1),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>{t("results.riskLabel")}</span>
            <strong className={styles.metricValue} data-testid="risk-tier-value">
              {result
                ? t(`results.riskTiers.${result.riskTier}.label`)
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t(`results.riskTiers.${result.riskTier}.guidance`)
                : t("results.empty")}
            </span>
          </div>
        </div>

        {result?.isExtremeHeatCaution ? (
          <aside
            className={`${styles.cautionBanner} ${styles.cautionBannerExtreme}`}
            role="status"
            data-testid="extreme-heat-banner"
          >
            <p className={styles.cautionTitle}>
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("results.extremeBannerTitle")}</span>
            </p>
            <p className={styles.cautionBody}>
              {t("results.extremeBannerBody")}
            </p>
          </aside>
        ) : result?.isHighHeatWarning ? (
          <aside
            className={styles.cautionBanner}
            role="status"
            data-testid="high-heat-banner"
          >
            <p className={styles.cautionTitle}>
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("results.highHeatBannerTitle")}</span>
            </p>
            <p className={styles.cautionBody}>
              {t("results.highHeatBannerBody")}
            </p>
          </aside>
        ) : null}

        <div className={styles.zonesCard}>
          <div className={styles.zonesHead}>
            <h3 className={styles.zonesTitle}>{t("results.zonesTitle")}</h3>
            <p className={styles.zonesLead}>{t("results.zonesLead")}</p>
          </div>
          <div
            className={styles.tableWrap}
            role="region"
            tabIndex={0}
            aria-label={t("results.zonesTitle")}
          >
            <table className={styles.table}>
              <caption className="sr-only">{t("results.zonesCaption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("results.colZone")}</th>
                  <th scope="col">{t("results.colCoolPace")}</th>
                  <th scope="col">{t("results.colAdjustedPace")}</th>
                  <th scope="col">{t("results.colCue")}</th>
                </tr>
              </thead>
              <tbody>
                {(result?.zones ?? []).map((zone) => {
                  const coolPace =
                    paceUnit === "min_per_mi"
                      ? t("results.paceValueMi", { pace: zone.basePacePerMile })
                      : t("results.paceValueKm", { pace: zone.basePacePerKm });
                  const adjPace =
                    paceUnit === "min_per_mi"
                      ? t("results.paceValueMi", {
                          pace: zone.adjustedPacePerMile,
                        })
                      : t("results.paceValueKm", {
                          pace: zone.adjustedPacePerKm,
                        });
                  const deltaSec = Math.round(
                    paceUnit === "min_per_mi"
                      ? zone.deltaSecPerMile
                      : zone.deltaSecPerKm,
                  );
                  return (
                    <tr
                      key={zone.id}
                      className={
                        zone.id === "marathon" ? styles.highlightRow : undefined
                      }
                      data-testid={`zone-row-${zone.id}`}
                    >
                      <th scope="row">{t(`results.zones.${zone.id}.name`)}</th>
                      <td>{coolPace}</td>
                      <td className={styles.strongCell}>
                        {adjPace}
                        <span className={styles.deltaPill}>
                          {t("results.deltaBadge", { sec: String(deltaSec) })}
                        </span>
                      </td>
                      <td>{t(`results.zones.${zone.id}.cue`)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={styles.zonesLinks}>
            <TrackedLink
              href="/heart-rate-zones-calculator"
              eventName="related_tool_clicked"
              eventProperties={{
                href: "/heart-rate-zones-calculator",
                label: t("results.hrLinkCta"),
                location: "heat_adjusted_pace_zones",
              }}
              className={styles.inlineActionLink}
            >
              <span>{t("results.hrLinkCta")}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </TrackedLink>
            <TrackedLink
              href="/rpe-scale"
              eventName="related_tool_clicked"
              eventProperties={{
                href: "/rpe-scale",
                label: t("results.rpeLinkCta"),
                location: "heat_adjusted_pace_zones",
              }}
              className={styles.inlineActionLink}
            >
              <span>{t("results.rpeLinkCta")}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </TrackedLink>
          </div>
        </div>

        <div className={styles.resultFooter}>
          <div className={styles.ctaCopy}>
            <strong className={styles.ctaTitle}>{t("cta.title")}</strong>
            <span className={styles.ctaBody}>{t("cta.body")}</span>
          </div>
          <div className={styles.resultActions}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyShareLink}
            >
              {copyState === "copied" ? (
                <Check className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Share2 className="size-4 shrink-0" aria-hidden="true" />
              )}
              {copyState === "copied"
                ? t("actions.copied")
                : copyState === "error"
                  ? t("actions.copyError")
                  : t("actions.copyLink")}
            </Button>
            <Button
              variant="default"
              size="sm"
              nativeButton={false}
              render={
                <TrackedLink
                  href="/running-pace-calculator"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href: "/running-pace-calculator",
                    label: t("cta.action"),
                    location: "heat_adjusted_pace_result_cta",
                  }}
                />
              }
            >
              <span>{t("cta.action")}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PrintChartButton({ label }: { label: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => window.print()}
    >
      <Printer className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </Button>
  );
}
