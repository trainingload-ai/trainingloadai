"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { ToolTabsList } from "@/components/ToolTabsList";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Check,
  Clipboard,
  Link2,
  Printer,
  SlidersHorizontal,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { localePrefix } from "@/lib/locale-url";
import { trackToolEvent } from "@/lib/tool-analytics";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import {
  type PaceCalculatorState,
  type PaceDistancePreset,
  type PaceResult,
  type PaceUnit,
  type SolveFor,
  type SplitStep,
  PACE_PRESET_DISTANCES_KM,
  RACE_DISTANCES_KM,
  buildPaceBandHref,
  buildPaceCalculatorSearch,
  buildPaceMatrix,
  buildRacePredictorHref,
  buildSplitChart,
  buildVdotCalculatorHref,
  calculatePace,
  changePaceSolveFor,
  changePaceUnit,
  clampSplitStrategy,
  formatClock,
  formatDistance,
  formatPaceClock,
  formatSplitTable,
  formatSplitsPlainText,
  kmToDistance,
  paceToSpeed,
  raceDistanceKm,
  secPerKmToPace,
  secondsToTimeParts,
  solvePaceSecPerKm,
  solveTimeSec,
} from "@/lib/running-pace";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import { hasPaceReferences } from "./reference-locales";
import { PaceReferenceTables } from "./reference-tables";
import {
  buildReferenceSearch,
  readGpsBuffer,
  type SharedPaceInputs,
} from "./share-inputs";
import referenceStyles from "./references.module.css";
import styles from "./running-pace-calculator.module.css";

const DISTANCE_PRESETS: readonly (PaceDistancePreset | "custom")[] = [
  "5k",
  "10k",
  "15k",
  "half",
  "marathon",
  "custom",
];

const EQUIVALENT_RACES = ["5k", "10k", "half", "marathon"] as const;

type ActiveTab = "splits" | "equivalents";

function sanitizeIntInput(raw: string, maxLen: number): string {
  return raw.replace(/\D/g, "").slice(0, maxLen);
}

function sanitizeDecimalInput(raw: string, maxLen: number): string {
  const normalized = raw.replace(",", ".").replace(/[^\d.]/g, "");
  const [head, ...rest] = normalized.split(".");
  if (rest.length === 0) return head.slice(0, maxLen);
  return `${head.slice(0, maxLen)}.${rest.join("").slice(0, 4)}`;
}

function formatEditableSeconds(raw: string, isFocused: boolean): string {
  if (isFocused || !raw) return raw;
  const dotIndex = raw.indexOf(".");
  if (dotIndex === -1) return raw;
  const frac = raw.slice(dotIndex + 1);
  if (frac.length <= 1) return raw;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return raw;
  const rounded = Number(parsed.toFixed(1));
  return rounded < 10 ? `0${rounded}` : String(rounded);
}

export function RunningPaceCalculatorClient({
  hero,
  method,
  lang,
  initialInputs,
  showSplitStrategy = true,
  onResultChange,
}: {
  hero?: ReactNode;
  method?: ReactNode;
  lang: string;
  initialInputs: SharedPaceInputs;
  lockDistance?: boolean;
  showSplitStrategy?: boolean;
  onResultChange?: (result: PaceResult | null) => void;
}) {
  const t = useTranslations("runningPaceCalculator.client");
  const references = hasPaceReferences(lang);
  const tRef = useTranslations(
    references ? "paceReferenceTables.client" : undefined,
  );
  const calculator = useRef<HTMLFormElement>(null);
  const edited = useRef(false);
  const locale = useLocale();
  const prefix = localePrefix(locale);

  const [state, setState] = useState<SharedPaceInputs>(() => initialInputs);
  const [activeTab, setActiveTab] = useState<ActiveTab>("splits");
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [splitsFeedback, setSplitsFeedback] = useState<
    "idle" | "copied" | "error"
  >("idle");
  const [shareFeedback, setShareFeedback] = useState<
    "idle" | "copied" | "error"
  >("idle");
  const [liveStatus, setLiveStatus] = useState("");
  const lastAnnouncement = useRef("");
  const splitsTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const shareTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const matrixRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      clearTimeout(splitsTimer.current);
      clearTimeout(shareTimer.current);
    };
  }, []);

  useEffect(() => {
    trackToolEvent("tool_viewed", "running_pace_calculator", { lang });
  }, [lang]);

  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === "#splits") {
        setActiveTab("splits");
      } else if (
        window.location.hash === "#equivalents" ||
        window.location.hash === "#pace-comparison"
      ) {
        setActiveTab("equivalents");
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => {
      window.removeEventListener("hashchange", syncHash);
    };
  }, []);

  const announce = (message: string) => {
    // Append a non-breaking space when repeating so VoiceOver re-announces.
    const next =
      message === lastAnnouncement.current ? `${message}\u00A0` : message;
    lastAnnouncement.current = next;
    setLiveStatus(next);
  };

  const edit = (
    patch:
      | Partial<SharedPaceInputs>
      | ((current: SharedPaceInputs) => SharedPaceInputs),
  ) => {
    edited.current = true;
    setShareFeedback("idle");
    setSplitsFeedback("idle");
    setState((current) => {
      const next =
        typeof patch === "function" ? patch(current) : { ...current, ...patch };
      const resetsGps =
        typeof patch !== "function" &&
        ("preset" in patch ||
          "hours" in patch ||
          "minutes" in patch ||
          "seconds" in patch ||
          "paceMinutes" in patch ||
          "paceSeconds" in patch ||
          "distanceText" in patch ||
          "solveFor" in patch);
      return {
        ...next,
        gps: resetsGps && !("gps" in (typeof patch === "function" ? {} : patch))
          ? undefined
          : next.gps,
        example: false,
      };
    });
  };

  const switchSolveFor = (nextMode: SolveFor) => {
    if (nextMode === state.solveFor) return;
    edit((current) => {
      const switched = changePaceSolveFor(current, nextMode);
      return {
        ...switched,
        gps: undefined,
      };
    });
  };

  const switchPaceUnit = (nextPaceUnit: PaceUnit) => {
    edit((current) => changePaceUnit(current, nextPaceUnit));
  };

  const selectDistancePreset = (nextPreset: PaceDistancePreset | "custom") => {
    edit((current) => {
      if (nextPreset === "custom") {
        const fallbackKm =
          current.preset !== "custom"
            ? PACE_PRESET_DISTANCES_KM[current.preset]
            : 10;
        const nextText =
          current.distanceText ||
          String(Number(kmToDistance(fallbackKm, current.distanceUnit).toFixed(4)));
        return {
          ...current,
          preset: "custom",
          chart: "custom",
          distanceText: nextText,
          gps: undefined,
        };
      }
      const km = PACE_PRESET_DISTANCES_KM[nextPreset];
      return {
        ...current,
        preset: nextPreset,
        chart: nextPreset,
        distanceText: String(
          Number(kmToDistance(km, current.distanceUnit).toFixed(4)),
        ),
        gps: undefined,
      };
    });
  };

  const applyReferenceRow = (
    secPerKm: number,
    preset: PaceCalculatorState["preset"],
    targetSec?: number,
  ) => {
    const pace = Number(secPerKm.toFixed(6));
    const time = targetSec == null ? null : secondsToTimeParts(targetSec);
    const distanceKm =
      preset === "custom" ? 10 : PACE_PRESET_DISTANCES_KM[preset];
    edit((current) => ({
      ...current,
      solveFor: time ? "pace" : "time",
      distanceUnit: "km",
      paceUnit: "min_per_km",
      splitStep: "1km",
      preset,
      chart: preset,
      distanceText: String(distanceKm),
      hours: time ? String(time.hours) : "",
      minutes: time ? String(time.minutes) : "",
      seconds: time ? String(time.seconds).padStart(2, "0") : "",
      paceMinutes: String(Math.floor(pace / 60)),
      paceSeconds: String(Number((pace % 60).toFixed(6))).padStart(2, "0"),
      gps: undefined,
    }));
  };

  const goal = useMemo(() => {
    if (
      references &&
      state.solveFor === "time" &&
      state.chart !== "custom" &&
      state.chart !== state.preset
    ) {
      return calculatePace({ ...state, preset: state.chart });
    }
    return calculatePace(state);
  }, [references, state]);

  const canBuffer =
    references &&
    goal != null &&
    solvePaceSecPerKm(goal.distanceKm, goal.timeSec - 60) != null;
  const buffer = canBuffer ? (state.gps ?? 0) : 0;

  const result = useMemo(() => {
    if (!goal || !buffer) return goal;
    const timeSec = goal.timeSec - buffer;
    return { ...goal, timeSec, secPerKm: timeSec / goal.distanceKm };
  }, [goal, buffer]);

  useEffect(() => {
    if (references && !edited.current) return;
    const nextSearch = references
      ? buildReferenceSearch(window.location.search, state, buffer)
      : buildPaceCalculatorSearch(window.location.search, state);
    if (nextSearch !== window.location.search) {
      const url = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", url);
    }
  }, [references, state, buffer]);

  useEffect(() => {
    onResultChange?.(result);
  }, [onResultChange, result]);

  useEffect(() => {
    const region = matrixRef.current;
    const current = region?.querySelector<HTMLElement>("[data-current-pace]");
    if (!region || !current || region.scrollWidth <= region.clientWidth) return;
    region.scrollLeft =
      current.offsetLeft + current.offsetWidth / 2 - region.clientWidth / 2;
  }, [result?.secPerKm, state.paceUnit, activeTab]);

  const splitStrategy = clampSplitStrategy(state.splitStrategy);
  const effectiveChartPreset =
    state.solveFor === "distance" ? "custom" : state.chart;
  const chartDistanceKm =
    result == null
      ? null
      : effectiveChartPreset === "custom"
        ? result.distanceKm
        : raceDistanceKm(effectiveChartPreset);
  const target =
    result && chartDistanceKm != null && Math.abs(chartDistanceKm - result.distanceKm) < 1e-6
      ? result
      : undefined;

  const chartRows = useMemo(
    () =>
      result == null || chartDistanceKm == null
        ? null
        : buildSplitChart({
            target,
            distanceKm: chartDistanceKm,
            paceSecPerKm: result.secPerKm,
            unit: state.distanceUnit,
            step: state.splitStep,
            splitStrategyPercent: splitStrategy,
          }),
    [result, chartDistanceKm, target, state.distanceUnit, state.splitStep, splitStrategy],
  );
  const displayRows = useMemo(
    () => (chartRows ? formatSplitTable(chartRows) : null),
    [chartRows],
  );

  const matrix = useMemo(
    () =>
      result
        ? buildPaceMatrix(
            result.secPerKm,
            state.paceUnit,
            state.distanceUnit,
            target,
          )
        : null,
    [result, state.paceUnit, state.distanceUnit, target],
  );

  useInstantToolAnalytics(
    "running_pace_calculator",
    "calculate_running_pace",
    Boolean(result),
  );

  const speedFormat = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale],
  );

  const paceUnitSuffix =
    state.paceUnit === "min_per_mi"
      ? t("units.minPerMile")
      : t("units.minPerKm");
  const splitPaceUnit: PaceUnit =
    state.splitStep === "1mi" ? "min_per_mi" : "min_per_km";
  const splitPaceSuffix =
    splitPaceUnit === "min_per_mi"
      ? t("comparison.perMile")
      : t("comparison.perKm");

  const activeRaceLabel =
    effectiveChartPreset === "custom"
      ? result
        ? formatDistance(result.distanceKm, state.distanceUnit)
        : t("presets.custom")
      : t(`presets.${effectiveChartPreset}`);

  const strategyLabelText =
    splitStrategy === 0
      ? t("chart.strategy.even")
      : splitStrategy < 0
        ? t("chart.strategy.negative", { percent: Math.abs(splitStrategy) })
        : t("chart.strategy.positive", { percent: splitStrategy });

  const paceBandHref = useMemo(() => {
    if (!result || chartDistanceKm == null) return "/pace-band-generator";
    const bandTimeSec =
      displayRows?.[displayRows.length - 1]?.displayElapsedSec ??
      result.secPerKm * chartDistanceKm;
    return buildPaceBandHref({
      preset: effectiveChartPreset,
      distanceKm: chartDistanceKm,
      timeSec: bandTimeSec,
      splitStep: state.splitStep,
      splitStrategy,
    });
  }, [
    result,
    chartDistanceKm,
    displayRows,
    effectiveChartPreset,
    state.splitStep,
    splitStrategy,
  ]);

  const copySplits = async () => {
    if (!result || !displayRows || displayRows.length === 0) return;
    const finishTime = formatClock(
      displayRows[displayRows.length - 1].displayElapsedSec,
    );
    const avgPace = `${formatPaceClock(
      secPerKmToPace(result.secPerKm, splitPaceUnit),
    )} ${splitPaceSuffix}`;
    const text = formatSplitsPlainText({
      heading: `${activeRaceLabel} · ${finishTime} (${avgPace} · ${strategyLabelText})`,
      columns: {
        checkpoint: t("chart.split"),
        pace: t("chart.pace"),
        split: t("chart.segment"),
        elapsed: t("chart.elapsed"),
      },
      finishLabel: t("chart.finish"),
      rows: displayRows,
      paceUnit: splitPaceUnit,
      paceUnitSuffix: splitPaceSuffix,
    });
    try {
      await navigator.clipboard.writeText(text);
      trackToolEvent("tool_result_copied", "running_pace_calculator", {
        action: "copy_splits_table",
      });
      setSplitsFeedback("copied");
      announce(t("scorecard.splitsCopied"));
      clearTimeout(splitsTimer.current);
      splitsTimer.current = setTimeout(() => setSplitsFeedback("idle"), 2400);
    } catch {
      trackToolEvent("tool_failed", "running_pace_calculator", {
        action: "copy_splits_table",
        error_code: "clipboard_failed",
      });
      setSplitsFeedback("error");
      announce(t("scorecard.copyError"));
    }
  };

  const onShare = async () => {
    if (!result) return;
    setShareFeedback("idle");
    const url = new URL(window.location.href);
    url.search = references
      ? buildReferenceSearch(window.location.search, state, buffer, true)
      : buildPaceCalculatorSearch(window.location.search, state, {
          full: true,
        });
    url.hash = activeTab === "splits" ? "splits" : "equivalents";
    const href = url.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    try {
      if (navigator.share) {
        await navigator.share({
          title: t("scorecard.title"),
          url: href,
        });
        trackToolEvent("tool_result_copied", "running_pace_calculator", {
          action: "share_result_card",
        });
        return;
      }
      await navigator.clipboard.writeText(href);
      trackToolEvent("tool_result_copied", "running_pace_calculator", {
        action: "copy_share_link",
      });
      setShareFeedback("copied");
      announce(t("scorecard.shareCopied"));
      clearTimeout(shareTimer.current);
      shareTimer.current = setTimeout(() => setShareFeedback("idle"), 2400);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      trackToolEvent("tool_failed", "running_pace_calculator", {
        action: "copy_share_link",
        error_code: "clipboard_failed",
      });
      setShareFeedback("error");
      announce(t("scorecard.shareError"));
    }
  };

  const onPrint = () => {
    if (!result) return;
    trackToolEvent("tool_result_copied", "running_pace_calculator", {
      action: "print_result_card",
    });
    window.print();
  };

  const milestoneLabel = (
    key: "5k" | "10k" | "15k" | "half" | "marathon" | undefined,
    fallback: string,
  ) => {
    if (!key) return fallback;
    return t(`presets.${key}`);
  };

  const heroReadout = useMemo(() => {
    if (!result) return null;
    if (state.solveFor === "pace") {
      return {
        eyebrow: t("scorecard.eyebrowPace"),
        value: formatPaceClock(secPerKmToPace(result.secPerKm, state.paceUnit)),
        unit: paceUnitSuffix,
        context: `${activeRaceLabel} · ${formatClock(result.timeSec)}`,
      };
    }
    if (state.solveFor === "time") {
      return {
        eyebrow: t("scorecard.eyebrowTime"),
        value: formatClock(result.timeSec),
        unit: "",
        context: `${activeRaceLabel} · ${formatPaceClock(secPerKmToPace(result.secPerKm, state.paceUnit))} ${paceUnitSuffix}`,
      };
    }
    return {
      eyebrow: t("scorecard.eyebrowDistance"),
      value: formatDistance(result.distanceKm, state.distanceUnit, 2),
      unit: "",
      context: `${formatClock(result.timeSec)} · ${formatPaceClock(secPerKmToPace(result.secPerKm, state.paceUnit))} ${paceUnitSuffix}`,
    };
  }, [result, state.solveFor, state.paceUnit, state.distanceUnit, paceUnitSuffix, activeRaceLabel, t]);

  const strategyRadioValue =
    splitStrategy === 0 || splitStrategy === -1.5 || splitStrategy === -3
      ? String(splitStrategy)
      : "";

  return (
    <div
      className={styles.tool}
      data-pace-unit={state.distanceUnit}
    >
      {hero}
      <div className={styles.workbench}>
        <form
          ref={calculator}
          tabIndex={references ? -1 : undefined}
          id="calculator"
          className={styles.board}
          aria-labelledby="pace-input-title"
          onSubmit={(event) => event.preventDefault()}
        >
          <div className={styles.formTitleRow}>
            <h2 id="pace-input-title" className={styles.boardLabel}>
              {t("inputs.solveFor.label")}
            </h2>
            <ToolChoiceGroup
              value={state.paceUnit}
              onValueChange={(next) => switchPaceUnit(next as PaceUnit)}
              label={t("units.systemLabel")}
              options={[
                { value: "min_per_km", label: t("units.minPerKm") },
                { value: "min_per_mi", label: t("units.minPerMile") },
              ]}
            />
          </div>

          <ToolChoiceGroup
            value={state.solveFor}
            onValueChange={(next) => switchSolveFor(next as SolveFor)}
            label={t("inputs.solveFor.label")}
            fullWidth
            options={[
              { value: "pace", label: t("inputs.solveFor.options.pace") },
              { value: "time", label: t("inputs.solveFor.options.time") },
              {
                value: "distance",
                label: t("inputs.solveFor.options.distance"),
              },
            ]}
          />

          {state.solveFor !== "distance" && (
            <div className={styles.inputGroup}>
              <span id="pace-preset-label" className={styles.groupLabel}>
                {t("inputs.preset.label")}
              </span>
              <div className={styles.presetPillsWrap}>
                <ToolChoiceGroup
                  value={state.preset}
                  onValueChange={(next) =>
                    selectDistancePreset(next as PaceDistancePreset | "custom")
                  }
                  label={t("inputs.preset.label")}
                  presentation="chips"
                  options={DISTANCE_PRESETS.map((key) => ({
                    value: key,
                    label: t(`presetsShort.${key}`),
                  }))}
                />
              </div>

              {state.preset === "custom" && (
                <Field className="gap-1.5">
                  <FieldLabel htmlFor="pace-distance">
                    {t("inputs.distance.label")} (
                    {state.distanceUnit === "mi"
                      ? t("units.mi")
                      : t("units.km")}
                    )
                  </FieldLabel>
                  <Input
                    id="pace-distance"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    className="tabular-nums"
                    placeholder={t("inputs.distance.placeholder")}
                    value={state.distanceText}
                    onChange={(event) =>
                      edit({
                        preset: "custom",
                        chart: "custom",
                        distanceText: sanitizeDecimalInput(
                          event.target.value,
                          6,
                        ),
                      })
                    }
                  />
                </Field>
              )}
            </div>
          )}

          {state.solveFor !== "time" && (
            <fieldset className={styles.inputFieldset}>
              <legend className={styles.groupLabel}>
                {t("inputs.time.label")}
              </legend>
              <div className={styles.clockFields}>
                <Field className="gap-1">
                  <FieldLabel htmlFor="pace-hours">
                    {t("inputs.time.hours")}
                  </FieldLabel>
                  <Input
                    id="pace-hours"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    className="tabular-nums"
                    placeholder="0"
                    value={state.hours}
                    onFocus={() => setFocusedField("hours")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(event) =>
                      edit({ hours: sanitizeIntInput(event.target.value, 2) })
                    }
                  />
                </Field>
                <Field className="gap-1">
                  <FieldLabel htmlFor="pace-minutes">
                    {t("inputs.time.minutes")}
                  </FieldLabel>
                  <Input
                    id="pace-minutes"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    className="tabular-nums"
                    placeholder="50"
                    value={state.minutes}
                    onFocus={() => setFocusedField("minutes")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(event) =>
                      edit({ minutes: sanitizeIntInput(event.target.value, 2) })
                    }
                  />
                </Field>
                <Field className="gap-1">
                  <FieldLabel htmlFor="pace-seconds">
                    {t("inputs.time.seconds")}
                  </FieldLabel>
                  <Input
                    id="pace-seconds"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="tabular-nums"
                    placeholder="00"
                    value={formatEditableSeconds(
                      state.seconds,
                      focusedField === "seconds",
                    )}
                    onFocus={() => setFocusedField("seconds")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(event) =>
                      edit({
                        seconds: sanitizeDecimalInput(event.target.value, 2),
                      })
                    }
                  />
                </Field>
              </div>
            </fieldset>
          )}

          {state.solveFor !== "pace" && (
            <fieldset className={styles.inputFieldset}>
              <legend className={styles.groupLabel}>
                {t("inputs.pace.label")} ({paceUnitSuffix})
              </legend>
              <div className={styles.paceFields}>
                <Field className="gap-1">
                  <FieldLabel htmlFor="pace-paceMinutes">
                    {t("inputs.pace.minutes")}
                  </FieldLabel>
                  <Input
                    id="pace-paceMinutes"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    className="tabular-nums"
                    placeholder="5"
                    value={state.paceMinutes}
                    onFocus={() => setFocusedField("paceMinutes")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(event) =>
                      edit({
                        paceMinutes: sanitizeIntInput(event.target.value, 2),
                      })
                    }
                  />
                </Field>
                <Field className="gap-1">
                  <FieldLabel htmlFor="pace-paceSeconds">
                    {t("inputs.pace.seconds")}
                  </FieldLabel>
                  <Input
                    id="pace-paceSeconds"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="tabular-nums"
                    placeholder="00"
                    value={formatEditableSeconds(
                      state.paceSeconds,
                      focusedField === "paceSeconds",
                    )}
                    onFocus={() => setFocusedField("paceSeconds")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(event) =>
                      edit({
                        paceSeconds: sanitizeDecimalInput(
                          event.target.value,
                          2,
                        ),
                      })
                    }
                  />
                </Field>
              </div>
            </fieldset>
          )}

          <p className={styles.panelNote}>
            {t(`panel.hints.${state.solveFor}`)}
          </p>
        </form>

        <div id="result" className={styles.workspaceMain}>
          {result && heroReadout ? (
            <>
              <section
                className={styles.heroResultCard}
                aria-label={t("scorecard.title")}
              >
                <div className={styles.heroResultTop}>
                  <div className={styles.heroPrimaryGroup} aria-live="polite">
                    <span className={styles.heroEyebrow}>
                      {heroReadout.eyebrow}
                    </span>
                    <div className={styles.heroFigure}>
                      <strong className={styles.heroNumber}>
                        {heroReadout.value}
                      </strong>
                      {heroReadout.unit ? (
                        <span className={styles.heroUnit}>
                          {heroReadout.unit}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className={styles.heroContextBadge}>
                    {heroReadout.context}
                  </span>
                </div>

                <dl
                  className={styles.conversionStrip}
                  aria-label={t("scorecard.units")}
                >
                  <div className={styles.conversionCell}>
                    <dt>{t("comparison.perKm")}</dt>
                    <dd>{formatPaceClock(result.secPerKm)}</dd>
                  </div>
                  <div className={styles.conversionCell}>
                    <dt>{t("comparison.perMile")}</dt>
                    <dd>
                      {formatPaceClock(
                        secPerKmToPace(result.secPerKm, "min_per_mi"),
                      )}
                    </dd>
                  </div>
                  <div className={styles.conversionCell}>
                    <dt>{t("comparison.kmh")}</dt>
                    <dd>
                      {speedFormat.format(
                        paceToSpeed(result.secPerKm, "km/h")!,
                      )}
                    </dd>
                  </div>
                  <div className={styles.conversionCell}>
                    <dt>{t("comparison.mph")}</dt>
                    <dd>
                      {speedFormat.format(paceToSpeed(result.secPerKm, "mph")!)}
                    </dd>
                  </div>
                </dl>

                <div className={styles.heroActionBar}>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    className={styles.heroPrimaryAction}
                    onClick={() => void copySplits()}
                    disabled={!displayRows || displayRows.length === 0}
                  >
                    {splitsFeedback === "copied" ? (
                      <Check data-icon="inline-start" aria-hidden />
                    ) : (
                      <Clipboard data-icon="inline-start" aria-hidden />
                    )}
                    {splitsFeedback === "copied"
                      ? t("scorecard.splitsCopied")
                      : t("scorecard.copySplits")}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className={styles.heroSecondaryAction}
                    onClick={onPrint}
                    disabled={!result}
                  >
                    <Printer data-icon="inline-start" aria-hidden />
                    {t("scorecard.printSplits")}
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    className={styles.heroSecondaryAction}
                    nativeButton={false}
                    render={<a href={paceBandHref} />}
                  >
                    <SlidersHorizontal data-icon="inline-start" aria-hidden />
                    {t("chart.band.customize")}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className={styles.heroSecondaryAction}
                    onClick={() => void onShare()}
                    disabled={!result}
                  >
                    {shareFeedback === "copied" ? (
                      <Check data-icon="inline-start" aria-hidden />
                    ) : (
                      <Link2 data-icon="inline-start" aria-hidden />
                    )}
                    {shareFeedback === "copied"
                      ? t("scorecard.shareCopied")
                      : t("scorecard.copyLink")}
                  </Button>
                </div>

                <span className="sr-only" role="status" aria-live="polite">
                  {liveStatus}
                </span>

                {shareFeedback === "error" || splitsFeedback === "error" ? (
                  <FieldError id="pace-input-error" role={undefined}>
                    {shareFeedback === "error"
                      ? t("scorecard.shareError")
                      : t("scorecard.copyError")}
                  </FieldError>
                ) : null}
              </section>

              <Tabs
                value={activeTab}
                onValueChange={(next) => setActiveTab(next as ActiveTab)}
                className={styles.resultsTabs}
              >
                <ToolTabsList
                  value={activeTab}
                  label={t("comparison.tabsLabel")}
                  options={[
                    { value: "splits", label: t("comparison.tabSplits") },
                    { value: "equivalents", label: t("comparison.tabMatrix") },
                  ]}
                />

                <TabsContent value="splits" className={styles.tabPanel}>
                  <section
                    id="splits"
                    className={styles.splits}
                    aria-label={t("chart.label")}
                  >
                    <div className={styles.strategyBar}>
                      <div className={styles.splitsToolbarRow}>
                        <div className={styles.controlCluster}>
                          <span className={styles.controlClusterLabel}>
                            {t("chart.step.label")}
                          </span>
                          <ToolChoiceGroup
                            value={state.splitStep}
                            onValueChange={(next) =>
                              edit({ splitStep: next as SplitStep })
                            }
                            label={t("chart.step.label")}
                            options={[
                              { value: "1km", label: t("chart.step.km1") },
                              { value: "5km", label: t("chart.step.km5") },
                              { value: "1mi", label: t("chart.step.mi1") },
                            ]}
                          />
                        </div>

                        {showSplitStrategy ? (
                          <div className={styles.controlCluster}>
                            <span className={styles.controlClusterLabel}>
                              {t("chart.strategy.label")}
                            </span>
                            <ToolChoiceGroup
                              value={strategyRadioValue}
                              onValueChange={(next) =>
                                edit({
                                  splitStrategy: clampSplitStrategy(
                                    Number(next),
                                  ),
                                })
                              }
                              label={t("chart.strategy.label")}
                              options={[
                                {
                                  value: "0",
                                  label: t("chart.strategy.presetEven"),
                                },
                                {
                                  value: "-1.5",
                                  label: t("chart.strategy.presetMildNegative"),
                                },
                                {
                                  value: "-3",
                                  label: t(
                                    "chart.strategy.presetStrongNegative",
                                  ),
                                },
                              ]}
                            />
                          </div>
                        ) : null}
                      </div>

                      {canBuffer && (
                        <div className={referenceStyles.buffer}>
                          <span>{tRef("gps")}</span>
                          <ToolChoiceGroup
                            label={tRef("gps")}
                            value={String(buffer)}
                            options={[0, 30, 60].map((seconds) => ({
                              value: String(seconds),
                              label: tRef("seconds", { seconds }),
                            }))}
                            onValueChange={(value) => {
                              edit({ gps: readGpsBuffer(value) });
                            }}
                          />
                          <p className={styles.strategySummary}>
                            {tRef("bufferNote")}
                          </p>
                        </div>
                      )}

                      <div className={styles.strategyFooter}>
                        <p className={styles.strategySummary}>
                          {splitStrategy === 0
                            ? t("chart.hint")
                            : splitStrategy < 0
                              ? t("chart.strategy.negativeSummary", {
                                  percent: Math.abs(splitStrategy),
                                })
                              : t("chart.strategy.positiveSummary", {
                                  percent: splitStrategy,
                                })}
                        </p>
                        <PaceBandExporter
                          raceLabel={activeRaceLabel}
                          finishTime={formatClock(
                            displayRows?.[displayRows.length - 1]
                              ?.displayElapsedSec ?? result.timeSec,
                          )}
                          avgPaceLabel={`${formatPaceClock(
                            secPerKmToPace(result.secPerKm, splitPaceUnit),
                          )} ${splitPaceSuffix}`}
                          strategyLabel={strategyLabelText}
                          rows={displayRows}
                          fileSlug={effectiveChartPreset}
                          labels={{
                            downloadPng: t("chart.band.downloadPng"),
                            printBand: t("chart.band.printBand"),
                            bandTitle: t("chart.band.title"),
                            checkpoint: t("chart.split"),
                            split: t("chart.segment"),
                            elapsed: t("chart.elapsed"),
                            finish: t("chart.finish"),
                            cutLine: t("chart.band.cutLine"),
                          }}
                        />
                      </div>
                    </div>

                    <div
                      className={styles.tableWrap}
                      role="region"
                      tabIndex={0}
                      aria-label={t("chart.caption")}
                    >
                      <table className={styles.table}>
                        <caption className="sr-only">
                          {t("chart.caption")}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">{t("chart.split")}</th>
                            <th scope="col">{t("chart.pace")}</th>
                            <th scope="col">{t("chart.segment")}</th>
                            <th scope="col">{t("chart.elapsed")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayRows?.map((row) => {
                            const segPaceSecPerKm =
                              row.segmentKm > 0
                                ? row.splitSec / row.segmentKm
                                : result.secPerKm;
                            return (
                              <tr
                                key={`${row.label}-${row.distanceKm}`}
                                className={
                                  row.isFinish ? styles.finish : undefined
                                }
                              >
                                <th scope="row">
                                  {row.isFinish
                                    ? `${t("chart.finish")} · ${row.label}`
                                    : row.label}
                                </th>
                                <td>
                                  {formatPaceClock(
                                    secPerKmToPace(
                                      segPaceSecPerKm,
                                      splitPaceUnit,
                                    ),
                                  )}{" "}
                                  <span className={styles.unitMuted}>
                                    {splitPaceSuffix}
                                  </span>
                                </td>
                                <td>{formatClock(row.displaySplitSec)}</td>
                                <td>{formatClock(row.displayElapsedSec)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </TabsContent>

                <TabsContent value="equivalents" className={styles.tabPanel}>
                  <section
                    id="pace-comparison"
                    className={styles.matrixSection}
                    aria-label={t("comparison.caption")}
                  >
                    <div className={styles.equivalentsCard}>
                      <div className={styles.equivalentsHeader}>
                        <h3 className={styles.equivalentsTitle}>
                          {t("scorecard.equivalentsHeading")}
                        </h3>
                        <a
                          rel="nofollow"
                          href={buildRacePredictorHref(prefix, state, result)}
                          className={styles.predictorInlineLink}
                        >
                          {t("scorecard.predict")} →
                        </a>
                      </div>
                      <dl className={styles.equivalentsGrid}>
                        {EQUIVALENT_RACES.map((key) => {
                          const sec = solveTimeSec(
                            RACE_DISTANCES_KM[key],
                            result.secPerKm,
                          );
                          return (
                            <div key={key} className={styles.equivalentCell}>
                              <dt>{t(`presets.${key}`)}</dt>
                              <dd>{sec != null ? formatClock(sec) : "—"}</dd>
                            </div>
                          );
                        })}
                      </dl>
                      <p className={styles.strategySummary}>
                        {t("comparison.note")}
                      </p>
                    </div>

                    {matrix ? (
                      <div
                        ref={matrixRef}
                        className={styles.matrixWrap}
                        role="region"
                        tabIndex={0}
                        aria-label={t("comparison.caption")}
                      >
                        <table
                          className={`${styles.table} ${styles.matrixTable}`}
                        >
                          <caption className="sr-only">
                            {t("comparison.caption")}
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">{t("comparison.race")}</th>
                              {matrix.columns.map((col) => (
                                <th
                                  scope="col"
                                  key={col.offset}
                                  data-current-pace={
                                    col.offset === 0 ? true : undefined
                                  }
                                  className={
                                    col.offset === 0
                                      ? styles.currentPace
                                      : undefined
                                  }
                                >
                                  {col.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {matrix.rows.map((row) => (
                              <tr
                                key={row.id}
                                className={
                                  row.isMilestone
                                    ? styles.milestoneRow
                                    : undefined
                                }
                              >
                                <th scope="row">
                                  {milestoneLabel(row.milestoneKey, row.label)}
                                </th>
                                {row.times.map((sec, idx) => {
                                  const col = matrix.columns[idx];
                                  return (
                                    <td
                                      key={`${row.id}-${col.offset}`}
                                      className={
                                        col.offset === 0
                                          ? styles.currentPace
                                          : undefined
                                      }
                                    >
                                      {formatClock(sec)}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </section>
                </TabsContent>
              </Tabs>

              <div className={styles.workspaceFooterActions}>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
                      rel="nofollow"
                      href={buildVdotCalculatorHref(
                        prefix,
                        result,
                        state.distanceUnit,
                      )}
                    />
                  }
                >
                  {t("scorecard.vdot")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
                      rel="nofollow"
                      href={buildRacePredictorHref(prefix, state, result)}
                    />
                  }
                >
                  {t("scorecard.predict")}
                </Button>
              </div>
            </>
          ) : (
            <div className={styles.emptyWorkspace}>
              <p>{t("invalid")}</p>
            </div>
          )}
        </div>
      </div>

      {references && (
        <PaceReferenceTables
          distanceKm={result?.distanceKm}
          secPerKm={
            state.paceUnit === "min_per_km" ? result?.secPerKm : undefined
          }
          onSelect={(pace, goalRow) => {
            const preset = goalRow
              ? goalRow.distanceKm === RACE_DISTANCES_KM.marathon
                ? "marathon"
                : "half"
              : state.chart;
            applyReferenceRow(pace, preset, goalRow?.targetSec);
            setActiveTab("splits");
            calculator.current?.focus({ preventScroll: true });
            calculator.current?.scrollIntoView({
              behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")
                .matches
                ? "instant"
                : "smooth",
              block: "start",
            });
          }}
        />
      )}
      <div id="method" className={styles.methodSlot}>
        {method}
      </div>
    </div>
  );
}
