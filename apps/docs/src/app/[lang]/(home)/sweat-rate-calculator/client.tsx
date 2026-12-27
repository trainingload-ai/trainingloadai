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
  SWEAT_RATE_LIMITS,
  SWEAT_SODIUM_PRESETS,
  calculateSweatRate,
  convertSweatVolume,
  convertSweatWeight,
  createDefaultSweatRateState,
  getSweatSodiumPreset,
  parseBoundedDecimal,
  parseBoundedInt,
  parseSweatRateQuery,
  serializeSweatRateQuery,
  volumeToMl,
  weightToKg,
  type SweatRateQueryState,
  type SweatSodiumPresetId,
  type SweatUnitSystem,
} from "@/lib/sweat-rate";
import styles from "@/components/calculators/race-physiology-tool.module.css";

type DehydrationRefRow = {
  id: string;
  pct: string;
  status: string;
  action: string;
};

const GAUGE_TIERS = [
  { id: "optimal", tone: "sky", minPct: 0, maxPct: 1 },
  { id: "mild", tone: "emerald", minPct: 1, maxPct: 2 },
  { id: "decline", tone: "amber", minPct: 2, maxPct: 3 },
  { id: "high", tone: "coral", minPct: 3, maxPct: 4.5 },
] as const;

function getDehydrationTone(
  tier: "overhydrated" | "optimal" | "mild" | "decline" | "high",
): "sky" | "emerald" | "amber" | "coral" {
  switch (tier) {
    case "optimal":
      return "sky";
    case "mild":
      return "emerald";
    case "decline":
      return "amber";
    case "high":
    case "overhydrated":
      return "coral";
  }
}

function formatInt(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function SweatRateCalculatorClient() {
  const t = useTranslations("sweatRateCalculator.client");

  const preWeightId = useId();
  const postWeightId = useId();
  const hoursId = useId();
  const minutesId = useId();
  const fluidId = useId();
  const urineId = useId();
  const refCaptionId = useId();

  const [state, setState] = useState<SweatRateQueryState>(() =>
    createDefaultSweatRateState(),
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
      setState(parseSweatRateQuery(search));
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeSweatRateQuery(state);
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

  const isMetric = state.unitSystem === "metric";
  const weightUnitLabel = isMetric ? t("units.kg") : t("units.lb");
  const volumeUnitLabel = isMetric ? t("units.ml") : t("units.oz");

  const parsedPre = useMemo(
    () =>
      parseBoundedDecimal(
        state.preWeightText,
        isMetric ? SWEAT_RATE_LIMITS.weightKg : SWEAT_RATE_LIMITS.weightLb,
      ),
    [state.preWeightText, isMetric],
  );

  const parsedPost = useMemo(
    () =>
      parseBoundedDecimal(
        state.postWeightText,
        isMetric ? SWEAT_RATE_LIMITS.weightKg : SWEAT_RATE_LIMITS.weightLb,
      ),
    [state.postWeightText, isMetric],
  );

  const parsedHours = useMemo(
    () => parseBoundedInt(state.hoursText, SWEAT_RATE_LIMITS.hours),
    [state.hoursText],
  );

  const parsedMinutes = useMemo(
    () => parseBoundedInt(state.minutesText, SWEAT_RATE_LIMITS.minutes),
    [state.minutesText],
  );

  const totalDurationMinutes = useMemo(() => {
    if (!parsedHours.ok || !parsedMinutes.ok) return null;
    const total = parsedHours.value * 60 + parsedMinutes.value;
    if (
      total < SWEAT_RATE_LIMITS.totalDurationMinutes.min ||
      total > SWEAT_RATE_LIMITS.totalDurationMinutes.max
    ) {
      return null;
    }
    return total;
  }, [parsedHours, parsedMinutes]);

  const parsedFluid = useMemo(
    () =>
      parseBoundedDecimal(
        state.fluidIntakeText,
        isMetric ? SWEAT_RATE_LIMITS.fluidMl : SWEAT_RATE_LIMITS.fluidOz,
      ),
    [state.fluidIntakeText, isMetric],
  );

  const parsedUrine = useMemo(() => {
    if (!state.urineOutputText.trim()) return { ok: true as const, value: 0 };
    return parseBoundedDecimal(
      state.urineOutputText,
      isMetric ? SWEAT_RATE_LIMITS.urineMl : SWEAT_RATE_LIMITS.urineOz,
    );
  }, [state.urineOutputText, isMetric]);

  const preError = parsedPre.ok
    ? null
    : isMetric
      ? t("errors.preWeightKg")
      : t("errors.preWeightLb");
  const postError = parsedPost.ok
    ? null
    : isMetric
      ? t("errors.postWeightKg")
      : t("errors.postWeightLb");
  const durationError = totalDurationMinutes != null ? null : t("errors.duration");
  const fluidError = parsedFluid.ok
    ? null
    : isMetric
      ? t("errors.fluidMl")
      : t("errors.fluidOz");
  const urineError = parsedUrine.ok
    ? null
    : isMetric
      ? t("errors.urineMl")
      : t("errors.urineOz");

  const result = useMemo(() => {
    if (
      !parsedPre.ok ||
      !parsedPost.ok ||
      totalDurationMinutes == null ||
      !parsedFluid.ok ||
      !parsedUrine.ok
    ) {
      return null;
    }
    const sodiumSpec = getSweatSodiumPreset(state.sodiumPreset);
    return calculateSweatRate({
      preWeightKg: weightToKg(parsedPre.value, state.unitSystem),
      postWeightKg: weightToKg(parsedPost.value, state.unitSystem),
      durationMinutes: totalDurationMinutes,
      fluidIntakeMl: volumeToMl(parsedFluid.value, state.unitSystem),
      urineOutputMl: volumeToMl(parsedUrine.value, state.unitSystem),
      sodiumConcentrationMgL: sodiumSpec.mgPerLiter,
    });
  }, [
    parsedPre,
    parsedPost,
    totalDurationMinutes,
    parsedFluid,
    parsedUrine,
    state.unitSystem,
    state.sodiumPreset,
  ]);

  function handleUnitChange(nextUnit: SweatUnitSystem) {
    if (nextUnit === state.unitSystem) return;
    const preNum = Number(state.preWeightText.trim());
    const postNum = Number(state.postWeightText.trim());
    const fluidNum = Number(state.fluidIntakeText.trim());
    const urineNum = Number(state.urineOutputText.trim());

    setState((prev) => ({
      ...prev,
      unitSystem: nextUnit,
      preWeightText:
        Number.isFinite(preNum) && preNum > 0
          ? String(convertSweatWeight(preNum, prev.unitSystem, nextUnit))
          : prev.preWeightText,
      postWeightText:
        Number.isFinite(postNum) && postNum > 0
          ? String(convertSweatWeight(postNum, prev.unitSystem, nextUnit))
          : prev.postWeightText,
      fluidIntakeText:
        Number.isFinite(fluidNum) && fluidNum >= 0
          ? String(convertSweatVolume(fluidNum, prev.unitSystem, nextUnit))
          : prev.fluidIntakeText,
      urineOutputText:
        Number.isFinite(urineNum) && urineNum >= 0
          ? String(convertSweatVolume(urineNum, prev.unitSystem, nextUnit))
          : prev.urineOutputText,
    }));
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
    const summary = t("results.summaryTemplate", {
      lHr: result.sweatRateLPerHr.toFixed(2),
      ozHr: result.sweatRateOzPerHr.toFixed(1),
      dehydration: result.dehydrationPct.toFixed(2),
      tier: t(`results.tiers.${result.dehydrationTier}.label`),
      fluidMin: formatInt(result.targetFluidMinMlHr),
      fluidMax: formatInt(result.targetFluidMaxMlHr),
      per20Min: formatInt(result.per20MinMinMl),
      per20Max: formatInt(result.per20MinMaxMl),
      naLoss: formatInt(result.sodiumLossMgHr),
      naMin: formatInt(result.targetSodiumMinMgHr),
      naMax: formatInt(result.targetSodiumMaxMgHr),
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
      const shareUrl = `${window.location.origin}${window.location.pathname}${serializeSweatRateQuery(state)}`;
      await navigator.clipboard.writeText(shareUrl);
      flashStatus("link", t("results.copiedLink"));
    } catch {
      flashStatus("err", t("results.copyFailed"));
    }
  }

  function handleReset() {
    setState(createDefaultSweatRateState());
    setCopyMode("idle");
    setStatusMessage("");
  }

  const refRows = (t.raw("referenceTable.rows") as DehydrationRefRow[]) ?? [];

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
                  onClick={() => handleUnitChange(unit)}
                >
                  {t(`units.${unit}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <div className={styles.twoColFields}>
            <div className={styles.field}>
              <label htmlFor={preWeightId} className={styles.fieldLabel}>
                <span>{t("fields.preWeightLabel")}</span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id={preWeightId}
                  name="preWeight"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={state.preWeightText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      preWeightText: event.target.value,
                    }))
                  }
                  aria-invalid={preError ? "true" : undefined}
                  aria-describedby={
                    preError ? `${preWeightId}-error` : undefined
                  }
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {weightUnitLabel}
                </span>
              </div>
              {preError ? (
                <p
                  id={`${preWeightId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {preError}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor={postWeightId} className={styles.fieldLabel}>
                <span>{t("fields.postWeightLabel")}</span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id={postWeightId}
                  name="postWeight"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={state.postWeightText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      postWeightText: event.target.value,
                    }))
                  }
                  aria-invalid={postError ? "true" : undefined}
                  aria-describedby={
                    postError ? `${postWeightId}-error` : undefined
                  }
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {weightUnitLabel}
                </span>
              </div>
              {postError ? (
                <p
                  id={`${postWeightId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {postError}
                </p>
              ) : null}
            </div>
          </div>

          <div className={styles.field}>
            <label htmlFor={hoursId} className={styles.fieldLabel}>
              <span>{t("fields.durationLabel")}</span>
            </label>
            <div className={styles.splitInputRow}>
              <div className={styles.inputWrap}>
                <input
                  id={hoursId}
                  name="durationHours"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={t("fields.hoursAria")}
                  value={state.hoursText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      hoursText: event.target.value,
                    }))
                  }
                  aria-invalid={durationError ? "true" : undefined}
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {t("units.hr")}
                </span>
              </div>
              <div className={styles.inputWrap}>
                <input
                  id={minutesId}
                  name="durationMinutes"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={t("fields.minutesAria")}
                  value={state.minutesText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      minutesText: event.target.value,
                    }))
                  }
                  aria-invalid={durationError ? "true" : undefined}
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {t("units.min")}
                </span>
              </div>
            </div>
            {durationError ? (
              <p role="alert" className={styles.fieldError}>
                {durationError}
              </p>
            ) : null}
          </div>

          <div className={styles.twoColFields}>
            <div className={styles.field}>
              <label htmlFor={fluidId} className={styles.fieldLabel}>
                <span>{t("fields.fluidIntakeLabel")}</span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id={fluidId}
                  name="fluidIntake"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={state.fluidIntakeText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      fluidIntakeText: event.target.value,
                    }))
                  }
                  aria-invalid={fluidError ? "true" : undefined}
                  aria-describedby={fluidError ? `${fluidId}-error` : undefined}
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {volumeUnitLabel}
                </span>
              </div>
              {fluidError ? (
                <p
                  id={`${fluidId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {fluidError}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor={urineId} className={styles.fieldLabel}>
                <span>{t("fields.urineOutputLabel")}</span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id={urineId}
                  name="urineOutput"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={state.urineOutputText}
                  onChange={(event) =>
                    setState((prev) => ({
                      ...prev,
                      urineOutputText: event.target.value,
                    }))
                  }
                  aria-invalid={urineError ? "true" : undefined}
                  aria-describedby={
                    urineError
                      ? `${urineId}-error ${urineId}-hint`
                      : `${urineId}-hint`
                  }
                  className={`${styles.input} ${styles.inputWithSuffix}`}
                />
                <span className={styles.inputSuffix} aria-hidden="true">
                  {volumeUnitLabel}
                </span>
              </div>
              <p id={`${urineId}-hint`} className={styles.fieldHint}>
                {isMetric
                  ? t("fields.urineHintMetric")
                  : t("fields.urineHintImperial")}
              </p>
              {urineError ? (
                <p
                  id={`${urineId}-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {urineError}
                </p>
              ) : null}
            </div>
          </div>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t("fields.sodiumLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("fields.sodiumLabel")}
              className={styles.choiceGridTwo}
            >
              {SWEAT_SODIUM_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={state.sodiumPreset === preset.id}
                  className={styles.choiceTile}
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      sodiumPreset: preset.id as SweatSodiumPresetId,
                    }))
                  }
                >
                  <span className={styles.choiceTitle}>
                    {t(`sodiumPresets.${preset.id}.title`)}
                  </span>
                  <span className={styles.choiceMeta}>
                    {t(`sodiumPresets.${preset.id}.meta`)}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
        </form>

        <section
          className={styles.resultPanel}
          aria-label={t("resultsAria")}
          aria-live="polite"
        >
          {result ? (
            <>
              {result.isOverHydrated ? (
                <div role="alert" className={styles.alertBanner}>
                  <span className={styles.alertTitle}>
                    {t("results.overHydratedTitle")}
                  </span>
                  <span className={styles.alertBody}>
                    {t("results.overHydratedBody")}
                  </span>
                </div>
              ) : null}

              <div className={styles.dualFocusGrid}>
                <div className={styles.primaryStatCard}>
                  <span className={styles.statLabel}>
                    {t("results.sweatRateLabel")}
                  </span>
                  <div className={styles.statValue}>
                    {isMetric
                      ? result.sweatRateLPerHr.toFixed(2)
                      : result.sweatRateOzPerHr.toFixed(1)}
                    <span className={styles.statUnit}>
                      {isMetric
                        ? t("results.sweatRateUnitMetric")
                        : t("results.sweatRateUnitImperial")}
                    </span>
                  </div>
                  <span className={styles.statSub}>
                    {isMetric
                      ? t("results.sweatRateSubMetric", {
                          ozHr: result.sweatRateOzPerHr.toFixed(1),
                          totalL: result.totalSweatLossL.toFixed(2),
                        })
                      : t("results.sweatRateSubImperial", {
                          lHr: result.sweatRateLPerHr.toFixed(2),
                          totalOz: result.totalSweatLossOz.toFixed(1),
                        })}
                  </span>
                </div>

                <div className={styles.secondaryStatCard}>
                  <span className={styles.statLabel}>
                    {t("results.dehydrationLabel")}
                  </span>
                  <div className={styles.statValue}>
                    {result.dehydrationPct.toFixed(2)}
                    <span className={styles.statUnit}>%</span>
                  </div>
                  <span className={styles.statSub}>
                    {isMetric
                      ? t("results.dehydrationSubMetric", {
                          lossKg: result.bodyMassLossKg.toFixed(2),
                        })
                      : t("results.dehydrationSubImperial", {
                          lossLb: result.bodyMassLossLb.toFixed(2),
                        })}
                  </span>
                </div>
              </div>

              <div className={styles.gaugeBlock}>
                <div className={styles.blockHeader}>
                  <span className={styles.blockTitle}>
                    {t("results.gaugeTitle")}
                  </span>
                  <span
                    className={styles.statusPill}
                    data-tone={getDehydrationTone(result.dehydrationTier)}
                  >
                    {t(`results.tiers.${result.dehydrationTier}.shortLabel`)} ·{" "}
                    {result.dehydrationPct.toFixed(2)}%
                  </span>
                </div>
                <div className={styles.telemetryZones}>
                  {GAUGE_TIERS.map((tier, index) => {
                    const activeTierIndex = GAUGE_TIERS.findIndex(
                      (item) => item.id === result.dehydrationTier,
                    );
                    const isActive = index === activeTierIndex;
                    const isPassed =
                      activeTierIndex > -1 && index < activeTierIndex;
                    const span = Math.max(0.5, tier.maxPct - tier.minPct);
                    const fillPct = isPassed
                      ? 100
                      : isActive
                        ? Math.max(
                            18,
                            Math.min(
                              100,
                              Math.round(
                                ((result.dehydrationPct - tier.minPct) / span) *
                                  100,
                              ),
                            ),
                          )
                        : 0;
                    return (
                      <div
                        key={tier.id}
                        className={styles.telemetrySegment}
                        data-tone={tier.tone}
                        data-active={isActive ? "true" : undefined}
                        data-passed={isPassed ? "true" : undefined}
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
                        <span className={styles.telemetryRange}>
                          {t(`results.tiers.${tier.id}.range`)}
                        </span>
                        <span className={styles.telemetryName}>
                          {t(`results.tiers.${tier.id}.shortLabel`)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={styles.microGrid}>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.fluidTargetLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {isMetric
                      ? t("results.fluidTargetMetric", {
                          min: formatInt(result.targetFluidMinMlHr),
                          max: formatInt(result.targetFluidMaxMlHr),
                        })
                      : t("results.fluidTargetImperial", {
                          min: result.targetFluidMinOzHr.toFixed(1),
                          max: result.targetFluidMaxOzHr.toFixed(1),
                        })}
                  </span>
                  {result.hitsGastricCap ? (
                    <span className={styles.microSub}>
                      {t("results.gastricCapNotice")}
                    </span>
                  ) : null}
                </div>

                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.per20MinLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {isMetric
                      ? t("results.per20MinMetric", {
                          min: formatInt(result.per20MinMinMl),
                          max: formatInt(result.per20MinMaxMl),
                        })
                      : t("results.per20MinImperial", {
                          min: result.per20MinMinOz.toFixed(1),
                          max: result.per20MinMaxOz.toFixed(1),
                        })}
                  </span>
                  <span className={styles.microSub}>
                    {isMetric
                      ? t("results.per20MinSubMetric", {
                          minOz: result.per20MinMinOz.toFixed(1),
                          maxOz: result.per20MinMaxOz.toFixed(1),
                        })
                      : t("results.per20MinSubImperial", {
                          minMl: formatInt(result.per20MinMinMl),
                          maxMl: formatInt(result.per20MinMaxMl),
                        })}
                  </span>
                </div>
              </div>

              <div className={styles.microGrid}>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.sodiumLossLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {t("results.sodiumLossValue", {
                      loss: formatInt(result.sodiumLossMgHr),
                    })}
                  </span>
                  <span className={styles.microSub}>
                    {t("results.sodiumLossSub", {
                      conc: formatInt(result.sodiumConcentrationMgL),
                    })}
                  </span>
                </div>

                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.sodiumTargetLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {t("results.sodiumTargetValue", {
                      min: formatInt(result.targetSodiumMinMgHr),
                      max: formatInt(result.targetSodiumMaxMgHr),
                    })}
                  </span>
                  <span className={styles.microSub}>
                    {t("results.sodiumTargetSub")}
                  </span>
                </div>
              </div>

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

      <section id="dehydration-tiers" className={styles.section}>
        <h2 className={styles.sectionTitle}>{t("referenceTable.title")}</h2>
        <p className={styles.sectionLead}>{t("referenceTable.lead")}</p>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby={refCaptionId}
          className={styles.tableWrapper}
        >
          <table className={styles.table}>
            <caption id={refCaptionId} className={styles.srCaption}>
              {t("referenceTable.caption")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("referenceTable.colTier")}</th>
                <th scope="col">{t("referenceTable.colStatus")}</th>
                <th scope="col">{t("referenceTable.colAction")}</th>
              </tr>
            </thead>
            <tbody>
              {refRows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className={styles.tableCellNoWrap}>
                    {row.pct}
                  </th>
                  <td className={styles.tableCellNoWrap}>{row.status}</td>
                  <td>{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
