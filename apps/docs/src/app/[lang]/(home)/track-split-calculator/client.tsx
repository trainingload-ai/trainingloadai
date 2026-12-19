"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, Link2, Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  METERS_PER_MILE,
  TRACK_DEFAULTS,
  TRACK_DISTANCE_PRESETS,
  TRACK_LANES,
  TRACK_LIMITS,
  buildTrackLaneReferenceRows,
  buildTrackPaceReferenceRows,
  buildTrackSplitSearch,
  calculateTrackSplits,
  formatTrackClockMinSec,
  formatTrackTimeTenths,
  getPresetDistanceMeters,
  getTrackLaneDistanceMeters,
  parseTrackDistanceMeters,
  parseTrackDurationSeconds,
  parseTrackSplitQuery,
  type TrackDistancePresetId,
  type TrackInputMode,
  type TrackLane,
  type TrackPaceUnit,
  type TrackSplitStepMode,
  type TrackValidationCode,
} from "@/lib/track-splits";
import styles from "./track-split-calculator.module.css";

const paceReferenceRows = buildTrackPaceReferenceRows();
const laneReferenceRows = buildTrackLaneReferenceRows(240);

function mapTimeError(
  code: TrackValidationCode,
  t: ReturnType<typeof useTranslations>,
): string {
  if (code === "empty") return t("errors.timeEmpty");
  if (code === "invalid_seconds") return t("errors.timeInvalidSeconds");
  if (code === "out_of_range" || code === "non_positive") {
    return t("errors.timeOutOfRange");
  }
  return t("errors.timeInvalidFormat");
}

function mapPaceError(
  code: TrackValidationCode,
  unit: TrackPaceUnit,
  t: ReturnType<typeof useTranslations>,
): string {
  if (code === "empty") return t("errors.paceEmpty");
  if (code === "invalid_seconds") return t("errors.paceInvalidSeconds");
  if (code === "out_of_range" || code === "non_positive") {
    return unit === "km"
      ? t("errors.paceOutOfRangeKm")
      : t("errors.paceOutOfRangeMi");
  }
  return t("errors.paceInvalidFormat");
}

function formatDistanceDisplay(meters: number): string {
  if (Math.abs(meters - METERS_PER_MILE) < 0.01) return "1,609.3 m";
  if (Math.abs(meters - Math.round(meters)) < 0.01) {
    return `${Math.round(meters).toLocaleString("en-US")} m`;
  }
  return `${meters.toFixed(1)} m`;
}

export function TrackSplitCalculatorClient() {
  const t = useTranslations("trackSplitCalculator.client");

  const customDistId = useId();
  const timeInputId = useId();
  const paceInputId = useId();
  const splitsTitleId = useId();
  const paceChartTitleId = useId();
  const laneChartTitleId = useId();

  const [mode, setMode] = useState<TrackInputMode>(TRACK_DEFAULTS.mode);
  const [distancePresetId, setDistancePresetId] =
    useState<TrackDistancePresetId>(TRACK_DEFAULTS.distancePresetId);
  const [customDistanceText, setCustomDistanceText] = useState<string>(
    TRACK_DEFAULTS.customDistanceText,
  );
  const [targetTimeText, setTargetTimeText] = useState<string>(
    TRACK_DEFAULTS.targetTimeText,
  );
  const [paceText, setPaceText] = useState<string>(TRACK_DEFAULTS.paceText);
  const [paceUnit, setPaceUnit] = useState<TrackPaceUnit>(
    TRACK_DEFAULTS.paceUnit,
  );
  const [lane, setLane] = useState<TrackLane>(TRACK_DEFAULTS.lane);
  const [stepMode, setStepMode] = useState<TrackSplitStepMode>(
    TRACK_DEFAULTS.stepMode,
  );

  const [copyStatus, setCopyStatus] = useState<"idle" | "splits" | "link" | "failed">("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const lastStatusRef = useRef("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workbenchRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search) {
      const parsed = parseTrackSplitQuery(
        new URLSearchParams(window.location.search),
      );
      /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
      setMode(parsed.mode);
      setDistancePresetId(parsed.distancePresetId);
      setCustomDistanceText(parsed.customDistanceText);
      setTargetTimeText(parsed.targetTimeText);
      setPaceText(parsed.paceText);
      setPaceUnit(parsed.paceUnit);
      setLane(parsed.lane);
      setStepMode(parsed.stepMode);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const parsedDistance = useMemo(() => {
    if (distancePresetId === "custom") {
      return parseTrackDistanceMeters(customDistanceText);
    }
    return {
      ok: true as const,
      value: getPresetDistanceMeters(distancePresetId),
    };
  }, [distancePresetId, customDistanceText]);

  const parsedTime = useMemo(
    () => parseTrackDurationSeconds(targetTimeText, TRACK_LIMITS.totalSeconds),
    [targetTimeText],
  );

  const parsedPace = useMemo(() => {
    const limits =
      paceUnit === "km"
        ? TRACK_LIMITS.paceSecPerKm
        : TRACK_LIMITS.paceSecPerMile;
    return parseTrackDurationSeconds(paceText, limits);
  }, [paceText, paceUnit]);

  const distanceError = parsedDistance.ok
    ? null
    : parsedDistance.code === "empty"
      ? t("errors.distanceEmpty")
      : t("errors.distanceInvalid");

  const timeError =
    mode === "time" && !parsedTime.ok ? mapTimeError(parsedTime.code, t) : null;

  const paceError =
    mode === "pace" && !parsedPace.ok
      ? mapPaceError(parsedPace.code, paceUnit, t)
      : null;

  const result = useMemo(() => {
    if (!parsedDistance.ok) return null;
    const distanceMeters = parsedDistance.value;

    let totalSeconds: number;
    if (mode === "time") {
      if (!parsedTime.ok) return null;
      totalSeconds = parsedTime.value;
    } else {
      if (!parsedPace.ok) return null;
      const secPerMeter =
        paceUnit === "km"
          ? parsedPace.value / 1000
          : parsedPace.value / METERS_PER_MILE;
      totalSeconds = distanceMeters * secPerMeter;
    }

    return calculateTrackSplits({
      distanceMeters,
      totalSeconds,
      lane,
      stepMode,
    });
  }, [mode, parsedDistance, parsedTime, parsedPace, paceUnit, lane, stepMode]);

  function handleSelectDistancePreset(nextId: TrackDistancePresetId) {
    setDistancePresetId(nextId);
    if (nextId !== "custom") {
      const preset = TRACK_DISTANCE_PRESETS.find((p) => p.id === nextId);
      if (preset) {
        setCustomDistanceText(String(preset.meters));
        if (mode === "time") {
          setTargetTimeText(formatTrackClockMinSec(preset.defaultTimeSec));
        }
      }
    }
  }

  function handlePaceUnitSwitch(nextUnit: TrackPaceUnit) {
    if (nextUnit === paceUnit) return;
    if (parsedPace.ok) {
      const convertedSec =
        nextUnit === "mi"
          ? parsedPace.value * (METERS_PER_MILE / 1000)
          : parsedPace.value / (METERS_PER_MILE / 1000);
      setPaceText(formatTrackClockMinSec(convertedSec));
    }
    setPaceUnit(nextUnit);
  }

  function handleLoadPaceReference(secPerKm: number) {
    setMode("pace");
    setPaceUnit("km");
    setPaceText(formatTrackClockMinSec(secPerKm));
    if (typeof workbenchRef.current?.scrollIntoView === "function") {
      workbenchRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }

  function handleSelectLaneFromChart(nextLane: TrackLane) {
    setLane(nextLane);
    if (typeof workbenchRef.current?.scrollIntoView === "function") {
      workbenchRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }

  function announceStatus(
    kind: "splits" | "link" | "failed",
    message: string,
  ) {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopyStatus(kind);
    let nextMsg = message;
    if (nextMsg === lastStatusRef.current) nextMsg += "\u00A0";
    lastStatusRef.current = nextMsg;
    setStatusMessage(nextMsg);
    copyTimerRef.current = setTimeout(() => {
      setCopyStatus("idle");
      setStatusMessage("");
    }, 2200);
  }

  async function handleCopySplits() {
    if (!result) return;
    const header = `Track Splits (${formatDistanceDisplay(result.distanceMeters)}, Lane ${result.lane} · ${result.laneLengthMeters.toFixed(2)}m, Finish ${formatTrackTimeTenths(result.totalSeconds)})`;
    const lines = result.rows.map((row) => {
      const label = row.isPartial
        ? `Finish (+${Math.round(row.segmentDistanceMeters)}m)`
        : `Lap ${row.lapNumber}`;
      return `${label}\t${formatDistanceDisplay(row.cumulativeDistanceMeters)}\t${formatTrackTimeTenths(row.segmentSeconds)}\t${formatTrackTimeTenths(row.cumulativeSeconds)}`;
    });
    const text = [header, ...lines].join("\n");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("unavailable");
      await navigator.clipboard.writeText(text);
      announceStatus("splits", t("splitsTable.copiedSplits"));
    } catch {
      announceStatus("failed", t("splitsTable.copyFailed"));
    }
  }

  async function handleCopyShareLink() {
    const search = buildTrackSplitSearch({
      mode,
      distancePresetId,
      customDistanceText,
      targetTimeText,
      paceText,
      paceUnit,
      lane,
      stepMode,
    });
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}${search}`
        : search;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("unavailable");
      await navigator.clipboard.writeText(url);
      announceStatus("link", t("splitsTable.copiedLink"));
    } catch {
      announceStatus("failed", t("splitsTable.copyFailed"));
    }
  }

  const laneMeters = getTrackLaneDistanceMeters(lane);
  const startLineNote = useMemo(() => {
    if (!result || result.lane !== 1) return null;
    if (Math.abs(result.distanceMeters - 1500) < 0.1) {
      return t("results.startNote1500");
    }
    if (
      Math.abs(result.distanceMeters - 5000) < 0.1 ||
      Math.abs(result.distanceMeters - 3000) < 0.1
    ) {
      return t("results.startNote200");
    }
    if (Math.abs(result.distanceMeters - METERS_PER_MILE) < 0.1) {
      return t("results.startNoteMile");
    }
    if (result.remainderMeters > 0) {
      return t("results.startNoteRemainder", {
        remainder: Math.round(result.remainderMeters),
        finishTime: formatTrackTimeTenths(result.totalSeconds),
      });
    }
    return null;
  }, [result, t]);

  const activePaceSecKm =
    result != null ? Math.round(result.secPerKm) : null;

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
              className={styles.modeGroup}
            >
              {(["time", "pace"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={mode === option}
                  className={styles.modeButton}
                  onClick={() => setMode(option)}
                >
                  {t(`modes.${option}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t("distanceLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("distanceLabel")}
              className={styles.distancePills}
            >
              {(
                [
                  ...TRACK_DISTANCE_PRESETS.map((p) => p.id),
                  "custom",
                ] as TrackDistancePresetId[]
              ).map((presetId) => (
                <button
                  key={presetId}
                  type="button"
                  role="radio"
                  aria-checked={distancePresetId === presetId}
                  className={styles.pillBtn}
                  onClick={() => handleSelectDistancePreset(presetId)}
                >
                  {t(`presets.${presetId}`)}
                </button>
              ))}
            </div>
          </fieldset>

          {distancePresetId === "custom" ? (
            <div className={styles.field}>
              <label htmlFor={customDistId} className={styles.fieldLabel}>
                {t("customDistanceLabel")}
              </label>
              <input
                id={customDistId}
                name="customDistance"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={customDistanceText}
                onChange={(e) => setCustomDistanceText(e.target.value)}
                placeholder={t("customDistancePlaceholder")}
                aria-invalid={distanceError ? "true" : undefined}
                aria-describedby={
                  distanceError ? `${customDistId}-error` : undefined
                }
                className={styles.input}
              />
              {distanceError ? (
                <p
                  id={`${customDistId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {distanceError}
                </p>
              ) : null}
            </div>
          ) : null}

          {mode === "time" ? (
            <div className={styles.field}>
              <label htmlFor={timeInputId} className={styles.fieldLabel}>
                <span>{t("targetTimeLabel")}</span>
                <span className={styles.fieldMeta}>
                  {t("targetTimeFormat")}
                </span>
              </label>
              <input
                id={timeInputId}
                name="targetTime"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                value={targetTimeText}
                onChange={(e) => setTargetTimeText(e.target.value)}
                placeholder={t("targetTimePlaceholder")}
                aria-invalid={timeError ? "true" : undefined}
                aria-describedby={
                  timeError ? `${timeInputId}-error` : undefined
                }
                className={styles.input}
              />
              {timeError ? (
                <p
                  id={`${timeInputId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {timeError}
                </p>
              ) : null}
            </div>
          ) : (
            <div className={styles.field}>
              <div className={styles.fieldLabel}>
                <label htmlFor={paceInputId}>{t("targetPaceLabel")}</label>
                <div
                  role="radiogroup"
                  aria-label={t("paceUnitAria")}
                  className={styles.unitToggleGroup}
                >
                  {(["km", "mi"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      role="radio"
                      aria-checked={paceUnit === u}
                      className={styles.unitToggleBtn}
                      onClick={() => handlePaceUnitSwitch(u)}
                    >
                      {u === "km" ? t("pacePerKm") : t("pacePerMi")}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id={paceInputId}
                name="targetPace"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                value={paceText}
                onChange={(e) => setPaceText(e.target.value)}
                placeholder={
                  paceUnit === "km"
                    ? t("targetPacePlaceholderKm")
                    : t("targetPacePlaceholderMi")
                }
                aria-invalid={paceError ? "true" : undefined}
                aria-describedby={
                  paceError ? `${paceInputId}-error` : undefined
                }
                className={styles.input}
              />
              {paceError ? (
                <p
                  id={`${paceInputId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {paceError}
                </p>
              ) : null}
            </div>
          )}

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>
              <span>{t("laneLabel")}</span>
              <span className={styles.fieldMeta}>
                {t("laneMeta", { lane, meters: laneMeters.toFixed(2) })}
              </span>
            </legend>
            <div
              role="radiogroup"
              aria-label={t("laneLabel")}
              className={styles.laneGrid}
            >
              {TRACK_LANES.map((laneNum) => {
                const len = getTrackLaneDistanceMeters(laneNum).toFixed(2);
                return (
                  <button
                    key={laneNum}
                    type="button"
                    role="radio"
                    aria-checked={lane === laneNum}
                    aria-label={t("laneAria", { lane: laneNum, meters: len })}
                    className={styles.laneBtn}
                    onClick={() => setLane(laneNum)}
                  >
                    {t("laneShort", { lane: laneNum })}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        <div
          className={styles.resultPanel}
          aria-label={t("results.regionAria")}
        >
          <div className={styles.heroMetricCard}>
            <span className={styles.metricLabel}>
              {lane === 1
                ? t("results.primaryLabelLane1")
                : t("results.primaryLabelOuter", {
                    lane,
                    meters: laneMeters.toFixed(1),
                  })}
            </span>
            <div className={styles.heroMetricValue} data-testid="primary-lap">
              {result ? formatTrackTimeTenths(result.laneLapSec) : "—"}
            </div>
            <span className={styles.heroMetricSub}>
              {result
                ? lane === 1
                  ? t("results.lane1SubNote", {
                      distance: formatDistanceDisplay(result.distanceMeters),
                      finishTime: formatTrackClockMinSec(result.totalSeconds),
                    })
                  : t("results.outerEquivNote", {
                      lap400: formatTrackTimeTenths(result.lap400Sec),
                      delta: result.laneDeltaSec.toFixed(1),
                      lane,
                    })
                : "—"}
            </span>
          </div>

          <div className={styles.triGrid}>
            <div className={styles.triCard}>
              <span className={styles.triLabel}>
                {t("results.split200Label")}
              </span>
              <span className={styles.triValue} data-testid="split-200">
                {result ? formatTrackTimeTenths(result.split200Sec) : "—"}
              </span>
            </div>
            <div className={styles.triCard}>
              <span className={styles.triLabel}>
                {t("results.split100Label")}
              </span>
              <span className={styles.triValue} data-testid="split-100">
                {result ? formatTrackTimeTenths(result.split100Sec) : "—"}
              </span>
            </div>
            <div className={styles.triCard}>
              <span className={styles.triLabel}>
                {t("results.totalLapsLabel")}
              </span>
              <span className={styles.triValue} data-testid="total-laps">
                {result
                  ? t("results.totalLapsValue", {
                      laps: result.totalLaps.toFixed(2),
                    })
                  : "—"}
              </span>
            </div>
          </div>

          <div className={styles.paceBar}>
            <span>
              {result
                ? t("results.paceKmTemplate", {
                    pace: formatTrackClockMinSec(result.secPerKm),
                  })
                : "—"}
            </span>
            <span className={styles.paceBarSep} aria-hidden="true">
              ·
            </span>
            <span>
              {result
                ? t("results.paceMiTemplate", {
                    pace: formatTrackClockMinSec(result.secPerMile),
                  })
                : "—"}
            </span>
            <span className={styles.paceBarSep} aria-hidden="true">
              ·
            </span>
            <span>
              {result
                ? t("results.speedKphTemplate", {
                    kph: result.speedKph.toFixed(2),
                  })
                : "—"}
            </span>
          </div>

          {startLineNote ? (
            <p className={styles.startNote}>{startLineNote}</p>
          ) : null}

          <p className={styles.bridgeNote}>
            {t("results.workoutBridgeBefore")}
            <Link href="/vdot-calculator">{t("results.workoutBridgeVdot")}</Link>
            {t("results.workoutBridgeOr")}
            <Link href="/workout-editor">
              {t("results.workoutBridgeEditor")}
            </Link>
            {t("results.workoutBridgeAfter")}
          </p>
        </div>
      </section>

      {result ? (
        <section id="lap-splits" className={styles.section}>
          <div className={styles.sectionHeaderRow}>
            <h2 id={splitsTitleId} className={styles.sectionTitle}>
              {t("splitsTable.title")}
            </h2>
            <div className={styles.tableControls}>
              <div
                role="radiogroup"
                aria-label={t("splitsTable.stepAria")}
                className={styles.stepGroup}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={stepMode === "full_lap"}
                  className={styles.stepBtn}
                  onClick={() => setStepMode("full_lap")}
                >
                  {t("splitsTable.stepFull")}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={stepMode === "half_lap"}
                  className={styles.stepBtn}
                  onClick={() => setStepMode("half_lap")}
                >
                  {t("splitsTable.stepHalf")}
                </button>
              </div>
              <button
                type="button"
                className={styles.primaryActionBtn}
                onClick={handleCopySplits}
              >
                {copyStatus === "splits" ? (
                  <Check className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span>{t("splitsTable.copySplits")}</span>
              </button>
              <button
                type="button"
                className={styles.actionBtn}
                onClick={handleCopyShareLink}
              >
                {copyStatus === "link" ? (
                  <Check className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Link2 className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span>{t("splitsTable.copyLink")}</span>
              </button>
              <button
                type="button"
                className={styles.actionBtn}
                onClick={() => window.print()}
              >
                <Printer className="size-4 shrink-0" aria-hidden="true" />
                <span>{t("splitsTable.print")}</span>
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
          </div>

          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby={splitsTitleId}
          >
            <table className={styles.table}>
              <caption className="sr-only">
                {t("splitsTable.caption", {
                  distance: formatDistanceDisplay(result.distanceMeters),
                  lane: result.lane,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("splitsTable.colLap")}</th>
                  <th scope="col">{t("splitsTable.colDistance")}</th>
                  <th scope="col">{t("splitsTable.colLapTime")}</th>
                  <th scope="col">{t("splitsTable.colCumulative")}</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr
                    key={`${row.index}-${row.cumulativeDistanceMeters}`}
                    className={row.isFinish ? styles.finishRow : undefined}
                  >
                    <th scope="row">
                      {row.isPartial
                        ? t("splitsTable.partialLapLabel", {
                            meters: Math.round(row.segmentDistanceMeters),
                          })
                        : t("splitsTable.lapLabel", {
                            lap: Number.isInteger(row.lapNumber)
                              ? row.lapNumber
                              : row.lapNumber.toFixed(1),
                          })}
                    </th>
                    <td>{formatDistanceDisplay(row.cumulativeDistanceMeters)}</td>
                    <td>{formatTrackTimeTenths(row.segmentSeconds)}</td>
                    <td>{formatTrackTimeTenths(row.cumulativeSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section id="common-400m-splits" className={styles.section}>
        <h2 id={paceChartTitleId} className={styles.sectionTitle}>
          {t("paceChart.title")}
        </h2>
        <p className={styles.sectionLead}>{t("paceChart.lead")}</p>

        <div
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-labelledby={paceChartTitleId}
        >
          <table className={styles.table}>
            <caption className="sr-only">{t("paceChart.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("paceChart.colPace")}</th>
                <th scope="col">{t("paceChart.col200")}</th>
                <th scope="col">{t("paceChart.col400")}</th>
                <th scope="col">{t("paceChart.col800")}</th>
                <th scope="col">{t("paceChart.col1000")}</th>
                <th scope="col">{t("paceChart.col1600")}</th>
                <th scope="col">{t("paceChart.col5000")}</th>
              </tr>
            </thead>
            <tbody>
              {paceReferenceRows.map((row) => {
                const isSelected = activePaceSecKm === row.secPerKm;
                return (
                  <tr
                    key={row.paceKmText}
                    data-pace-row={row.paceKmText}
                    data-highlight={isSelected ? "true" : undefined}
                    className={styles.clickableRow}
                    onClick={() => handleLoadPaceReference(row.secPerKm)}
                  >
                    <th scope="row">
                      <button
                        type="button"
                        className={styles.rowFillBtn}
                        aria-label={t("paceChart.loadRowAria", {
                          pace: row.paceKmText,
                        })}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleLoadPaceReference(row.secPerKm);
                        }}
                      >
                        {row.paceKmText}/km
                      </button>
                      <span className={styles.subCell}>
                        ({row.paceMileText}/mi)
                      </span>
                    </th>
                    <td>{row.split200Text}</td>
                    <td>{row.split400Text}</td>
                    <td>{row.split800Text}</td>
                    <td>{row.split1000Text}</td>
                    <td>{row.split1600Text}</td>
                    <td>{row.split5000Text}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section id="track-lanes" className={styles.section}>
        <h2 id={laneChartTitleId} className={styles.sectionTitle}>
          {t("laneChart.title")}
        </h2>
        <p className={styles.sectionLead}>{t("laneChart.lead")}</p>

        <div
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-labelledby={laneChartTitleId}
        >
          <table className={styles.table}>
            <caption className="sr-only">{t("laneChart.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("laneChart.colLane")}</th>
                <th scope="col">{t("laneChart.colLapDistance")}</th>
                <th scope="col">{t("laneChart.colExtraDistance")}</th>
                <th scope="col">{t("laneChart.colLapAt400")}</th>
                <th scope="col">{t("laneChart.colDeltaAt400")}</th>
              </tr>
            </thead>
            <tbody>
              {laneReferenceRows.map((row) => (
                <tr
                  key={row.lane}
                  data-lane-row={row.lane}
                  data-highlight={lane === row.lane ? "true" : undefined}
                  className={styles.clickableRow}
                  onClick={() => handleSelectLaneFromChart(row.lane)}
                >
                  <th scope="row">
                    <button
                      type="button"
                      className={styles.rowFillBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectLaneFromChart(row.lane);
                      }}
                    >
                      {t("laneChart.laneName", { lane: row.lane })}
                    </button>
                  </th>
                  <td>{row.lapMeters.toFixed(2)} m</td>
                  <td>+{row.extraMeters.toFixed(2)} m</td>
                  <td>{formatTrackTimeTenths(row.lapSecAt400Km)}</td>
                  <td>
                    {row.lane === 1
                      ? t("laneChart.baseline")
                      : `+${row.deltaSecAt400Km.toFixed(1)}s`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
