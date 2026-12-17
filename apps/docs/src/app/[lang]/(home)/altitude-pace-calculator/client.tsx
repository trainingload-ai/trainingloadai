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
  ALTITUDE_DISTANCE_IDS,
  ALTITUDE_DISTANCE_KM,
  ALTITUDE_PRESETS,
  DEFAULT_ALTITUDE_PACE_STATE,
  MAX_ELEVATION_FT,
  MAX_ELEVATION_M,
  MIN_ELEVATION_FT,
  MIN_ELEVATION_M,
  buildAltitudePaceSearch,
  calculateAltitudePace,
  clampElevation,
  clampPaceSec,
  clampRaceTimeSec,
  convertElevation,
  convertPaceSec,
  isValidElevation,
  isValidPaceSec,
  isValidRaceTimeSec,
  matchAltitudePreset,
  parseAltitudePaceQuery,
  splitPaceSec,
  splitTimeSec,
  type AltitudeDirection,
  type AltitudeDistanceId,
  type AltitudeInputMode,
  type AltitudePaceUnit,
  type AltitudePreset,
  type ElevationUnit,
} from "@/lib/altitude-pace";
import { KM_PER_MILE } from "@/lib/running-pace";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./altitude-pace-calculator.module.css";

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

function parseRaceTimeInputs(
  hrText: string,
  minText: string,
  secText: string,
): number | null {
  const hrs = hrText.trim() === "" ? 0 : readNonNegativeInt(hrText);
  const mins = minText.trim() === "" ? 0 : readNonNegativeInt(minText);
  const secs = secText.trim() === "" ? 0 : readNonNegativeInt(secText);
  if (
    hrs == null ||
    mins == null ||
    secs == null ||
    mins >= 60 ||
    secs >= 60 ||
    (hrText.trim() === "" && minText.trim() === "" && secText.trim() === "")
  ) {
    return null;
  }
  return hrs * 3600 + mins * 60 + secs;
}

function parsePaceInputs(minText: string, secText: string): number | null {
  const mins = readNonNegativeInt(minText);
  const secs = secText.trim() === "" ? 0 : readNonNegativeInt(secText);
  if (mins == null || secs == null || secs >= 60) return null;
  return mins * 60 + secs;
}

function formatIntLocale(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function AltitudePaceClient() {
  const t = useTranslations("altitudePaceCalculator.client");
  const committed = useCommittedFields();

  const initialTime = splitTimeSec(DEFAULT_ALTITUDE_PACE_STATE.raceTimeSec);
  const initialPace = splitPaceSec(DEFAULT_ALTITUDE_PACE_STATE.paceSecPerUnit);

  const [direction, setDirection] = useState<AltitudeDirection>(
    DEFAULT_ALTITUDE_PACE_STATE.direction,
  );
  const [inputMode, setInputMode] = useState<AltitudeInputMode>(
    DEFAULT_ALTITUDE_PACE_STATE.inputMode,
  );
  const [distance, setDistance] = useState<AltitudeDistanceId>(
    DEFAULT_ALTITUDE_PACE_STATE.distance,
  );
  const [elevationUnit, setElevationUnit] = useState<ElevationUnit>(
    DEFAULT_ALTITUDE_PACE_STATE.elevationUnit,
  );
  const [elevationText, setElevationText] = useState(
    String(DEFAULT_ALTITUDE_PACE_STATE.elevationValue),
  );
  const [paceUnit, setPaceUnit] = useState<AltitudePaceUnit>(
    DEFAULT_ALTITUDE_PACE_STATE.paceUnit,
  );
  const [raceHrText, setRaceHrText] = useState(String(initialTime.hours));
  const [raceMinText, setRaceMinText] = useState(
    String(initialTime.minutes).padStart(2, "0"),
  );
  const [raceSecText, setRaceSecText] = useState(
    String(initialTime.seconds).padStart(2, "0"),
  );
  const [paceMinText, setPaceMinText] = useState(String(initialPace.minutes));
  const [paceSecText, setPaceSecText] = useState(
    String(initialPace.seconds).padStart(2, "0"),
  );
  const [acclimated, setAcclimated] = useState(
    DEFAULT_ALTITUDE_PACE_STATE.acclimated,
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
      const parsed = parseAltitudePaceQuery(params);
      const tParts = splitTimeSec(parsed.raceTimeSec);
      const pParts = splitPaceSec(parsed.paceSecPerUnit);
      setDirection(parsed.direction);
      setInputMode(parsed.inputMode);
      setDistance(parsed.distance);
      setElevationUnit(parsed.elevationUnit);
      setElevationText(String(parsed.elevationValue));
      setPaceUnit(parsed.paceUnit);
      setRaceHrText(String(tParts.hours));
      setRaceMinText(String(tParts.minutes).padStart(2, "0"));
      setRaceSecText(String(tParts.seconds).padStart(2, "0"));
      setPaceMinText(String(pParts.minutes));
      setPaceSecText(String(pParts.seconds).padStart(2, "0"));
      setAcclimated(parsed.acclimated);
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const elevationNum = readNumber(elevationText);
  const raceTimeSec = parseRaceTimeInputs(raceHrText, raceMinText, raceSecText);
  const paceSec = parsePaceInputs(paceMinText, paceSecText);

  const elevMin = elevationUnit === "ft" ? MIN_ELEVATION_FT : MIN_ELEVATION_M;
  const elevMax = elevationUnit === "ft" ? MAX_ELEVATION_FT : MAX_ELEVATION_M;

  const rawElevError = isValidElevation(elevationNum, elevationUnit)
    ? null
    : t("errors.elevation");
  const rawRaceTimeError =
    inputMode === "race" && !isValidRaceTimeSec(raceTimeSec, distance)
      ? t("errors.raceTime")
      : null;
  const rawPaceError =
    inputMode === "pace" && !isValidPaceSec(paceSec, paceUnit)
      ? t("errors.pace")
      : null;

  const raceTimeCommitKey = `${distance}|${raceHrText}:${raceMinText}:${raceSecText}`;
  const paceCommitKey = `${paceUnit}|${paceMinText}:${paceSecText}`;

  const elevationError = committed.isCommitted("elevation", elevationText)
    ? rawElevError
    : null;
  const raceTimeError =
    inputMode === "race" && committed.isCommitted("raceTime", raceTimeCommitKey)
      ? rawRaceTimeError
      : null;
  const paceError =
    inputMode === "pace" && committed.isCommitted("pace", paceCommitKey)
      ? rawPaceError
      : null;

  const announcedError = elevationError ?? raceTimeError ?? paceError ?? "";

  const result = useMemo(() => {
    if (elevationNum == null) return null;
    if (inputMode === "race") {
      if (raceTimeSec == null) return null;
      return calculateAltitudePace({
        direction,
        inputMode: "race",
        distance,
        elevationUnit,
        elevationValue: elevationNum,
        paceUnit,
        raceTimeSec,
        acclimated,
      });
    }
    if (paceSec == null) return null;
    return calculateAltitudePace({
      direction,
      inputMode: "pace",
      distance,
      elevationUnit,
      elevationValue: elevationNum,
      paceUnit,
      paceSecPerUnit: paceSec,
      acclimated,
    });
  }, [
    direction,
    inputMode,
    distance,
    elevationUnit,
    elevationNum,
    paceUnit,
    raceTimeSec,
    paceSec,
    acclimated,
  ]);

  useEffect(() => {
    if (!urlReady || !result || elevationNum == null) return;
    const nextSearch = buildAltitudePaceSearch({
      direction,
      inputMode,
      distance,
      elevationUnit,
      elevationValue: elevationNum,
      paceUnit,
      raceTimeSec:
        raceTimeSec ?? DEFAULT_ALTITUDE_PACE_STATE.raceTimeSec,
      paceSecPerUnit:
        paceSec ?? DEFAULT_ALTITUDE_PACE_STATE.paceSecPerUnit,
      acclimated,
    });
    if (nextSearch !== window.location.search) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [
    urlReady,
    result,
    direction,
    inputMode,
    distance,
    elevationUnit,
    elevationNum,
    paceUnit,
    raceTimeSec,
    paceSec,
    acclimated,
  ]);

  const activePresetId = matchAltitudePreset({
    elevationValue: elevationNum,
    elevationUnit,
  });

  const applyRaceTimeSec = (sec: number) => {
    const parts = splitTimeSec(sec);
    setRaceHrText(String(parts.hours));
    setRaceMinText(String(parts.minutes).padStart(2, "0"));
    setRaceSecText(String(parts.seconds).padStart(2, "0"));
  };

  const applyPaceSec = (sec: number) => {
    const parts = splitPaceSec(sec);
    setPaceMinText(String(parts.minutes));
    setPaceSecText(String(parts.seconds).padStart(2, "0"));
  };

  const switchElevationUnit = (nextUnit: ElevationUnit) => {
    if (nextUnit === elevationUnit) return;
    setElevationUnit(nextUnit);
    if (elevationNum != null) {
      const converted = convertElevation(elevationNum, elevationUnit, nextUnit);
      setElevationText(String(converted));
    }
  };

  const switchPaceUnit = (nextUnit: AltitudePaceUnit) => {
    if (nextUnit === paceUnit) return;
    setPaceUnit(nextUnit);
    if (paceSec != null) {
      const converted = convertPaceSec(paceSec, paceUnit, nextUnit);
      applyPaceSec(converted);
    }
  };

  const switchInputMode = (nextMode: AltitudeInputMode) => {
    if (nextMode === inputMode) return;
    setInputMode(nextMode);
    if (nextMode === "pace" && raceTimeSec != null && raceTimeSec > 0) {
      const secPerKm = raceTimeSec / ALTITUDE_DISTANCE_KM[distance];
      const targetSec =
        paceUnit === "min_per_km" ? secPerKm : secPerKm * KM_PER_MILE;
      applyPaceSec(clampPaceSec(Math.round(targetSec), paceUnit));
    } else if (nextMode === "race" && paceSec != null && paceSec > 0) {
      const secPerKm =
        paceUnit === "min_per_km" ? paceSec : paceSec / KM_PER_MILE;
      const targetTime = secPerKm * ALTITUDE_DISTANCE_KM[distance];
      applyRaceTimeSec(clampRaceTimeSec(targetTime, distance));
    }
  };

  const switchDistance = (nextDist: AltitudeDistanceId) => {
    if (nextDist === distance) return;
    setDistance(nextDist);
    if (raceTimeSec != null && raceTimeSec > 0) {
      const currentSecPerKm = raceTimeSec / ALTITUDE_DISTANCE_KM[distance];
      const scaledSec = currentSecPerKm * ALTITUDE_DISTANCE_KM[nextDist];
      applyRaceTimeSec(clampRaceTimeSec(scaledSec, nextDist));
    }
  };

  const applyPreset = (preset: AltitudePreset) => {
    const value =
      elevationUnit === "ft" ? preset.elevationFt : preset.elevationM;
    setElevationText(String(value));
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

  const clampedSliderElev =
    elevationNum != null
      ? clampElevation(elevationNum, elevationUnit)
      : elevationUnit === "ft"
        ? DEFAULT_ALTITUDE_PACE_STATE.elevationValue
        : convertElevation(
            DEFAULT_ALTITUDE_PACE_STATE.elevationValue,
            "ft",
            "m",
          );

  const sliderStyle = {
    "--attr-min": String(elevMin),
    "--attr-max": String(elevMax),
    "--control-value": String(clampedSliderElev),
  } as CSSProperties;

  const paceMinBound = paceUnit === "min_per_mi" ? 4 : 2;
  const paceMaxBound = paceUnit === "min_per_mi" ? 32 : 20;
  const distanceLabel = t(`fields.distances.${distance}`);

  let primaryLabel: string;
  let primaryValue: string;
  let primarySub: string;

  if (inputMode === "race") {
    primaryLabel =
      direction === "sea_to_altitude"
        ? t("results.primaryLabelSeaToAltRace", { distance: distanceLabel })
        : t("results.primaryLabelAltToSeaRace", { distance: distanceLabel });
    if (result && result.altitudeTimeFormatted && result.seaLevelTimeFormatted) {
      primaryValue =
        direction === "sea_to_altitude"
          ? result.altitudeTimeFormatted
          : result.seaLevelTimeFormatted;
      primarySub =
        direction === "sea_to_altitude"
          ? t("results.primarySubSeaToAltRace", {
              delta: result.timeDeltaFormatted ?? "0:00",
              base: result.seaLevelTimeFormatted,
              paceKm: result.altitudePacePerKm,
              paceMi: result.altitudePacePerMile,
            })
          : t("results.primarySubAltToSeaRace", {
              delta: result.timeDeltaFormatted ?? "0:00",
              base: result.altitudeTimeFormatted,
              paceKm: result.seaLevelPacePerKm,
              paceMi: result.seaLevelPacePerMile,
            });
    } else {
      primaryValue = t("results.empty");
      primarySub = t("results.empty");
    }
  } else {
    primaryLabel =
      direction === "sea_to_altitude"
        ? t("results.primaryLabelSeaToAltPace")
        : t("results.primaryLabelAltToSeaPace");
    if (result) {
      const targetKm =
        direction === "sea_to_altitude"
          ? result.altitudePacePerKm
          : result.seaLevelPacePerKm;
      const targetMi =
        direction === "sea_to_altitude"
          ? result.altitudePacePerMile
          : result.seaLevelPacePerMile;
      primaryValue =
        paceUnit === "min_per_km"
          ? t("results.paceValueKm", { pace: targetKm })
          : t("results.paceValueMi", { pace: targetMi });
      const altPace =
        paceUnit === "min_per_km"
          ? t("results.paceValueMi", { pace: targetMi })
          : t("results.paceValueKm", { pace: targetKm });
      primarySub =
        direction === "sea_to_altitude"
          ? t("results.primarySubSeaToAltPace", {
              deltaKm: String(Math.round(result.paceDeltaSecPerKm)),
              deltaMi: String(Math.round(result.paceDeltaSecPerMile)),
              altPace,
            })
          : t("results.primarySubAltToSeaPace", {
              deltaKm: String(Math.round(result.paceDeltaSecPerKm)),
              deltaMi: String(Math.round(result.paceDeltaSecPerMile)),
              altPace,
            });
    } else {
      primaryValue = t("results.empty");
      primarySub = t("results.empty");
    }
  }

  const vdotHref =
    result && result.seaLevelTimeSec != null
      ? `/vdot-calculator?d=${Math.round(ALTITUDE_DISTANCE_KM[distance] * 1000)}&t=${Math.round(result.seaLevelTimeSec)}`
      : "/vdot-calculator";

  return (
    <div className={styles.workbench}>
      <FieldErrorAnnouncement message={announcedError} />

      <section
        className={styles.panel}
        aria-labelledby="altitude-pace-inputs-title"
      >
        <div className={styles.panelHead}>
          <h2 id="altitude-pace-inputs-title" className={styles.panelTitle}>
            {t("panelTitle")}
          </h2>
        </div>

        <Field className="gap-1.5">
          <FieldLabel>{t("directionLabel")}</FieldLabel>
          <ToolChoiceGroup
            value={direction}
            onValueChange={(next) => setDirection(next as AltitudeDirection)}
            label={t("directionAria")}
            fullWidth
            options={[
              { value: "sea_to_altitude", label: t("directionSeaToAlt") },
              { value: "altitude_to_sea", label: t("directionAltToSea") },
            ]}
          />
        </Field>

        <Field className="gap-1.5">
          <FieldLabel>{t("modeLabel")}</FieldLabel>
          <ToolChoiceGroup
            value={inputMode}
            onValueChange={(next) => switchInputMode(next as AltitudeInputMode)}
            label={t("modeAria")}
            fullWidth
            options={[
              { value: "race", label: t("modeRace") },
              { value: "pace", label: t("modePace") },
            ]}
          />
        </Field>

        <div className={styles.presetGroup}>
          <span className={styles.presetLabel}>{t("presetsLabel")}</span>
          <div className={styles.presetGrid}>
            {ALTITUDE_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id;
              const shortValue =
                elevationUnit === "ft"
                  ? `${formatIntLocale(preset.elevationFt)} ft`
                  : `${formatIntLocale(preset.elevationM)} m`;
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

        <Field
          className="gap-1.5"
          data-invalid={elevationError ? "true" : undefined}
        >
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="altitude-elevation-input">
              {t("fields.elevationLabel")} (
              {elevationUnit === "ft"
                ? t("fields.elevationUnitFt")
                : t("fields.elevationUnitM")}
              )
            </FieldLabel>
            <ToolChoiceGroup
              value={elevationUnit}
              onValueChange={(next) =>
                switchElevationUnit(next as ElevationUnit)
              }
              label={t("fields.elevationUnitAria")}
              options={[
                { value: "ft", label: t("fields.elevationUnitFt") },
                { value: "m", label: t("fields.elevationUnitM") },
              ]}
            />
          </div>
          <div className={styles.sliderControlRow}>
            <input
              id="altitude-elevation-slider"
              type="range"
              min={elevMin}
              max={elevMax}
              step={elevationUnit === "ft" ? 50 : 25}
              value={clampedSliderElev}
              style={sliderStyle}
              aria-label={t("fields.elevationSliderAria")}
              aria-valuetext={
                elevationUnit === "ft"
                  ? t("fields.elevationValueTextFt", {
                      value: formatIntLocale(clampedSliderElev),
                    })
                  : t("fields.elevationValueTextM", {
                      value: formatIntLocale(clampedSliderElev),
                    })
              }
              className={styles.rangeInput}
              onChange={(e) => {
                setElevationText(e.target.value);
                committed.commit("elevation", e.target.value);
              }}
            />
            <Input
              id="altitude-elevation-input"
              type="number"
              inputMode="numeric"
              min={elevMin}
              max={elevMax}
              step="1"
              aria-label={t("fields.elevationNumberAria")}
              value={elevationText}
              aria-invalid={elevationError ? "true" : "false"}
              aria-describedby={
                elevationError ? "altitude-elevation-error" : undefined
              }
              onChange={(e) => setElevationText(e.target.value)}
              onBlur={(e) => committed.commit("elevation", e.target.value)}
            />
          </div>
          <div className={styles.sliderTicks} aria-hidden="true">
            {elevationUnit === "ft" ? (
              <>
                <span>0 ft</span>
                <span>5,280 ft</span>
                <span>10,000 ft</span>
                <span>15,000 ft</span>
              </>
            ) : (
              <>
                <span>0 m</span>
                <span>1,609 m</span>
                <span>3,048 m</span>
                <span>4,572 m</span>
              </>
            )}
          </div>
          <p className={styles.fieldHint}>{t("fields.elevationHint")}</p>
          {elevationError ? (
            <FieldError id="altitude-elevation-error">
              {elevationError}
            </FieldError>
          ) : null}
        </Field>

        {inputMode === "race" ? (
          <>
            <Field className="gap-1.5">
              <FieldLabel>{t("fields.distanceLabel")}</FieldLabel>
              <ToolChoiceGroup
                value={distance}
                onValueChange={(next) =>
                  switchDistance(next as AltitudeDistanceId)
                }
                label={t("fields.distanceAria")}
                fullWidth
                options={ALTITUDE_DISTANCE_IDS.map((id) => ({
                  value: id,
                  label: t(`fields.distances.${id}`),
                }))}
              />
            </Field>

            <Field
              className="gap-1.5"
              data-invalid={raceTimeError ? "true" : undefined}
            >
              <FieldLabel htmlFor="altitude-race-min-input">
                {direction === "sea_to_altitude"
                  ? t("fields.raceTimeLabelSeaToAlt")
                  : t("fields.raceTimeLabelAltToSea")}
              </FieldLabel>
              <div className={styles.timeInputRow}>
                <div className={styles.timePart}>
                  <Input
                    id="altitude-race-hr-input"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={14}
                    step="1"
                    value={raceHrText}
                    aria-label={t("fields.hoursAria")}
                    aria-invalid={raceTimeError ? "true" : "false"}
                    aria-describedby={
                      raceTimeError ? "altitude-race-time-error" : undefined
                    }
                    onChange={(e) => setRaceHrText(e.target.value)}
                    onBlur={(e) =>
                      committed.commit(
                        "raceTime",
                        `${distance}|${e.target.value}:${raceMinText}:${raceSecText}`,
                      )
                    }
                  />
                  <span className={styles.unitSuffix} aria-hidden="true">
                    {t("fields.hoursSuffix")}
                  </span>
                </div>
                <span className={styles.colon} aria-hidden="true">
                  :
                </span>
                <div className={styles.timePart}>
                  <Input
                    id="altitude-race-min-input"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={59}
                    step="1"
                    value={raceMinText}
                    aria-label={t("fields.minutesAria")}
                    aria-invalid={raceTimeError ? "true" : "false"}
                    aria-describedby={
                      raceTimeError ? "altitude-race-time-error" : undefined
                    }
                    onChange={(e) => setRaceMinText(e.target.value)}
                    onBlur={(e) =>
                      committed.commit(
                        "raceTime",
                        `${distance}|${raceHrText}:${e.target.value}:${raceSecText}`,
                      )
                    }
                  />
                  <span className={styles.unitSuffix} aria-hidden="true">
                    {t("fields.minutesSuffix")}
                  </span>
                </div>
                <span className={styles.colon} aria-hidden="true">
                  :
                </span>
                <div className={styles.timePart}>
                  <Input
                    id="altitude-race-sec-input"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={59}
                    step="1"
                    value={raceSecText}
                    aria-label={t("fields.secondsAria")}
                    aria-invalid={raceTimeError ? "true" : "false"}
                    aria-describedby={
                      raceTimeError ? "altitude-race-time-error" : undefined
                    }
                    onChange={(e) => setRaceSecText(e.target.value)}
                    onBlur={(e) =>
                      committed.commit(
                        "raceTime",
                        `${distance}|${raceHrText}:${raceMinText}:${e.target.value}`,
                      )
                    }
                  />
                  <span className={styles.unitSuffix} aria-hidden="true">
                    {t("fields.secondsSuffix")}
                  </span>
                </div>
              </div>
              <p className={styles.fieldHint}>{t("fields.raceTimeHint")}</p>
              {raceTimeError ? (
                <FieldError id="altitude-race-time-error">
                  {raceTimeError}
                </FieldError>
              ) : null}
            </Field>
          </>
        ) : (
          <Field
            className="gap-1.5"
            data-invalid={paceError ? "true" : undefined}
          >
            <div className={styles.fieldHead}>
              <FieldLabel htmlFor="altitude-pace-min-input">
                {direction === "sea_to_altitude"
                  ? t("fields.paceLabelSeaToAlt")
                  : t("fields.paceLabelAltToSea")}
              </FieldLabel>
              <ToolChoiceGroup
                value={paceUnit}
                onValueChange={(next) =>
                  switchPaceUnit(next as AltitudePaceUnit)
                }
                label={t("fields.paceUnitAria")}
                options={[
                  { value: "min_per_km", label: t("fields.paceMinKm") },
                  { value: "min_per_mi", label: t("fields.paceMinMi") },
                ]}
              />
            </div>
            <div className={styles.paceInputRow}>
              <div className={styles.timePart}>
                <Input
                  id="altitude-pace-min-input"
                  type="number"
                  inputMode="numeric"
                  min={paceMinBound}
                  max={paceMaxBound}
                  step="1"
                  value={paceMinText}
                  aria-label={t("fields.paceMinutesAria")}
                  aria-invalid={paceError ? "true" : "false"}
                  aria-describedby={
                    paceError ? "altitude-pace-error" : undefined
                  }
                  onChange={(e) => setPaceMinText(e.target.value)}
                  onBlur={(e) =>
                    committed.commit(
                      "pace",
                      `${paceUnit}|${e.target.value}:${paceSecText}`,
                    )
                  }
                />
                <span className={styles.unitSuffix} aria-hidden="true">
                  {t("fields.minutesSuffix")}
                </span>
              </div>
              <span className={styles.colon} aria-hidden="true">
                :
              </span>
              <div className={styles.timePart}>
                <Input
                  id="altitude-pace-sec-input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={59}
                  step="1"
                  value={paceSecText}
                  aria-label={t("fields.paceSecondsAria")}
                  aria-invalid={paceError ? "true" : "false"}
                  aria-describedby={
                    paceError ? "altitude-pace-error" : undefined
                  }
                  onChange={(e) => setPaceSecText(e.target.value)}
                  onBlur={(e) =>
                    committed.commit(
                      "pace",
                      `${paceUnit}|${paceMinText}:${e.target.value}`,
                    )
                  }
                />
                <span className={styles.unitSuffix} aria-hidden="true">
                  {t("fields.secondsSuffix")}
                </span>
              </div>
            </div>
            <p className={styles.fieldHint}>{t("fields.paceHint")}</p>
            {paceError ? (
              <FieldError id="altitude-pace-error">{paceError}</FieldError>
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
              result?.severityTier === "extreme"
                ? styles.metricCardExtreme
                : styles.metricCardPrimary
            }`}
          >
            <span className={styles.metricLabel}>{primaryLabel}</span>
            <strong
              className={styles.metricValueHero}
              data-testid="primary-result-value"
            >
              {primaryValue}
            </strong>
            <span className={styles.metricSub} data-testid="primary-result-sub">
              {primarySub}
            </span>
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
                    pct: result.slowdownPctEffective.toFixed(1),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? result.acclimated
                  ? t("results.slowdownSubAcclimated", {
                      unaccPct: result.slowdownPctUnacclimated.toFixed(1),
                      weight: result.aerobicWeight.toFixed(2),
                    })
                  : t("results.slowdownSubUnacclimated", {
                      accPct: result.slowdownPctAcclimated.toFixed(1),
                      weight: result.aerobicWeight.toFixed(2),
                    })
                : t("results.empty")}
            </span>
          </div>
        </div>

        <div className={styles.secondaryResultGrid}>
          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>{t("results.vo2Label")}</span>
            <strong className={styles.metricValue} data-testid="vo2-pct-value">
              {result
                ? t("results.vo2Value", { pct: result.vo2Pct.toFixed(1) })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.vo2Sub", {
                    loss: result.vo2LossPct.toFixed(1),
                    ft: formatIntLocale(result.elevationFt),
                    m: formatIntLocale(result.elevationM),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {result?.vdotIsRaceExact !== false
                ? t("results.vdotLabelRace")
                : t("results.vdotLabelPace")}
            </span>
            <strong className={styles.metricValue} data-testid="vdot-value">
              {result?.seaLevelVdot != null
                ? t("results.vdotValue", {
                    vdot: result.seaLevelVdot.toFixed(1),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? result.seaLevelVdot != null && result.altitudeVdot != null
                  ? result.vdotIsRaceExact
                    ? t("results.vdotSubRace", {
                        altVdot: result.altitudeVdot.toFixed(1),
                      })
                    : t("results.vdotSubPace", {
                        altVdot: result.altitudeVdot.toFixed(1),
                      })
                  : t("results.vdotOutOfRange")
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.acclimationCompareLabel")}
            </span>
            <strong
              className={styles.metricValue}
              data-testid="acclimation-compare-value"
            >
              {result
                ? inputMode === "race" &&
                  result.unacclimatedAltTimeFormatted &&
                  result.acclimatedAltTimeFormatted
                  ? `${result.unacclimatedAltTimeFormatted} → ${result.acclimatedAltTimeFormatted}`
                  : paceUnit === "min_per_km"
                    ? `${result.unacclimatedPacePerKm} → ${result.acclimatedPacePerKm} /km`
                    : `${result.unacclimatedPacePerMile} → ${result.acclimatedPacePerMile} /mi`
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? inputMode === "race" &&
                  result.unacclimatedAltTimeFormatted &&
                  result.acclimatedAltTimeFormatted
                  ? t("results.acclimationCompareSubRace", {
                      unacc: result.unacclimatedAltTimeFormatted,
                      acc: result.acclimatedAltTimeFormatted,
                    })
                  : t("results.acclimationCompareSubPace", {
                      unacc:
                        paceUnit === "min_per_km"
                          ? `${result.unacclimatedPacePerKm}/km`
                          : `${result.unacclimatedPacePerMile}/mi`,
                      acc:
                        paceUnit === "min_per_km"
                          ? `${result.acclimatedPacePerKm}/km`
                          : `${result.acclimatedPacePerMile}/mi`,
                    })
                : t("results.empty")}
            </span>
          </div>
        </div>

        {result?.severityTier === "extreme" ? (
          <aside
            className={styles.cautionBanner}
            role="status"
            data-testid="extreme-altitude-banner"
          >
            <p className={styles.cautionTitle}>
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("results.extremeBannerTitle")}</span>
            </p>
            <p className={styles.cautionBody}>
              {t("results.extremeBannerBody")}
            </p>
          </aside>
        ) : null}

        <div className={styles.breakdownCard}>
          <div className={styles.breakdownHead}>
            <h3 className={styles.breakdownTitle}>
              {result
                ? t("results.breakdownTitle", {
                    ft: formatIntLocale(result.elevationFt),
                    m: formatIntLocale(result.elevationM),
                  })
                : t("results.empty")}
            </h3>
            <p className={styles.breakdownLead}>
              {result
                ? t("results.breakdownLead", {
                    paceKm: result.seaLevelPacePerKm,
                    paceMi: result.seaLevelPacePerMile,
                  })
                : t("results.empty")}
            </p>
          </div>

          <div
            className={styles.tableWrap}
            role="region"
            tabIndex={0}
            aria-label={t("results.breakdownCaption")}
          >
            <table className={styles.table}>
              <caption className="sr-only">
                {t("results.breakdownCaption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("results.colDistance")}</th>
                  <th scope="col">{t("results.colWeight")}</th>
                  <th scope="col">{t("results.colSlowdown")}</th>
                  <th scope="col">{t("results.colSeaTime")}</th>
                  <th scope="col">{t("results.colAltTime")}</th>
                  <th scope="col">{t("results.colAltPace")}</th>
                </tr>
              </thead>
              <tbody>
                {(result?.distanceBreakdown ?? []).map((row) => {
                  const isHighlighted =
                    inputMode === "race" && row.distance === distance;
                  return (
                    <tr
                      key={row.distance}
                      className={
                        isHighlighted ? styles.highlightRow : undefined
                      }
                      data-testid={`distance-row-${row.distance}`}
                    >
                      <th scope="row">
                        {t(`results.distanceNames.${row.distance}`)}
                      </th>
                      <td>{row.aerobicWeight.toFixed(2)}</td>
                      <td className={styles.strongCell}>
                        +{row.slowdownEffectivePct.toFixed(1)}%
                      </td>
                      <td>{row.seaLevelTime}</td>
                      <td className={styles.strongCell}>
                        {row.altitudeTime}
                        <span className={styles.deltaPill}>
                          {t("results.deltaBadge", {
                            delta: row.timeDeltaFormatted,
                          })}
                        </span>
                      </td>
                      <td>
                        {row.altitudePacePerKm} /km ({row.altitudePacePerMile}{" "}
                        /mi)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={styles.breakdownLinks}>
            <TrackedLink
              href={vdotHref}
              eventName="related_tool_clicked"
              eventProperties={{
                href: vdotHref,
                label: t("results.vdotLinkCta"),
                location: "altitude_pace_breakdown",
              }}
              className={styles.inlineActionLink}
            >
              <span>{t("results.vdotLinkCta")}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </TrackedLink>
            <TrackedLink
              href="/heat-adjusted-pace-calculator"
              eventName="related_tool_clicked"
              eventProperties={{
                href: "/heat-adjusted-pace-calculator",
                label: t("results.heatLinkCta"),
                location: "altitude_pace_breakdown",
              }}
              className={styles.inlineActionLink}
            >
              <span>{t("results.heatLinkCta")}</span>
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
                  href={vdotHref}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href: vdotHref,
                    label: t("cta.action"),
                    location: "altitude_pace_result_cta",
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
