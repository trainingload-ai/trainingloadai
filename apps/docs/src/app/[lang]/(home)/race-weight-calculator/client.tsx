"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, Copy, Link2, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  RACE_DISTANCE_DEFAULT_TIMES,
  RACE_DISTANCE_IDS,
  RACE_WEIGHT_BODY_FAT_PRESETS,
  RACE_WEIGHT_LIMITS,
  calculateRaceWeight,
  cmToFeetInches,
  createDefaultRaceWeightState,
  feetInchesToCm,
  formatDeltaDuration,
  formatPaceClock,
  formatRaceClock,
  kgToLb,
  lbToKg,
  parseBoundedNumber,
  parseRaceClock,
  parseRaceWeightQuery,
  round1,
  serializeRaceWeightQuery,
  type RaceDistanceId,
  type RaceWeightQueryState,
  type RaceWeightSex,
  type RaceWeightSport,
  type RaceWeightUnitSystem,
} from "@/lib/race-weight";
import styles from "@/components/calculators/race-physiology-tool.module.css";

type BodyFatRefRow = {
  id: string;
  group: string;
  competitive: string;
  recreational: string;
  note: string;
};

export function RaceWeightCalculatorClient() {
  const t = useTranslations("raceWeightCalculator.client");

  const heightCmId = useId();
  const heightFtId = useId();
  const heightInId = useId();
  const weightId = useId();
  const bodyFatId = useId();
  const raceTimeId = useId();
  const refTableCaptionId = useId();

  const [state, setState] = useState<RaceWeightQueryState>(() =>
    createDefaultRaceWeightState(),
  );
  const [urlReady, setUrlReady] = useState(false);
  const [copyMode, setCopyMode] = useState<"idle" | "summary" | "link" | "err">(
    "idle",
  );
  const [statusMessage, setStatusMessage] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    const search = window.location.search;
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if (search) {
      setState(parseRaceWeightQuery(search));
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeRaceWeightQuery(state);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, urlReady]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const parsedHeightCm = useMemo(() => {
    if (state.unitSystem === "metric") {
      return parseBoundedNumber(state.heightCmText, RACE_WEIGHT_LIMITS.heightCm);
    }
    const ft = parseBoundedNumber(state.heightFtText, RACE_WEIGHT_LIMITS.heightFt);
    const inches = parseBoundedNumber(
      state.heightInText,
      RACE_WEIGHT_LIMITS.heightIn,
    );
    if (!ft.ok || !inches.ok) return { ok: false as const };
    const cm = feetInchesToCm(ft.value, inches.value);
    if (
      cm < RACE_WEIGHT_LIMITS.heightCm.min ||
      cm > RACE_WEIGHT_LIMITS.heightCm.max
    ) {
      return { ok: false as const };
    }
    return { ok: true as const, value: cm };
  }, [
    state.unitSystem,
    state.heightCmText,
    state.heightFtText,
    state.heightInText,
  ]);

  const parsedWeight = useMemo(
    () =>
      parseBoundedNumber(
        state.weightText,
        state.unitSystem === "metric"
          ? RACE_WEIGHT_LIMITS.weightKg
          : RACE_WEIGHT_LIMITS.weightLb,
      ),
    [state.weightText, state.unitSystem],
  );

  const parsedBodyFat = useMemo(() => {
    const trimmed = state.bodyFatText.trim();
    if (!trimmed) return { ok: true as const, value: null as number | null };
    const res = parseBoundedNumber(trimmed, RACE_WEIGHT_LIMITS.bodyFatPct);
    if (!res.ok) return { ok: false as const };
    return { ok: true as const, value: res.value };
  }, [state.bodyFatText]);

  const parsedRaceTime = useMemo(() => {
    const trimmed = state.raceTimeText.trim();
    if (!trimmed) return { ok: true as const, value: null as number | null };
    const sec = parseRaceClock(trimmed);
    if (sec == null) return { ok: false as const };
    return { ok: true as const, value: sec };
  }, [state.raceTimeText]);

  const heightError = parsedHeightCm.ok
    ? null
    : state.unitSystem === "metric"
      ? t("errors.heightCm")
      : t("errors.heightImperial");

  const weightError = parsedWeight.ok
    ? null
    : state.unitSystem === "metric"
      ? t("errors.weightKg")
      : t("errors.weightLb");

  const bodyFatError = parsedBodyFat.ok ? null : t("errors.bodyFat");
  const raceTimeError = parsedRaceTime.ok ? null : t("errors.raceTime");

  const result = useMemo(() => {
    if (
      !parsedHeightCm.ok ||
      !parsedWeight.ok ||
      !parsedBodyFat.ok ||
      !parsedRaceTime.ok
    ) {
      return null;
    }
    const currentWeightKg =
      state.unitSystem === "metric"
        ? parsedWeight.value
        : lbToKg(parsedWeight.value);

    return calculateRaceWeight({
      sex: state.sex,
      sport: state.sport,
      heightCm: parsedHeightCm.value,
      currentWeightKg,
      bodyFatPct: parsedBodyFat.value,
      raceDistance: state.raceDistance,
      finishTimeSec: parsedRaceTime.value,
    });
  }, [
    parsedHeightCm,
    parsedWeight,
    parsedBodyFat,
    parsedRaceTime,
    state.unitSystem,
    state.sex,
    state.sport,
    state.raceDistance,
  ]);

  function handleUnitSystemChange(nextUnit: RaceWeightUnitSystem) {
    if (nextUnit === state.unitSystem) return;
    if (nextUnit === "imperial") {
      const cmNum = Number(state.heightCmText.trim());
      const { feet, inches } =
        Number.isFinite(cmNum) && cmNum > 0
          ? cmToFeetInches(cmNum)
          : { feet: 5, inches: 9 };
      const kgNum = Number(state.weightText.trim());
      const nextWeight =
        Number.isFinite(kgNum) && kgNum > 0
          ? String(round1(kgToLb(kgNum)))
          : state.weightText;
      setState((prev) => ({
        ...prev,
        unitSystem: "imperial",
        heightFtText: String(feet),
        heightInText: String(inches),
        weightText: nextWeight,
      }));
    } else {
      const ftNum = Number(state.heightFtText.trim());
      const inNum = Number(state.heightInText.trim());
      const nextCm =
        Number.isFinite(ftNum) && Number.isFinite(inNum)
          ? String(Math.round(feetInchesToCm(ftNum, inNum)))
          : "175";
      const lbNum = Number(state.weightText.trim());
      const nextKg =
        Number.isFinite(lbNum) && lbNum > 0
          ? String(round1(lbToKg(lbNum)))
          : state.weightText;
      setState((prev) => ({
        ...prev,
        unitSystem: "metric",
        heightCmText: nextCm,
        weightText: nextKg,
      }));
    }
  }

  function handleDistanceChange(distance: RaceDistanceId) {
    setState((prev) => {
      const wasDefaultOrEmpty =
        prev.raceTimeText.trim() === "" ||
        Object.values(RACE_DISTANCE_DEFAULT_TIMES).includes(
          prev.raceTimeText.trim(),
        );
      return {
        ...prev,
        raceDistance: distance,
        raceTimeText: wasDefaultOrEmpty
          ? RACE_DISTANCE_DEFAULT_TIMES[distance]
          : prev.raceTimeText,
      };
    });
  }

  function flashStatus(mode: "summary" | "link" | "err", message: string) {
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopyMode(mode);
    setStatusMessage(message);
    timerRef.current = setTimeout(() => {
      setCopyMode("idle");
      setStatusMessage("");
    }, 2400);
  }

  async function handleCopySummary() {
    if (!result) return;
    const isMetric = state.unitSystem === "metric";
    const unit = isMetric ? t("units.kg") : t("units.lb");
    const min = (isMetric ? result.targetMinKg : result.targetMinLb).toFixed(1);
    const max = (isMetric ? result.targetMaxKg : result.targetMaxLb).toFixed(1);
    const floor = (isMetric ? result.floorKg : result.floorLb).toFixed(1);
    const current = (
      isMetric ? result.currentWeightKg : result.currentWeightLb
    ).toFixed(1);

    const summary = t("results.summaryTemplate", {
      mode:
        result.mode === "lbm"
          ? t("results.modeBadgeLbm")
          : t("results.modeBadgeStillman"),
      sport: t(`sportOptions.${result.sport}`),
      sex: t(`sexOptions.${result.sex}`),
      min,
      max,
      floor,
      current,
      unit,
      bmi: result.currentBmi.toFixed(1),
      bfMin: result.targetBodyFat.min,
      bfMax: result.targetBodyFat.max,
    });

    try {
      await navigator.clipboard.writeText(summary);
      flashStatus("summary", t("results.copiedSummary"));
    } catch {
      flashStatus("err", t("results.copyFailed"));
    }
  }

  async function handleCopyLink() {
    try {
      const shareUrl = `${window.location.origin}${window.location.pathname}${serializeRaceWeightQuery(state)}`;
      await navigator.clipboard.writeText(shareUrl);
      flashStatus("link", t("results.copiedLink"));
    } catch {
      flashStatus("err", t("results.copyFailed"));
    }
  }

  function handleReset() {
    setState(createDefaultRaceWeightState());
    setCopyMode("idle");
    setStatusMessage("");
  }

  const isMetric = state.unitSystem === "metric";
  const weightUnitLabel = isMetric ? t("units.kg") : t("units.lb");
  const refRows = (t.raw("referenceTable.rows") as BodyFatRefRow[]) ?? [];
  const bfPresets = RACE_WEIGHT_BODY_FAT_PRESETS[state.sex];

  const spectrumModel = useMemo(() => {
    if (!result) return null;
    const floorDisplay = isMetric ? result.floorKg : result.floorLb;
    const idealMinDisplay = isMetric ? result.targetMinKg : result.targetMinLb;
    const idealMaxDisplay = isMetric ? result.targetMaxKg : result.targetMaxLb;
    const currentDisplay = isMetric
      ? result.currentWeightKg
      : result.currentWeightLb;

    let activeIndex: 0 | 1 | 2 | 3;
    let activeFillPct: number;

    if (result.currentWeightKg < result.floorKg) {
      activeIndex = 0;
      activeFillPct = Math.max(
        22,
        Math.min(
          100,
          Math.round(
            (result.currentWeightKg / Math.max(1, result.floorKg)) * 100,
          ),
        ),
      );
    } else if (result.currentWeightKg < result.targetMinKg) {
      activeIndex = 1;
      const span = Math.max(0.5, result.targetMinKg - result.floorKg);
      activeFillPct = Math.max(
        22,
        Math.min(
          100,
          Math.round(((result.currentWeightKg - result.floorKg) / span) * 100),
        ),
      );
    } else if (result.currentWeightKg <= result.targetMaxKg) {
      activeIndex = 2;
      const span = Math.max(0.5, result.targetMaxKg - result.targetMinKg);
      activeFillPct = Math.max(
        22,
        Math.min(
          100,
          Math.round(
            ((result.currentWeightKg - result.targetMinKg) / span) * 100,
          ),
        ),
      );
    } else {
      activeIndex = 3;
      const excessSpan = Math.max(8, result.targetMaxKg * 0.25);
      activeFillPct = Math.max(
        22,
        Math.min(
          100,
          Math.round(
            ((result.currentWeightKg - result.targetMaxKg) / excessSpan) * 100,
          ),
        ),
      );
    }

    const floorStr = floorDisplay.toFixed(1);
    const idealMinStr = idealMinDisplay.toFixed(1);
    const idealMaxStr = idealMaxDisplay.toFixed(1);
    const currentStr = currentDisplay.toFixed(1);

    const zones = [
      {
        id: "floor" as const,
        tone: "coral" as const,
        label: t("results.zoneFloor"),
        threshold: t("results.zoneBelowThreshold", {
          val: `${floorStr} ${weightUnitLabel}`,
        }),
        tintedTrack: false,
      },
      {
        id: "lean" as const,
        tone: "sky" as const,
        label: t("results.zoneLean"),
        threshold:
          idealMinDisplay > floorDisplay + 0.05
            ? `${t("results.zoneRangeThreshold", { min: floorStr, max: idealMinStr })} ${weightUnitLabel}`
            : `${floorStr} ${weightUnitLabel}`,
        tintedTrack: false,
      },
      {
        id: "ideal" as const,
        tone: "emerald" as const,
        label: t("results.zoneIdeal"),
        threshold: `${t("results.zoneRangeThreshold", { min: idealMinStr, max: idealMaxStr })} ${weightUnitLabel}`,
        tintedTrack: true,
      },
      {
        id: "above" as const,
        tone: "amber" as const,
        label: t("results.zoneAbove"),
        threshold: t("results.zoneAboveThreshold", {
          val: `${idealMaxStr} ${weightUnitLabel}`,
        }),
        tintedTrack: false,
      },
    ];

    return {
      zones,
      activeIndex,
      activeFillPct,
      activeZone: zones[activeIndex],
      currentFormatted: `${currentStr} ${weightUnitLabel}`,
    };
  }, [result, isMetric, weightUnitLabel, t]);

  return (
    <>
      <section
        id="calculator"
        aria-label={t("workbenchAria")}
        className={styles.workbench}
      >
        <form
          className={styles.inputPanel}
          aria-label={t("formAria")}
          onSubmit={(event) => event.preventDefault()}
        >
          <div className={styles.twoColFields}>
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>{t("fields.sexLabel")}</legend>
              <div
                role="radiogroup"
                aria-label={t("fields.sexLabel")}
                className={styles.segmentedGroup}
              >
                {(["male", "female"] as const).map((sex: RaceWeightSex) => (
                  <button
                    key={sex}
                    type="button"
                    role="radio"
                    aria-checked={state.sex === sex}
                    className={styles.segmentedButton}
                    onClick={() => setState((prev) => ({ ...prev, sex }))}
                  >
                    {t(`sexOptions.${sex}`)}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>{t("unitSystemLabel")}</legend>
              <div
                role="radiogroup"
                aria-label={t("unitSystemLabel")}
                className={styles.segmentedGroup}
              >
                {(["metric", "imperial"] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    role="radio"
                    aria-checked={state.unitSystem === unit}
                    className={styles.segmentedButton}
                    onClick={() => handleUnitSystemChange(unit)}
                  >
                    {t(`units.${unit}`)}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t("fields.sportLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("fields.sportLabel")}
              className={`${styles.segmentedGroup} ${styles.segmentedGroupThree}`}
            >
              {(["running", "cycling", "triathlon"] as const).map(
                (sport: RaceWeightSport) => (
                  <button
                    key={sport}
                    type="button"
                    role="radio"
                    aria-checked={state.sport === sport}
                    className={styles.segmentedButton}
                    onClick={() => setState((prev) => ({ ...prev, sport }))}
                  >
                    {t(`sportOptions.${sport}`)}
                  </button>
                ),
              )}
            </div>
          </fieldset>

          <div className={styles.twoColFields}>
            <div className={styles.field}>
              <label
                htmlFor={isMetric ? heightCmId : heightFtId}
                className={styles.fieldLabel}
              >
                <span>{t("fields.heightLabel")}</span>
                {isMetric ? (
                  <span className={styles.fieldMeta}>
                    {t("fields.heightRangeCm")}
                  </span>
                ) : null}
              </label>
              {isMetric ? (
                <div className={styles.inputWrap}>
                  <input
                    id={heightCmId}
                    name="heightCm"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={state.heightCmText}
                    onChange={(event) =>
                      setState((prev) => ({
                        ...prev,
                        heightCmText: event.target.value,
                      }))
                    }
                    aria-invalid={heightError ? "true" : undefined}
                    aria-describedby={
                      heightError ? `${heightCmId}-error` : undefined
                    }
                    className={`${styles.input} ${styles.inputWithSuffix}`}
                  />
                  <span className={styles.inputSuffix} aria-hidden="true">
                    {t("units.cm")}
                  </span>
                </div>
              ) : (
                <div className={styles.splitInputRow}>
                  <div className={styles.inputWrap}>
                    <input
                      id={heightFtId}
                      name="heightFt"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      aria-label={t("fields.heightFeetAria")}
                      value={state.heightFtText}
                      onChange={(event) =>
                        setState((prev) => ({
                          ...prev,
                          heightFtText: event.target.value,
                        }))
                      }
                      aria-invalid={heightError ? "true" : undefined}
                      className={`${styles.input} ${styles.inputWithSuffix}`}
                    />
                    <span className={styles.inputSuffix} aria-hidden="true">
                      {t("units.ft")}
                    </span>
                  </div>
                  <div className={styles.inputWrap}>
                    <input
                      id={heightInId}
                      name="heightIn"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={t("fields.heightInchesAria")}
                      value={state.heightInText}
                      onChange={(event) =>
                        setState((prev) => ({
                          ...prev,
                          heightInText: event.target.value,
                        }))
                      }
                      aria-invalid={heightError ? "true" : undefined}
                      className={`${styles.input} ${styles.inputWithSuffix}`}
                    />
                    <span className={styles.inputSuffix} aria-hidden="true">
                      {t("units.in")}
                    </span>
                  </div>
                </div>
              )}
              {heightError ? (
                <p
                  id={`${heightCmId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {heightError}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor={weightId} className={styles.fieldLabel}>
                <span>{t("fields.currentWeightLabel")}</span>
                <span className={styles.fieldMeta}>
                  {isMetric
                    ? t("fields.weightRangeKg")
                    : t("fields.weightRangeLb")}
                </span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id={weightId}
                  name="currentWeight"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={state.weightText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      weightText: event.target.value,
                    }))
                  }
                  aria-invalid={weightError ? "true" : undefined}
                  aria-describedby={
                    weightError ? `${weightId}-error` : undefined
                  }
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {weightUnitLabel}
                </span>
              </div>
              {weightError ? (
                <p
                  id={`${weightId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {weightError}
                </p>
              ) : null}
            </div>
          </div>

          <div className={styles.field}>
            <div className={styles.fieldLabel}>
              <label htmlFor={bodyFatId}>{t("fields.bodyFatLabel")}</label>
              {state.bodyFatText.trim() ? (
                <button
                  type="button"
                  className={styles.clearBtn}
                  onClick={() =>
                    setState((prev) => ({ ...prev, bodyFatText: "" }))
                  }
                >
                  {t("fields.bodyFatClear")}
                </button>
              ) : (
                <span className={styles.fieldMeta}>
                  {t("fields.bodyFatRange")}
                </span>
              )}
            </div>
            <div className={styles.inputWrap}>
              <input
                id={bodyFatId}
                name="bodyFatPct"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder={t("fields.bodyFatPlaceholder")}
                value={state.bodyFatText}
                onChange={(event) =>
                  setState((prev) => ({
                    ...prev,
                    bodyFatText: event.target.value,
                  }))
                }
                aria-invalid={bodyFatError ? "true" : undefined}
                aria-describedby={
                  bodyFatError ? `${bodyFatId}-error` : undefined
                }
                className={`${styles.input} ${styles.inputWithSuffix}`}
              />
              <span className={styles.inputSuffix} aria-hidden="true">
                %
              </span>
            </div>
            <div className={styles.presetRow}>
              {bfPresets.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={state.bodyFatText.trim() === String(pct)}
                  className={styles.presetPill}
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      bodyFatText: String(pct),
                    }))
                  }
                >
                  {pct}%
                </button>
              ))}
            </div>
            {bodyFatError ? (
              <p
                id={`${bodyFatId}-error`}
                role="alert"
                className={styles.fieldError}
              >
                {bodyFatError}
              </p>
            ) : null}
          </div>

          <div className={styles.dividerGroup}>
            <span className={styles.subSectionLabel}>
              {t("fields.paceSectionTitle")}
            </span>
            <div className={styles.paceEstimatorRow}>
              <fieldset className={styles.fieldset}>
                <legend className={styles.legend}>
                  {t("fields.paceDistanceLabel")}
                </legend>
                <div
                  role="radiogroup"
                  aria-label={t("fields.paceDistanceLabel")}
                  className={`${styles.segmentedGroup} ${styles.segmentedGroupFour}`}
                >
                  {RACE_DISTANCE_IDS.map((dist) => (
                    <button
                      key={dist}
                      type="button"
                      role="radio"
                      aria-checked={state.raceDistance === dist}
                      className={styles.segmentedButton}
                      onClick={() => handleDistanceChange(dist)}
                    >
                      {t(`distances.${dist}`)}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className={styles.field}>
                <label htmlFor={raceTimeId} className={styles.fieldLabel}>
                  <span>{t("fields.paceTimeLabel")}</span>
                </label>
                <input
                  id={raceTimeId}
                  name="raceTime"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t("fields.paceTimePlaceholder")}
                  value={state.raceTimeText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      raceTimeText: event.target.value,
                    }))
                  }
                  aria-invalid={raceTimeError ? "true" : undefined}
                  aria-describedby={
                    raceTimeError ? `${raceTimeId}-error` : undefined
                  }
                  className={styles.input}
                />
                {raceTimeError ? (
                  <p
                    id={`${raceTimeId}-error`}
                    role="alert"
                    className={styles.fieldError}
                  >
                    {raceTimeError}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </form>

        <section
          className={styles.resultPanel}
          aria-label={t("resultsAria")}
          aria-live="polite"
        >
          {result ? (
            <>
              <div className={styles.panelTopRow}>
                <span className={styles.modeTag}>
                  {result.mode === "lbm"
                    ? t("results.modeBadgeLbm")
                    : t("results.modeBadgeStillman")}
                </span>
                <span className={styles.fieldMeta}>
                  {t("results.recreationalNote", {
                    recMin: result.targetBodyFat.recreationalMin,
                    recMax: result.targetBodyFat.recreationalMax,
                  })}
                </span>
              </div>

              {result.isAtOrBelowFloor ? (
                <div role="alert" className={styles.alertBanner}>
                  <span className={styles.alertTitle}>
                    {t("results.redsAlertTitle")}
                  </span>
                  <span className={styles.alertBody}>
                    {t("results.redsAlertBody")}
                  </span>
                </div>
              ) : null}

              <div className={styles.dualFocusGrid}>
                <div className={styles.primaryStatCard}>
                  <span className={styles.statLabel}>
                    {t("results.idealRangeLabel")}
                  </span>
                  <div className={styles.statValue}>
                    {(isMetric
                      ? result.targetMinKg
                      : result.targetMinLb
                    ).toFixed(1)}
                    –
                    {(isMetric
                      ? result.targetMaxKg
                      : result.targetMaxLb
                    ).toFixed(1)}
                    <span className={styles.statUnit}>{weightUnitLabel}</span>
                  </div>
                  <span className={styles.statSub}>
                    {t("results.idealRangeSub", {
                      mid: (isMetric
                        ? result.targetMidKg
                        : result.targetMidLb
                      ).toFixed(1),
                      unit: weightUnitLabel,
                      bfMin: result.targetBodyFat.min,
                      bfMax: result.targetBodyFat.max,
                    })}
                  </span>
                </div>

                <div className={styles.secondaryStatCard}>
                  <span className={styles.statLabel}>
                    {t("results.redsFloorLabel")}
                  </span>
                  <div className={styles.statValue}>
                    {(isMetric ? result.floorKg : result.floorLb).toFixed(1)}
                    <span className={styles.statUnit}>{weightUnitLabel}</span>
                  </div>
                  <span className={styles.statSub}>
                    {t("results.redsFloorSub", {
                      bmi: result.currentBmi.toFixed(1),
                    })}
                  </span>
                </div>
              </div>

              {spectrumModel ? (
                <div className={styles.spectrumBlock}>
                  <div className={styles.blockHeader}>
                    <span className={styles.blockTitle}>
                      {t("results.scaleTitle")}
                    </span>
                    <span
                      className={styles.statusPill}
                      data-tone={spectrumModel.activeZone.tone}
                    >
                      {spectrumModel.activeZone.label} ·{" "}
                      {spectrumModel.currentFormatted}
                    </span>
                  </div>
                  <div className={styles.telemetryZones}>
                    {spectrumModel.zones.map((zone, index) => {
                      const isActive = index === spectrumModel.activeIndex;
                      const fillPct = isActive
                        ? spectrumModel.activeFillPct
                        : 0;
                      return (
                        <div
                          key={zone.id}
                          className={styles.telemetrySegment}
                          data-tone={zone.tone}
                          data-active={isActive ? "true" : undefined}
                          data-tinted-track={
                            zone.tintedTrack ? "true" : undefined
                          }
                        >
                          <div
                            className={styles.telemetryTrack}
                            aria-hidden="true"
                          >
                            {fillPct > 0 ? (
                              <div
                                className={styles.telemetryFill}
                                style={{ inlineSize: `${fillPct}%` }}
                              />
                            ) : null}
                          </div>
                          <span className={styles.telemetryName}>
                            {zone.label}
                          </span>
                          <span className={styles.telemetryRange}>
                            {zone.threshold}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {result.wasClampedByFloor ? (
                    <span className={styles.spectrumClampedNote}>
                      {t("results.redsClampedNote")}
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className={styles.microGrid}>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.leanMassLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {result.leanMassKg != null && result.leanMassLb != null
                      ? `${(isMetric ? result.leanMassKg : result.leanMassLb).toFixed(1)} ${weightUnitLabel}`
                      : "—"}
                  </span>
                  {result.leanMassKg == null ? (
                    <span className={styles.microSub}>
                      {t("results.leanMassUnknown")}
                    </span>
                  ) : null}
                </div>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.deltaLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {result.isAtOrBelowFloor || result.deltaToMidKg <= 0
                      ? t("results.deltaAtFloor")
                      : t("results.deltaAbove", {
                          delta: (isMetric
                            ? result.deltaToMidKg
                            : result.deltaToMidLb
                          ).toFixed(1),
                          unit: weightUnitLabel,
                        })}
                  </span>
                </div>
              </div>

              {result.isWithinRange ? (
                <div className={styles.infoBanner}>
                  <span className={styles.infoNote}>
                    {t("results.withinRangeNote")}
                  </span>
                </div>
              ) : null}

              {result.paceImpact ? (
                <div className={styles.infoBanner}>
                  <span className={styles.infoLabel}>
                    {t("results.paceImpactTitle")}
                  </span>
                  <span className={styles.infoValue}>
                    {t("results.projectedFinishLabel", {
                      distance: t(`distances.${result.paceImpact.distanceId}`),
                    })}
                    : {formatRaceClock(result.paceImpact.projectedFinishSec)} (
                    {t("results.projectedFinishDelta", {
                      saved: formatDeltaDuration(
                        result.paceImpact.totalSecSaved,
                      ),
                    })}
                    )
                  </span>
                  <span className={styles.infoNote}>
                    {t("results.paceImpactSub", {
                      mid: (isMetric
                        ? result.targetMidKg
                        : result.targetMidLb
                      ).toFixed(1),
                      unit: weightUnitLabel,
                      loss: (isMetric
                        ? result.paceImpact.effectiveLossKg
                        : result.paceImpact.effectiveLossLb
                      ).toFixed(1),
                      capNote: result.paceImpact.wasCappedByEightPercent
                        ? t("results.paceCapTag")
                        : "",
                    })}{" "}
                    ·{" "}
                    {isMetric
                      ? t("results.paceGainMetric", {
                          secKm: result.paceImpact.secPerKmGain.toFixed(1),
                        })
                      : t("results.paceGainImperial", {
                          secMi: result.paceImpact.secPerMileGain.toFixed(1),
                        })}{" "}
                    (
                    {t("results.projectedPacePair", {
                      current: formatPaceClock(
                        isMetric
                          ? result.paceImpact.currentPaceSecPerKm
                          : result.paceImpact.currentPaceSecPerMile,
                      ),
                      projected: formatPaceClock(
                        isMetric
                          ? result.paceImpact.projectedPaceSecPerKm
                          : result.paceImpact.projectedPaceSecPerMile,
                      ),
                      paceUnit: isMetric
                        ? t("results.paceUnitKm")
                        : t("results.paceUnitMi"),
                    })}
                    )
                  </span>
                </div>
              ) : result.isAtOrBelowFloor ? (
                <p className={styles.disclaimerNote}>
                  {t("results.paceUnavailableAtFloor")}
                </p>
              ) : null}

              <p className={styles.disclaimerNote}>
                {t("results.paceDisclaimer")}
              </p>

              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.primaryActionBtn}
                  onClick={handleCopySummary}
                >
                  {copyMode === "summary" ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <Copy className="size-4" aria-hidden="true" />
                  )}
                  <span>{t("results.copySummary")}</span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryActionBtn}
                  onClick={handleCopyLink}
                >
                  {copyMode === "link" ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <Link2 className="size-4" aria-hidden="true" />
                  )}
                  <span>{t("results.copyLink")}</span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryActionBtn}
                  onClick={handleReset}
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>{t("results.reset")}</span>
                </button>
                {statusMessage ? (
                  <span role="status" className={styles.actionStatus}>
                    {statusMessage}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <p className={styles.emptyState}>{t("errors.fixInputs")}</p>
          )}
        </section>
      </section>

      <section id="body-fat-ranges" className={styles.section}>
        <h2 className={styles.sectionTitle}>{t("referenceTable.title")}</h2>
        <p className={styles.sectionLead}>{t("referenceTable.lead")}</p>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby={refTableCaptionId}
          className={styles.tableWrapper}
        >
          <table className={styles.table}>
            <caption id={refTableCaptionId} className={styles.srCaption}>
              {t("referenceTable.caption")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("referenceTable.colGroup")}</th>
                <th scope="col">{t("referenceTable.colCompetitive")}</th>
                <th scope="col">{t("referenceTable.colRecreational")}</th>
                <th scope="col">{t("referenceTable.colNotes")}</th>
              </tr>
            </thead>
            <tbody>
              {refRows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.group}</th>
                  <td className={styles.tableCellNoWrap}>{row.competitive}</td>
                  <td className={styles.tableCellNoWrap}>{row.recreational}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
