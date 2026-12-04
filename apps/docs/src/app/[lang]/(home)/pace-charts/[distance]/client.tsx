"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import { ChevronDown, ChevronUp, Download, Printer } from "lucide-react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buildSplitChart,
  formatClock,
  formatPaceClock,
  formatSplitTable,
  secPerKmToPace,
  timePartsToSeconds,
  type DistanceUnit,
} from "@/lib/running-pace";
import type { PaceChartRow, PaceChartSlug } from "@/lib/pace-charts";
import styles from "../pace-charts.module.css";

type UnitMode = "both" | "km" | "mi";

export function RacePaceChartClient({
  slug,
  raceTitle,
  distanceKm,
  splitHeaders,
  rows,
  pngMiles,
  pngKm,
  defaultCustomHours,
  defaultCustomMinutes,
}: {
  slug: PaceChartSlug;
  raceTitle: string;
  distanceKm: number;
  splitHeaders: readonly string[];
  rows: readonly PaceChartRow[];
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

  const splitUnit: DistanceUnit = unitMode === "mi" ? "mi" : "km";
  const showKm = unitMode === "both" || unitMode === "km";
  const showMi = unitMode === "both" || unitMode === "mi";
  const totalCols =
    1 + (showKm ? 1 : 0) + (showMi ? 1 : 0) + splitHeaders.length + 1;

  const customTimeSec = timePartsToSeconds({
    hours: Number(customHours || 0),
    minutes: Number(customMinutes || 0),
    seconds: Number(customSeconds || 0),
  });
  const customSecPerKm =
    customTimeSec != null ? customTimeSec / distanceKm : null;
  const customSplits =
    showCustomSplits && customSecPerKm != null
      ? buildSplitChart({
          distanceKm,
          paceSecPerKm: customSecPerKm,
          unit: splitUnit,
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

        <form
          className={styles.customGoalForm}
          onSubmit={(e) => {
            e.preventDefault();
            if (customTimeSec != null) setShowCustomSplits(true);
          }}
        >
          <span className={styles.customGoalLabel}>Custom goal:</span>
          <div className={styles.customGoalInputs}>
            <Input
              aria-label="Hours"
              inputMode="numeric"
              value={customHours}
              onChange={(e) => setCustomHours(e.target.value)}
              className={styles.clockInput}
              placeholder="h"
            />
            <span>:</span>
            <Input
              aria-label="Minutes"
              inputMode="numeric"
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              className={styles.clockInput}
              placeholder="mm"
            />
            <span>:</span>
            <Input
              aria-label="Seconds"
              inputMode="numeric"
              value={customSeconds}
              onChange={(e) => setCustomSeconds(e.target.value)}
              className={styles.clockInput}
              placeholder="ss"
            />
          </div>
          <Button type="submit" size="sm" variant="outline">
            Build splits
          </Button>
        </form>
      </div>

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
              strategyLabel="Even splits"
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

      <div className={styles.tableWrap} role="region" tabIndex={0}>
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
              <th scope="col">Splits & Band</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isOpen = expandedId === row.id;
              const rawSplits = isOpen
                ? buildSplitChart({
                    distanceKm,
                    paceSecPerKm: row.secPerKm,
                    unit: splitUnit,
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
                        <span>{row.finishTime}</span>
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
                    <td>
                      <button
                        type="button"
                        className={styles.expandBtn}
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedId(isOpen ? null : row.id)
                        }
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
                              strategyLabel="Even splits"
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
        <div className={styles.pngGrid}>
          {[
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
          ].map((item) => (
            <figure key={item.src} className={styles.pngCard}>
              <Image
                src={item.src}
                alt={item.label}
                width={1200}
                height={1020}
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
