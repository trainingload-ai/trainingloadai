"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, ChevronUp, Download, Printer } from "lucide-react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  KM_PER_MILE,
  isValidPaceSecPerKm,
  buildSplitChart,
  formatClock,
  formatPaceClock,
  formatSplitTable,
  secPerKmToPace,
  timePartsToSeconds,
  type DistanceUnit,
} from "@/lib/running-pace";
import type { PaceChartRow, PaceChartSlug } from "@/lib/pace-charts";
import {
  isEnglishOnlyIndexedPath,
  isLocaleAllowedForPath,
  withLocalePath,
} from "@/lib/locale-url";
import { getTargetPageHrefForParentRow } from "@/lib/race-target-paces";
import styles from "../pace-charts.module.css";

type UnitMode = "both" | "km" | "mi";

export function RacePaceChartClient({
  lang = "en",
  slug,
  raceTitle,
  distanceKm,
  splitHeaders,
  rows,
  pngQuick,
  pngMiles,
  pngKm,
  defaultCustomHours,
  defaultCustomMinutes,
}: {
  lang?: string;
  slug: PaceChartSlug;
  raceTitle: string;
  distanceKm: number;
  splitHeaders: readonly string[];
  rows: readonly PaceChartRow[];
  pngQuick: string;
  pngMiles: string;
  pngKm: string;
  defaultCustomHours: string;
  defaultCustomMinutes: string;
}) {
  const [unitMode, setUnitMode] = useState<UnitMode>("both");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [customHours, setCustomHours] = useState(defaultCustomHours);
  const [customMinutes, setCustomMinutes] = useState(defaultCustomMinutes);
  const [customSeconds, setCustomSeconds] = useState("00");
  const [showCustomSplits, setShowCustomSplits] = useState(false);
  const [showGoalError, setShowGoalError] = useState(false);
  const [splitStrategy, setSplitStrategy] = useState("0");
  const is15k = slug === "15k";
  const is10Miles = slug === "10-miles";
  const isExtendedChart = is15k || is10Miles;
  const strategyPercent = isExtendedChart ? Number(splitStrategy) : 0;
  const strategyLabel =
    strategyPercent === 0 ? "Even splits" : "Negative split (2%)";

  const splitUnit: DistanceUnit =
    unitMode === "mi" || (unitMode === "both" && is10Miles) ? "mi" : "km";
  const showKm = unitMode === "both" || unitMode === "km";
  const showMi = unitMode === "both" || unitMode === "mi";
  const totalCols =
    1 +
    (showKm ? 1 : 0) +
    (showMi ? 1 : 0) +
    splitHeaders.length +
    (isExtendedChart ? 1 : 0) +
    1;

  const customTimeSec = timePartsToSeconds({
    hours: Number(customHours || 0),
    minutes: Number(customMinutes || 0),
    seconds: Number(customSeconds || 0),
  });
  const customSecPerKm =
    customTimeSec != null &&
    (!isExtendedChart || isValidPaceSecPerKm(customTimeSec / distanceKm))
      ? customTimeSec / distanceKm
      : null;
  const customSplits =
    showCustomSplits && customSecPerKm != null
      ? buildSplitChart({
          distanceKm,
          paceSecPerKm: customSecPerKm,
          unit: splitUnit,
          splitStrategyPercent: strategyPercent,
        })
      : null;
  const customDisplaySplits = customSplits
    ? formatSplitTable(customSplits)
    : null;

  const bandLabels = {
    downloadPng: "Download Pace Band PNG",
    printBand: "Print Wristband",
    bandTitle: `${raceTitle} Pace Band`,
    checkpoint: "Split",
    split: "Lap",
    elapsed: "Elapsed",
    finish: "Finish",
    cutLine: "Cut along dashed line",
  };

  return (
    <>
      <div className={styles.toolbar}>
        <ToolChoiceGroup
          value={unitMode}
          onValueChange={(next) => setUnitMode(next as UnitMode)}
          label="Pace unit"
          options={[
            { value: "both", label: "Miles & KM" },
            { value: "mi", label: "min/mile" },
            { value: "km", label: "min/km" },
          ]}
        />
        {isExtendedChart ? (
          <ToolChoiceGroup
            label="Pacing strategy"
            value={splitStrategy}
            onValueChange={setSplitStrategy}
            presentation="chips"
            options={[
              { value: "0", label: "Even" },
              { value: "-2", label: "Negative split" },
            ]}
          />
        ) : null}

        <form
          className={styles.customGoalForm}
          aria-label={`${raceTitle} goal time`}
          onSubmit={(e) => {
            e.preventDefault();
            if (customSecPerKm != null) setShowCustomSplits(true);
            else if (isExtendedChart) {
              setShowGoalError(true);
              e.currentTarget.querySelector<HTMLInputElement>("input")?.focus();
            }
          }}
        >
          <span className={styles.customGoalLabel}>Custom goal:</span>
          <div className={styles.customGoalInputs}>
            <Input
              aria-label="Hours"
              name="goal-hours"
              inputMode="numeric"
              value={customHours}
              onChange={(e) => {
                setShowGoalError(false);
                setCustomHours(e.target.value);
              }}
              aria-invalid={(isExtendedChart && showGoalError) || undefined}
              aria-describedby={
                isExtendedChart && showGoalError
                  ? "pace-chart-goal-error"
                  : undefined
              }
              className={styles.clockInput}
              placeholder="h"
            />
            <span>:</span>
            <Input
              aria-label="Minutes"
              name="goal-minutes"
              inputMode="numeric"
              value={customMinutes}
              onChange={(e) => {
                setShowGoalError(false);
                setCustomMinutes(e.target.value);
              }}
              aria-invalid={(isExtendedChart && showGoalError) || undefined}
              aria-describedby={
                isExtendedChart && showGoalError
                  ? "pace-chart-goal-error"
                  : undefined
              }
              className={styles.clockInput}
              placeholder="mm"
            />
            <span>:</span>
            <Input
              aria-label="Seconds"
              name="goal-seconds"
              inputMode="numeric"
              value={customSeconds}
              onChange={(e) => {
                setShowGoalError(false);
                setCustomSeconds(e.target.value);
              }}
              aria-invalid={(isExtendedChart && showGoalError) || undefined}
              aria-describedby={
                isExtendedChart && showGoalError
                  ? "pace-chart-goal-error"
                  : undefined
              }
              className={styles.clockInput}
              placeholder="ss"
            />
          </div>
          <Button type="submit" size="sm" variant="outline">
            Build splits
          </Button>
        </form>
      </div>
      {isExtendedChart && showGoalError ? (
        <p
          id="pace-chart-goal-error"
          className={styles.sectionLead}
          role="alert"
        >
          Enter a goal from {is10Miles ? "25:00 to 5:20:00" : "22:30 to 5:00:00"}. Use whole hours and
          minutes/seconds from 0 to 59.
        </p>
      ) : null}

      {isExtendedChart ? (
        <section className={styles.section} aria-labelledby="pace-chart-title">
          <dl className={styles.quickAnswer}>
            <div>
              <dt>{is10Miles ? "10-mile distance" : "15K distance"}</dt>
              <dd>
                {is10Miles ? (
                  <>
                    16.09 km <span>· 10.00 miles</span>
                  </>
                ) : (
                  <>
                    9.32 miles <span>· 15 km</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Goal pace</dt>
              <dd>
                {customSecPerKm
                  ? is10Miles
                    ? `${formatPaceClock(customSecPerKm * KM_PER_MILE)} /mile`
                    : `${formatPaceClock(customSecPerKm)} /km`
                  : "—"}
                <span>
                  {customSecPerKm
                    ? is10Miles
                      ? `${formatPaceClock(customSecPerKm)} /km`
                      : `${formatPaceClock(customSecPerKm * KM_PER_MILE)} /mile`
                    : ""}
                </span>
              </dd>
            </div>
            <div>
              <dt>
                {is10Miles
                  ? "Even 5-mile / 10K checkpoints"
                  : "Even 5K / 10K checkpoints"}
              </dt>
              <dd>
                {customSecPerKm
                  ? is10Miles
                    ? `${formatClock(customSecPerKm * 5 * KM_PER_MILE)} / ${formatClock(customSecPerKm * 10)}`
                    : `${formatClock(customSecPerKm * 5)} / ${formatClock(customSecPerKm * 10)}`
                  : "—"}
              </dd>
            </div>
          </dl>
          <h2 id="pace-chart-title" className={styles.sectionTitle}>
            {is10Miles
              ? "Complete 10-mile race pace chart (min/mile & min/km)"
              : "Complete 15K pace chart: minutes per mile & per km"}
          </h2>
          <p className={styles.sectionLead}>
            The reference table assumes an even pace. Build goal splits or
            expand a row for a {is10Miles ? "mile or kilometer" : "kilometer or mile"} breakdown. Negative split
            starts slightly slower and finishes faster while keeping the same
            finish time.
          </p>
        </section>
      ) : null}

      {showCustomSplits &&
      customTimeSec != null &&
      customSecPerKm != null &&
      customDisplaySplits ? (
        <section className={styles.pngCard} aria-live="polite">
          <div className={styles.expandedHead}>
            <span className={styles.expandedMeta}>
              Custom Goal: {formatClock(customTimeSec)} —{" "}
              {formatPaceClock(customSecPerKm)} /km ·{" "}
              {formatPaceClock(secPerKmToPace(customSecPerKm, "min_per_mi"))}{" "}
              /mi
            </span>
            <PaceBandExporter
              raceLabel={raceTitle}
              finishTime={formatClock(customTimeSec)}
              avgPaceLabel={`${formatPaceClock(
                secPerKmToPace(
                  customSecPerKm,
                  splitUnit === "mi" ? "min_per_mi" : "min_per_km",
                ),
              )} ${splitUnit === "mi" ? "min/mile" : "min/km"}`}
              strategyLabel={strategyLabel}
              rows={customDisplaySplits}
              fileSlug={`${slug}-custom`}
              labels={bandLabels}
            />
          </div>
          <div className={styles.splitGrid}>
            {customDisplaySplits.map((sp) => (
              <div
                key={`custom-${sp.label}`}
                className={`${styles.splitChip} ${
                  sp.isFinish ? styles.splitChipFinish : ""
                }`}
              >
                <span>{sp.isFinish ? "Finish" : sp.label}</span>
                <span>{formatClock(sp.displayElapsedSec)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div
        className={styles.tableWrap}
        role="region"
        tabIndex={0}
        aria-label={`${raceTitle} pace chart`}
      >
        <table className={styles.table}>
          <caption className="sr-only">
            {raceTitle} pace chart in min/mile and min/km
          </caption>
          <thead>
            <tr>
              <th scope="col">Finish Time</th>
              {showMi ? <th scope="col">Pace / Mile</th> : null}
              {showKm ? <th scope="col">Pace / KM</th> : null}
              {splitHeaders.map((h) => (
                <th scope="col" key={h}>
                  {h}
                </th>
              ))}
              {isExtendedChart ? <th scope="col">Speed · mph / km/h</th> : null}
              <th scope="col">Splits & Band</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isOpen = expandedId === row.id;
              const candidateTargetHref = getTargetPageHrefForParentRow(
                slug,
                row.timeSec,
              );
              const targetPageHref =
                candidateTargetHref &&
                (!isEnglishOnlyIndexedPath(candidateTargetHref) ||
                  lang === "en")
                  ? candidateTargetHref
                  : null;
              const rawSplits = isOpen
                ? buildSplitChart({
                    distanceKm,
                    paceSecPerKm: row.secPerKm,
                    unit: splitUnit,
                    splitStrategyPercent: strategyPercent,
                  })
                : null;
              const displaySplits = rawSplits
                ? formatSplitTable(rawSplits)
                : null;

              return (
                <Fragment key={row.id}>
                  <tr
                    className={
                      row.isHighlight ? styles.highlightRow : undefined
                    }
                  >
                    <th scope="row">
                      <span className={styles.finishCell}>
                        {targetPageHref ? (
                          <Link
                            href={targetPageHref}
                            className="underline decoration-border underline-offset-4 hover:decoration-foreground"
                          >
                            {row.finishTime}
                          </Link>
                        ) : (
                          <span>{row.finishTime}</span>
                        )}
                        {row.badge ? (
                          <span className={styles.rowBadge}>{row.badge}</span>
                        ) : null}
                      </span>
                    </th>
                    {showMi ? <td>{row.pacePerMile} /mi</td> : null}
                    {showKm ? <td>{row.pacePerKm} /km</td> : null}
                    {row.splits.map((s, idx) => (
                      <td key={`${row.id}-${splitHeaders[idx]}`}>{s}</td>
                    ))}
                    {isExtendedChart ? (
                      <td>
                        {(3600 / row.secPerKm / KM_PER_MILE).toFixed(2)} /{" "}
                        {(3600 / row.secPerKm).toFixed(2)}
                      </td>
                    ) : null}
                    <td>
                      <button
                        type="button"
                        className={styles.expandBtn}
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Hide" : "Show"} splits for ${row.finishTime}`}
                        onClick={() => setExpandedId(isOpen ? null : row.id)}
                      >
                        {isOpen ? (
                          <>
                            Hide
                            <ChevronUp className="size-3.5" aria-hidden />
                          </>
                        ) : (
                          <>
                            Splits
                            <ChevronDown className="size-3.5" aria-hidden />
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                  {isOpen && displaySplits ? (
                    <tr className={styles.expandedRow}>
                      <td colSpan={totalCols}>
                        <div className={styles.expandedPanel}>
                          <div className={styles.expandedHead}>
                            <span className={styles.expandedMeta}>
                              {row.finishTime} {raceTitle} — {row.pacePerMile}{" "}
                              /mi · {row.pacePerKm} /km
                            </span>
                            <PaceBandExporter
                              raceLabel={raceTitle}
                              finishTime={row.finishTime}
                              avgPaceLabel={
                                splitUnit === "mi"
                                  ? `${row.pacePerMile} min/mile`
                                  : `${row.pacePerKm} min/km`
                              }
                              strategyLabel={strategyLabel}
                              rows={displaySplits}
                              fileSlug={`${slug}-${row.finishTime.replace(/:/g, "-")}`}
                              labels={bandLabels}
                            />
                          </div>
                          <div className={styles.splitGrid}>
                            {displaySplits.map((sp) => (
                              <div
                                key={`${row.id}-${sp.label}`}
                                className={`${styles.splitChip} ${
                                  sp.isFinish ? styles.splitChipFinish : ""
                                }`}
                              >
                                <span>{sp.isFinish ? "Finish" : sp.label}</span>
                                <span>{formatClock(sp.displayElapsedSec)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <section id="printable-charts" className={styles.section}>
        <h2 className={styles.sectionTitle}>
          Printable {raceTitle} Pace Charts (PNG & PDF)
        </h2>
        <div className={`${styles.singleChart} mb-5`}>
          <figure className={styles.pngCard}>
            <Image
              src={pngQuick}
              alt={`${raceTitle} pace chart quick reference in min/mile and min/km`}
              width={1200}
              height={800}
              unoptimized
              className={styles.pngImg}
            />
            <div className={styles.pngActions}>
              <figcaption className={styles.sectionLead}>
                {raceTitle} Pace Chart — Quick-Reference Milestone Card (Miles &amp; KM)
              </figcaption>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
                      href={pngQuick}
                      download={`${slug}-pace-chart-quick.png`}
                    />
                  }
                >
                  <Download className="size-4 shrink-0" aria-hidden />
                  PNG
                </Button>
              </div>
            </div>
          </figure>
        </div>
        <div className={isExtendedChart ? styles.singleChart : styles.pngGrid}>
          {(isExtendedChart
            ? [
                {
                  src: pngMiles,
                  label: is10Miles
                    ? "10 mile pace chart showing finish times from 50 minutes to 2 hours 30 minutes with min per mile, min per km, and 5-mile splits"
                    : "15K pace chart showing finish times from 45 minutes to 2 hours 15 minutes with minutes per mile, minutes per km, 5K and 10K splits",
                  file: is10Miles
                    ? "10-mile-pace-chart-miles-km.png"
                    : "15k-pace-chart-miles-km.png",
                },
              ]
            : [
                {
                  src: pngMiles,
                  label: `${raceTitle} Pace Chart — Miles (min/mile)`,
                  file: `${slug}-pace-chart-miles.png`,
                },
                {
                  src: pngKm,
                  label: `${raceTitle} Pace Chart — Kilometers (min/km)`,
                  file: `${slug}-pace-chart-km.png`,
                },
              ]
          ).map((item) => (
            <figure key={item.src} className={styles.pngCard}>
              <Image
                src={item.src}
                alt={item.label}
                width={1200}
                height={isExtendedChart ? 1500 : 1020}
                unoptimized
                loading="lazy"
                className={styles.pngImg}
              />
              <div className={styles.pngActions}>
                <figcaption className={styles.sectionLead}>
                  {item.label}
                </figcaption>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<a href={item.src} download={item.file} />}
                  >
                    <Download className="size-4 shrink-0" aria-hidden />
                    PNG
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => window.print()}
                  >
                    <Printer className="size-4 shrink-0" aria-hidden />
                    PDF
                  </Button>
                </div>
              </div>
            </figure>
          ))}
        </div>
      </section>
    </>
  );
}

export type JaMarathonOverviewRow = {
  id: string;
  timeSec: number;
  finishTime: string;
  secPerKm: number;
  pacePerKm: string;
  pacePerMile: string;
  split5k: string;
  split10k: string;
  splitHalf: string;
  split30k: string;
  split40k: string;
  badge?: string;
  isHighlight: boolean;
};

export type JaMarathonOverviewTableCopy = {
  sectionTitle: string;
  sectionLead: string;
  regionAria: string;
  caption: string;
  unitLabel: string;
  unitKm: string;
  unitBoth: string;
  unitMi: string;
  colGoal: string;
  colPaceKm: string;
  colPaceMi: string;
  col5k: string;
  col10k: string;
  colHalf: string;
  col30k: string;
  col40k: string;
  colAction: string;
  detailLinkLabel: string;
  showSplits: string;
  hideSplits: string;
  showSplitsAria: string;
  hideSplitsAria: string;
  finishLabel: string;
  expandedSummary: string;
  customGoalLabel: string;
  customHoursAria: string;
  customMinutesAria: string;
  customSecondsAria: string;
  customSubmit: string;
  customResultSummary: string;
  paceBand: {
    downloadPng: string;
    printBand: string;
    bandTitle: string;
    checkpoint: string;
    checkpointMi: string;
    split: string;
    elapsed: string;
    finish: string;
    cutLine: string;
    strategyEven: string;
  };
};

function interpolateOverview(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    key in values ? values[key] : `{${key}}`,
  );
}

export function JaMarathonPaceChartClient({
  distanceKm,
  rows,
  copy,
}: {
  distanceKm: number;
  rows: readonly JaMarathonOverviewRow[];
  copy: JaMarathonOverviewTableCopy;
}) {
  const [unitMode, setUnitMode] = useState<UnitMode>("km");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [customHours, setCustomHours] = useState("4");
  const [customMinutes, setCustomMinutes] = useState("00");
  const [customSeconds, setCustomSeconds] = useState("00");
  const [showCustomSplits, setShowCustomSplits] = useState(false);

  const showKm = unitMode === "km" || unitMode === "both";
  const showMi = unitMode === "mi" || unitMode === "both";
  const splitUnit: DistanceUnit = unitMode === "mi" ? "mi" : "km";
  const totalCols = 1 + (showKm ? 1 : 0) + (showMi ? 1 : 0) + 5 + 1;

  const customTimeSec = timePartsToSeconds({
    hours: Number(customHours || 0),
    minutes: Number(customMinutes || 0),
    seconds: Number(customSeconds || 0),
  });
  const customSecPerKm =
    customTimeSec != null && isValidPaceSecPerKm(customTimeSec / distanceKm)
      ? customTimeSec / distanceKm
      : null;
  const customSplits =
    showCustomSplits && customSecPerKm != null
      ? buildSplitChart({
          distanceKm,
          paceSecPerKm: customSecPerKm,
          unit: splitUnit,
          splitStrategyPercent: 0,
        })
      : null;
  const customDisplaySplits = customSplits
    ? formatSplitTable(customSplits)
    : null;

  const bandLabels = {
    downloadPng: copy.paceBand.downloadPng,
    printBand: copy.paceBand.printBand,
    bandTitle: copy.paceBand.bandTitle,
    checkpoint:
      splitUnit === "mi" ? copy.paceBand.checkpointMi : copy.paceBand.checkpoint,
    split: copy.paceBand.split,
    elapsed: copy.paceBand.elapsed,
    finish: copy.paceBand.finish,
    cutLine: copy.paceBand.cutLine,
  };

  return (
    <section
      id="marathon-pace-table"
      className={styles.section}
      aria-labelledby="ja-marathon-table-heading"
    >
      <div className="space-y-2">
        <h2 id="ja-marathon-table-heading" className={styles.sectionTitle}>
          {copy.sectionTitle}
        </h2>
        <p className={styles.sectionLead}>{copy.sectionLead}</p>
      </div>

      <div className={styles.jaControlBar}>
        <ToolChoiceGroup
          value={unitMode}
          onValueChange={(next) => setUnitMode(next as UnitMode)}
          label={copy.unitLabel}
          options={[
            { value: "km", label: copy.unitKm },
            { value: "both", label: copy.unitBoth },
            { value: "mi", label: copy.unitMi },
          ]}
        />

        <form
          className={styles.customGoalForm}
          aria-label={copy.customGoalLabel}
          onSubmit={(e) => {
            e.preventDefault();
            if (customSecPerKm != null) setShowCustomSplits(true);
          }}
        >
          <span className={styles.customGoalLabel}>{copy.customGoalLabel}</span>
          <div className={styles.customGoalInputs}>
            <Input
              aria-label={copy.customHoursAria}
              name="goal-hours"
              inputMode="numeric"
              value={customHours}
              onChange={(e) => setCustomHours(e.target.value)}
              className={styles.clockInput}
              placeholder="h"
            />
            <span aria-hidden="true">:</span>
            <Input
              aria-label={copy.customMinutesAria}
              name="goal-minutes"
              inputMode="numeric"
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              className={styles.clockInput}
              placeholder="mm"
            />
            <span aria-hidden="true">:</span>
            <Input
              aria-label={copy.customSecondsAria}
              name="goal-seconds"
              inputMode="numeric"
              value={customSeconds}
              onChange={(e) => setCustomSeconds(e.target.value)}
              className={styles.clockInput}
              placeholder="ss"
            />
          </div>
          <button type="submit" className={styles.jaPrimaryAction}>
            {copy.customSubmit}
          </button>
        </form>
      </div>

      {showCustomSplits &&
      customTimeSec != null &&
      customSecPerKm != null &&
      customDisplaySplits ? (
        <section className={styles.jaBandPanel} aria-live="polite">
          <div className="w-full space-y-3">
            <div className={styles.expandedHead}>
              <span className={styles.expandedMeta}>
                {interpolateOverview(copy.customResultSummary, {
                  finishTime: formatClock(customTimeSec),
                  paceKm: formatPaceClock(customSecPerKm),
                })}
              </span>
              <PaceBandExporter
                raceLabel="Marathon"
                finishTime={formatClock(customTimeSec)}
                avgPaceLabel={`${formatPaceClock(
                  secPerKmToPace(
                    customSecPerKm,
                    splitUnit === "mi" ? "min_per_mi" : "min_per_km",
                  ),
                )} ${splitUnit === "mi" ? "min/mi" : "min/km"}`}
                strategyLabel={copy.paceBand.strategyEven}
                rows={customDisplaySplits}
                fileSlug={`marathon-ja-custom-${formatClock(customTimeSec).replace(/:/g, "-")}`}
                labels={bandLabels}
              />
            </div>
            <div className={styles.splitGrid}>
              {customDisplaySplits.map((sp) => (
                <div
                  key={`ja-custom-${sp.label}`}
                  className={`${styles.splitChip} ${
                    sp.isFinish ? styles.splitChipFinish : ""
                  }`}
                >
                  <span>{sp.isFinish ? copy.finishLabel : sp.label}</span>
                  <span>{formatClock(sp.displayElapsedSec)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <div
        className={styles.jaTableWrap}
        role="region"
        tabIndex={0}
        aria-label={copy.regionAria}
      >
        <table className={styles.table}>
          <caption className="sr-only">{copy.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{copy.colGoal}</th>
              {showKm ? <th scope="col">{copy.colPaceKm}</th> : null}
              {showMi ? <th scope="col">{copy.colPaceMi}</th> : null}
              <th scope="col">{copy.col5k}</th>
              <th scope="col">{copy.col10k}</th>
              <th scope="col">{copy.colHalf}</th>
              <th scope="col">{copy.col30k}</th>
              <th scope="col">{copy.col40k}</th>
              <th scope="col">{copy.colAction}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isOpen = expandedId === row.id;
              const candidateHref = getTargetPageHrefForParentRow(
                "marathon",
                row.timeSec,
              );
              const jaDetailHref =
                candidateHref && isLocaleAllowedForPath("ja", candidateHref)
                  ? withLocalePath("ja", candidateHref)
                  : null;
              const rawSplits = isOpen
                ? buildSplitChart({
                    distanceKm,
                    paceSecPerKm: row.secPerKm,
                    unit: splitUnit,
                    splitStrategyPercent: 0,
                  })
                : null;
              const displaySplits = rawSplits
                ? formatSplitTable(rawSplits)
                : null;

              return (
                <Fragment key={row.id}>
                  <tr
                    className={
                      row.isHighlight ? styles.highlightRow : undefined
                    }
                  >
                    <th scope="row">
                      <span className={styles.finishCell}>
                        {jaDetailHref ? (
                          <Link
                            href={jaDetailHref}
                            className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
                          >
                            {row.finishTime}
                          </Link>
                        ) : (
                          <span>{row.finishTime}</span>
                        )}
                        {row.badge ? (
                          <span className={styles.rowBadge}>{row.badge}</span>
                        ) : null}
                      </span>
                    </th>
                    {showKm ? <td>{row.pacePerKm} /km</td> : null}
                    {showMi ? <td>{row.pacePerMile} /mi</td> : null}
                    <td>{row.split5k}</td>
                    <td>{row.split10k}</td>
                    <td>{row.splitHalf}</td>
                    <td>{row.split30k}</td>
                    <td>{row.split40k}</td>
                    <td>
                      <div className="inline-flex items-center gap-2">
                        {jaDetailHref ? (
                          <Link
                            href={jaDetailHref}
                            className="text-xs font-semibold underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
                          >
                            {copy.detailLinkLabel}
                          </Link>
                        ) : null}
                        <button
                          type="button"
                          className={styles.expandBtn}
                          aria-expanded={isOpen}
                          aria-label={interpolateOverview(
                            isOpen ? copy.hideSplitsAria : copy.showSplitsAria,
                            { finishTime: row.finishTime },
                          )}
                          onClick={() => setExpandedId(isOpen ? null : row.id)}
                        >
                          {isOpen ? (
                            <>
                              {copy.hideSplits}
                              <ChevronUp className="size-3.5" aria-hidden />
                            </>
                          ) : (
                            <>
                              {copy.showSplits}
                              <ChevronDown className="size-3.5" aria-hidden />
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {isOpen && displaySplits ? (
                    <tr className={styles.expandedRow}>
                      <td colSpan={totalCols}>
                        <div className={styles.expandedPanel}>
                          <div className={styles.expandedHead}>
                            <span className={styles.expandedMeta}>
                              {interpolateOverview(copy.expandedSummary, {
                                finishTime: row.finishTime,
                                paceKm: row.pacePerKm,
                              })}
                            </span>
                            <PaceBandExporter
                              raceLabel="Marathon"
                              finishTime={row.finishTime}
                              avgPaceLabel={
                                splitUnit === "mi"
                                  ? `${row.pacePerMile} min/mi`
                                  : `${row.pacePerKm} min/km`
                              }
                              strategyLabel={copy.paceBand.strategyEven}
                              rows={displaySplits}
                              fileSlug={`marathon-ja-${row.finishTime.replace(/:/g, "-")}`}
                              labels={bandLabels}
                            />
                          </div>
                          <div className={styles.splitGrid}>
                            {displaySplits.map((sp) => (
                              <div
                                key={`${row.id}-${sp.label}`}
                                className={`${styles.splitChip} ${
                                  sp.isFinish ? styles.splitChipFinish : ""
                                }`}
                              >
                                <span>
                                  {sp.isFinish ? copy.finishLabel : sp.label}
                                </span>
                                <span>{formatClock(sp.displayElapsedSec)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
