"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Printer, Share2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { localePrefix } from "@/lib/locale-url";
import { trackToolEvent } from "@/lib/tool-analytics";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import {
  type DistanceUnit,
  type PaceCalculatorState,
  type PaceResult,
  type PaceUnit,
  type RacePreset,
  MAX_SPLIT_STRATEGY_PERCENT,
  MIN_SPLIT_STRATEGY_PERCENT,
  calculatePace,
  clampSplitStrategy,
  buildPaceMatrix,
  buildPaceCalculatorSearch,
  buildRacePredictorHref,
  buildSplitChart,
  buildVdotCalculatorHref,
  convertPaceParts,
  formatClock,
  formatDistance,
  formatPaceClock,
  formatSplitTable,
  paceToSpeed,
  raceDistanceKm,
  secPerKmToPace,
} from "@/lib/running-pace";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import styles from "./running-pace-calculator.module.css";

const RACE_PRESETS: RacePreset[] = ["5k", "10k", "half", "marathon"];
const PACE_MINUTE_OPTIONS = Array.from({ length: 17 }, (_, i) => i + 2); // 2..18 min
const PACE_SECOND_OPTIONS = Array.from({ length: 60 }, (_, i) => i); // 0..59 sec

type ActiveTab = "matrix" | "splits";

function PaceSelect({
  id,
  label,
  value,
  onValueChange,
  options,
}: {
  id?: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger id={id} aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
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
  initialInputs: PaceCalculatorState;
  lockDistance?: boolean;
  showSplitStrategy?: boolean;
  onResultChange?: (result: PaceResult | null) => void;
}) {
  const t = useTranslations("runningPaceCalculator.client");
  const locale = useLocale();
  const prefix = localePrefix(locale);
  const [state, setState] = useState<PaceCalculatorState>(() => ({
    ...initialInputs,
    solveFor: "time",
    paceMinutes: initialInputs.paceMinutes || "5",
    paceSeconds: initialInputs.paceSeconds || "00",
  }));
  const [activeTab, setActiveTab] = useState<ActiveTab>("matrix");
  const [shareCopied, setShareCopied] = useState(false);
  const [shareError, setShareError] = useState(false);
  const shareTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const matrixRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => clearTimeout(shareTimer.current), []);

  useEffect(() => {
    const nextSearch = buildPaceCalculatorSearch(window.location.search, state);
    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state]);

  useEffect(() => {
    trackToolEvent("tool_viewed", "running_pace_calculator", { lang });
  }, [lang]);

  useEffect(() => {
    if (window.location.hash === "#splits") {
      setActiveTab("splits");
    }
  }, []);

  const edit = (
    patch:
      | Partial<PaceCalculatorState>
      | ((current: PaceCalculatorState) => PaceCalculatorState),
  ) => {
    setShareCopied(false);
    setShareError(false);
    setState((current) => {
      const next =
        typeof patch === "function" ? patch(current) : { ...current, ...patch };
      return { ...next, solveFor: "time", example: false };
    });
  };

  const result = calculatePace(state);
  const matrix = result
    ? buildPaceMatrix(result.secPerKm, state.paceUnit, state.distanceUnit)
    : null;

  useEffect(() => {
    onResultChange?.(result);
  }, [
    onResultChange,
    result?.distanceKm,
    result?.secPerKm,
    result?.timeSec,
    result?.kind,
  ]);

  useEffect(() => {
    const region = matrixRef.current;
    const current = region?.querySelector<HTMLElement>("[data-current-pace]");
    if (!region || !current || region.scrollWidth <= region.clientWidth) return;
    region.scrollLeft =
      current.offsetLeft + current.offsetWidth / 2 - region.clientWidth / 2;
  }, [result?.secPerKm, state.paceUnit, activeTab]);

  const splitStrategy = clampSplitStrategy(state.splitStrategy);
  const chartDistanceKm =
    result == null
      ? null
      : state.chart === "custom"
        ? result.distanceKm
        : raceDistanceKm(state.chart);
  const chartRows =
    result == null || chartDistanceKm == null
      ? null
      : buildSplitChart({
          distanceKm: chartDistanceKm,
          paceSecPerKm: result.secPerKm,
          unit: state.distanceUnit,
          splitStrategyPercent: splitStrategy,
        });
  const displayRows = chartRows ? formatSplitTable(chartRows) : null;

  useInstantToolAnalytics(
    "running_pace_calculator",
    "calculate_running_pace",
    Boolean(result),
  );

  const paceLabel =
    state.paceUnit === "min_per_mi"
      ? t("units.minPerMile")
      : t("units.minPerKm");
  const speedFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const switchPaceUnit = (nextPaceUnit: PaceUnit) => {
    const nextDistanceUnit: DistanceUnit =
      nextPaceUnit === "min_per_mi" ? "mi" : "km";
    edit((current) => {
      if (current.paceUnit === nextPaceUnit) return current;
      const converted = convertPaceParts(
        {
          minutes: Number(current.paceMinutes || 5),
          seconds: Number(current.paceSeconds || 0),
        },
        current.paceUnit,
        nextPaceUnit,
      );
      if (!converted) {
        return {
          ...current,
          paceUnit: nextPaceUnit,
          distanceUnit: nextDistanceUnit,
        };
      }
      const roundedSec = Math.round(converted.seconds);
      const extraMin = roundedSec >= 60 ? 1 : 0;
      const finalMin = Math.min(18, Math.max(2, converted.minutes + extraMin));
      const finalSec = roundedSec >= 60 ? 0 : roundedSec;
      return {
        ...current,
        paceUnit: nextPaceUnit,
        distanceUnit: nextDistanceUnit,
        paceMinutes: String(finalMin),
        paceSeconds: String(finalSec).padStart(2, "0"),
      };
    });
  };

  const currentMinutesValue = String(
    Math.min(18, Math.max(2, Math.floor(Number(state.paceMinutes || 5)))),
  );
  const currentSecondsValue = String(
    Math.min(59, Math.max(0, Math.round(Number(state.paceSeconds || 0)))),
  );

  const minuteOptions = PACE_MINUTE_OPTIONS.map((m) => ({
    value: String(m),
    label: `${m} ${t("inputs.pace.minutes")}`,
  }));
  const secondOptions = PACE_SECOND_OPTIONS.map((s) => ({
    value: String(s),
    label: `${s} ${t("inputs.pace.seconds")}`,
  }));

  const onShare = async () => {
    if (!result) return;
    setShareError(false);
    const url = new URL(window.location.href);
    url.search = buildPaceCalculatorSearch(window.location.search, state, {
      full: true,
    });
    url.hash = activeTab === "splits" ? "splits" : "result";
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
      setShareCopied(true);
      clearTimeout(shareTimer.current);
      shareTimer.current = setTimeout(() => setShareCopied(false), 2000);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      trackToolEvent("tool_failed", "running_pace_calculator", {
        action: "copy_share_link",
        error_code: "clipboard_failed",
      });
      setShareCopied(false);
      setShareError(true);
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
    if (!key || key === "15k") return fallback;
    return t(`presets.${key}`);
  };

  return (
    <div className={styles.tool} data-pace-unit={state.distanceUnit}>
      {hero}
      <div className={styles.workbench}>
        <form
          id="calculator"
          className={styles.board}
          aria-labelledby="pace-input-title"
          onSubmit={(event) => {
            event.preventDefault();
            document.getElementById("result")?.scrollIntoView({
              behavior: "smooth",
              block: "start",
            });
          }}
        >
          <div className={styles.formTitleRow}>
            <h2 id="pace-input-title" className={styles.boardLabel}>
              {t("inputs.pace.label")}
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

          <Field className="gap-1.5">
            <FieldLabel htmlFor="pace-paceMinutes">
              {t("inputs.pace.minutes")}
            </FieldLabel>
            <PaceSelect
              id="pace-paceMinutes"
              label={t("inputs.pace.minutes")}
              value={currentMinutesValue}
              onValueChange={(value) => edit({ paceMinutes: value })}
              options={minuteOptions}
            />
          </Field>

          <Field className="gap-1.5">
            <FieldLabel htmlFor="pace-paceSeconds">
              {t("inputs.pace.seconds")}
            </FieldLabel>
            <PaceSelect
              id="pace-paceSeconds"
              label={t("inputs.pace.seconds")}
              value={currentSecondsValue}
              onValueChange={(value) =>
                edit({ paceSeconds: value.padStart(2, "0") })
              }
              options={secondOptions}
            />
          </Field>

          <Button type="submit" size="lg" className="w-full">
            {t("panel.calculate")}
          </Button>
        </form>

        <div id="result" className={styles.workspaceMain}>
          {result ? (
            <>
              <div className={styles.tableTopBar}>
                <div className={styles.tableTopHeading}>
                  <h2
                    id="pace-comparison-title"
                    className={styles.splitsTitle}
                  >
                    {activeTab === "matrix"
                      ? t("comparison.tabMatrix")
                      : t("chart.label")}
                  </h2>
                  <p className={styles.inlineMetrics} aria-live="polite">
                    <span>
                      {formatPaceClock(result.secPerKm)} {t("comparison.perKm")}
                    </span>
                    <span aria-hidden>·</span>
                    <span>
                      {formatPaceClock(
                        secPerKmToPace(result.secPerKm, "min_per_mi"),
                      )}{" "}
                      {t("comparison.perMile")}
                    </span>
                    <span aria-hidden>·</span>
                    <span>
                      {speedFormat.format(paceToSpeed(result.secPerKm, "km/h")!)}{" "}
                      {t("comparison.kmh")}
                    </span>
                    <span aria-hidden>·</span>
                    <span>
                      {speedFormat.format(paceToSpeed(result.secPerKm, "mph")!)}{" "}
                      {t("comparison.mph")}
                    </span>
                  </p>
                </div>

                <div className={styles.tableTopControls}>
                  <div className={styles.viewTabs} role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "matrix"}
                      className={styles.viewTab}
                      data-active={activeTab === "matrix" || undefined}
                      onClick={() => setActiveTab("matrix")}
                    >
                      {t("comparison.tabMatrix")}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "splits"}
                      className={styles.viewTab}
                      data-active={activeTab === "splits" || undefined}
                      onClick={() => setActiveTab("splits")}
                    >
                      {t("comparison.tabSplits")}
                    </button>
                  </div>
                </div>
              </div>

              {activeTab === "matrix" && matrix ? (
                <section
                  id="pace-comparison"
                  className={styles.matrixSection}
                  aria-labelledby="pace-comparison-title"
                >
                  <div
                    ref={matrixRef}
                    className={styles.matrixWrap}
                    role="region"
                    tabIndex={0}
                    aria-label={t("comparison.caption")}
                  >
                    <table className={`${styles.table} ${styles.matrixTable}`}>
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
                              row.isMilestone ? styles.milestoneRow : undefined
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
                </section>
              ) : (
                <section
                  id="splits"
                  className={styles.splits}
                  aria-labelledby="pace-comparison-title"
                >
                  <div className={styles.strategyBar}>
                    <div className={styles.strategyHeader}>
                      <div className={styles.strategyTitleGroup}>
                        <label
                          htmlFor="pace-split-strategy"
                          className={styles.strategyLabel}
                        >
                          {t("chart.strategy.label")}
                        </label>
                        <span className={styles.strategyBadge}>
                          {splitStrategy === 0
                            ? t("chart.strategy.even")
                            : splitStrategy < 0
                              ? t("chart.strategy.negative", {
                                  percent: Math.abs(splitStrategy),
                                })
                              : t("chart.strategy.positive", {
                                  percent: splitStrategy,
                                })}
                        </span>
                      </div>
                      <div className={styles.splitDistanceSelect}>
                        <PaceSelect
                          label={t("chart.distance")}
                          value={
                            state.chart === "custom" ? "half" : state.chart
                          }
                          onValueChange={(value) =>
                            edit({
                              chart: value as PaceCalculatorState["chart"],
                            })
                          }
                          options={RACE_PRESETS.map((key) => ({
                            value: key,
                            label: t(`presets.${key}`),
                          }))}
                        />
                      </div>
                    </div>
                    {showSplitStrategy ? (
                      <div className={styles.strategyControls}>
                        <input
                          id="pace-split-strategy"
                          type="range"
                          min={MIN_SPLIT_STRATEGY_PERCENT}
                          max={MAX_SPLIT_STRATEGY_PERCENT}
                          step={0.5}
                          value={splitStrategy}
                          onChange={(event) =>
                            edit({
                              splitStrategy: clampSplitStrategy(
                                Number(event.target.value),
                              ),
                            })
                          }
                          className={styles.strategyRange}
                          aria-label={t("chart.strategy.label")}
                        />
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
                      </div>
                    ) : null}
                    <div className={styles.strategyFooter}>
                      {showSplitStrategy ? (
                        <div className={styles.strategyPresets}>
                          {(
                            [
                              [-2, t("chart.strategy.presetNegative")],
                              [0, t("chart.strategy.presetEven")],
                              [2, t("chart.strategy.presetPositive")],
                            ] as const
                          ).map(([value, label]) => (
                            <button
                              key={value}
                              type="button"
                              className={styles.strategyPresetBtn}
                              data-active={splitStrategy === value || undefined}
                              onClick={() => edit({ splitStrategy: value })}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <PaceBandExporter
                        raceLabel={
                          state.chart === "custom"
                            ? formatDistance(
                                result.distanceKm,
                                state.distanceUnit,
                              )
                            : t(`presets.${state.chart}`)
                        }
                        finishTime={formatClock(
                          displayRows?.[displayRows.length - 1]
                            ?.displayElapsedSec ?? result.timeSec,
                        )}
                        avgPaceLabel={`${formatPaceClock(
                          secPerKmToPace(result.secPerKm, state.paceUnit),
                        )} ${paceLabel}`}
                        strategyLabel={
                          splitStrategy === 0
                            ? t("chart.strategy.even")
                            : splitStrategy < 0
                              ? t("chart.strategy.negative", {
                                  percent: Math.abs(splitStrategy),
                                })
                              : t("chart.strategy.positive", {
                                  percent: splitStrategy,
                                })
                        }
                        rows={displayRows}
                        fileSlug={state.chart}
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
                      <caption className="sr-only">{t("chart.caption")}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{t("chart.split")}</th>
                          <th scope="col">{t("chart.segment")}</th>
                          <th scope="col">{t("chart.elapsed")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayRows?.map((row) => (
                          <tr
                            key={`${row.label}-${row.distanceKm}`}
                            className={row.isFinish ? styles.finish : undefined}
                          >
                            <th scope="row">
                              {row.isFinish
                                ? `${t("chart.finish")} · ${formatDistance(row.distanceKm, state.distanceUnit)}`
                                : row.label}
                            </th>
                            <td>{formatClock(row.displaySplitSec)}</td>
                            <td>{formatClock(row.displayElapsedSec)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <div className={styles.workspaceFooterActions}>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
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
                    <a href={buildRacePredictorHref(prefix, state, result)} />
                  }
                >
                  {t("scorecard.predict")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onPrint}
                  disabled={!result}
                >
                  <Printer data-icon="inline-start" aria-hidden />
                  {t("scorecard.print")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void onShare()}
                  disabled={!result}
                >
                  <Share2 data-icon="inline-start" aria-hidden />
                  {shareCopied
                    ? t("scorecard.shareCopied")
                    : t("scorecard.share")}
                </Button>
              </div>
              {shareError ? (
                <FieldError id="pace-input-error" role={undefined}>
                  {t("scorecard.shareError")}
                </FieldError>
              ) : null}
            </>
          ) : (
            <div className={styles.emptyWorkspace}>
              <p>{t("scorecard.empty")}</p>
            </div>
          )}
        </div>
      </div>
      <div id="method" className={styles.methodSlot}>
        {method}
      </div>
    </div>
  );
}
