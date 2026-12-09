"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Download } from "lucide-react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import { Button } from "@/components/ui/button";
import { formatClock, type DistanceUnit } from "@/lib/running-pace";
import {
  buildMarathonTargetSplits,
  formatExactPace,
  getMarathonTargetMetrics,
  type MarathonPacingStrategy,
  type MarathonTargetConfig,
} from "@/lib/marathon-target-paces";
import styles from "../../pace-charts.module.css";

export function MarathonTargetClient({
  config,
}: {
  config: MarathonTargetConfig;
}) {
  const [unit, setUnit] = useState<DistanceUnit>("mi");
  const [strategy, setStrategy] = useState<MarathonPacingStrategy>("even");

  const negativeTotalSec =
    config.negativeTargetSeconds ?? config.targetSeconds;
  const activeTotalSec =
    strategy === "buffer"
      ? config.bufferSeconds
      : strategy === "negative"
        ? negativeTotalSec
        : config.targetSeconds;
  const metrics = useMemo(
    () => getMarathonTargetMetrics(activeTotalSec),
    [activeTotalSec],
  );
  const rows = useMemo(
    () => buildMarathonTargetSplits(config, unit, strategy),
    [config, unit, strategy],
  );

  const strategyLabel =
    strategy === "even"
      ? "Even split"
      : strategy === "negative"
        ? `Negative split (${formatClock(config.negativeFirstHalfSec)} / ${formatClock(negativeTotalSec - config.negativeFirstHalfSec)})`
        : `Buffer preset (${formatClock(config.bufferSeconds)})`;

  const avgPaceLabel =
    unit === "mi"
      ? `${metrics.exactPacePerMile} min/mile`
      : `${metrics.exactPacePerKm} min/km`;

  const bandLabels = {
    downloadPng: "Download Pace Band PNG",
    printBand: "Print Wristband",
    bandTitle: `${config.shortLabel} (${metrics.finishClock})`,
    checkpoint: unit === "mi" ? "Mile" : "KM",
    split: "Split",
    elapsed: "Elapsed",
    finish: "Finish",
    cutLine: "Cut along dashed line",
  };

  return (
    <>
      <section className={styles.section} aria-label="Target pace summary">
        <dl className={styles.quickAnswer}>
          <div>
            <dt>Average pace · per mile</dt>
            <dd>
              {metrics.roundedPacePerMile} /mi{" "}
              <span>({metrics.exactPacePerMile})</span>
            </dd>
          </div>
          <div>
            <dt>Average pace · per km</dt>
            <dd>
              {metrics.roundedPacePerKm} /km{" "}
              <span>({metrics.exactPacePerKm})</span>
            </dd>
          </div>
          <div>
            <dt>Speed &amp; halfway · VDOT</dt>
            <dd>
              {metrics.halfwayClock}{" "}
              <span>
                · {metrics.speedMph} mph / {metrics.speedKph} km/h · VDOT{" "}
                {config.vdotApprox}
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-4 rounded-surface border border-border bg-secondary/50 p-4 text-sm leading-6 text-foreground">
          <p className="font-semibold">{config.roundingNoteTitle}</p>
          <p className="mt-1 text-muted-foreground">
            {config.roundingNoteBody}
          </p>
        </div>
      </section>

      <section id="splits" className={styles.section}>
        <h2 className={styles.sectionTitle}>
          {config.shortLabel} Split Chart (Even vs. Negative Split)
        </h2>
        <p className={styles.sectionLead}>
          Switch between miles (1–26.22) and kilometers (1–42.20), or compare
          even pacing against a negative split and a{" "}
          {formatClock(config.bufferSeconds)} GPS buffer.
        </p>

        <div className={styles.toolbar}>
          <ToolChoiceGroup
            label="Split unit"
            value={unit}
            onValueChange={(next) => setUnit(next as DistanceUnit)}
            options={[
              { value: "mi", label: "Miles (1–26.2)" },
              { value: "km", label: "Kilometers (1–42.2)" },
            ]}
          />
          <ToolChoiceGroup
            label="Pacing strategy"
            value={strategy}
            onValueChange={(next) =>
              setStrategy(next as MarathonPacingStrategy)
            }
            presentation="chips"
            options={[
              {
                value: "even",
                label: `Even (${formatClock(config.targetSeconds)})`,
              },
              {
                value: "negative",
                label: `Negative (${formatClock(config.negativeFirstHalfSec)} / ${formatClock(negativeTotalSec - config.negativeFirstHalfSec)})`,
              },
              {
                value: "buffer",
                label: `GPS Buffer (${formatClock(config.bufferSeconds)})`,
              },
            ]}
          />
        </div>

        <div
          className={styles.tableWrap}
          role="region"
          tabIndex={0}
          aria-label={`${config.shortLabel} ${unit === "mi" ? "mile" : "kilometer"} split chart`}
        >
          <table className={styles.table}>
            <caption className="sr-only">
              {config.shortLabel} {strategyLabel} splits by{" "}
              {unit === "mi" ? "mile" : "kilometer"}
            </caption>
            <thead>
              <tr>
                <th scope="col">{unit === "mi" ? "Mile" : "Kilometer"}</th>
                <th scope="col">Segment Pace</th>
                <th scope="col">Segment Time</th>
                <th scope="col">Cumulative Elapsed</th>
                <th scope="col">Checkpoint</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const prevKm = index === 0 ? 0 : rows[index - 1].distanceKm;
                const segKm = row.distanceKm - prevKm;
                const segPaceSec =
                  unit === "mi"
                    ? row.splitSec / (segKm / 1.609344)
                    : row.splitSec / segKm;
                return (
                  <tr
                    key={row.label}
                    className={
                      row.checkpointTag ? styles.highlightRow : undefined
                    }
                  >
                    <th scope="row">{row.label}</th>
                    <td>
                      {formatExactPace(segPaceSec)} /{unit}
                    </td>
                    <td>{formatClock(row.displaySplitSec)}</td>
                    <td>{formatClock(row.displayElapsedSec)}</td>
                    <td>
                      {row.checkpointTag ? (
                        <span className={styles.rowBadge}>
                          {row.checkpointTag}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section id="pace-band" className={styles.section}>
        <h2 className={styles.sectionTitle}>
          Printable {config.shortLabel} Pace Band (PNG &amp; PDF)
        </h2>
        <p className={styles.sectionLead}>
          Export a wrist-ready pace band matching your selected unit (
          {unit === "mi" ? "Miles" : "Kilometers"}) and strategy (
          {strategyLabel}) to wear on race day.
        </p>
        <div className={styles.pngCard}>
          <div className={styles.expandedHead}>
            <span className={styles.expandedMeta}>
              {config.shortLabel}: {metrics.finishClock} — {avgPaceLabel} ·{" "}
              {strategyLabel}
            </span>
            <PaceBandExporter
              raceLabel={config.shortLabel}
              finishTime={metrics.finishClock}
              avgPaceLabel={avgPaceLabel}
              strategyLabel={strategyLabel}
              rows={rows}
              fileSlug={`marathon-${config.slug}-${strategy}-${unit}`}
              labels={bandLabels}
            />
          </div>
        </div>
        <div className={`${styles.singleChart} mt-5`}>
          <figure className={styles.pngCard}>
            <Image
              src={config.quickChartPng}
              alt={`${config.shortLabel} pace chart showing 5K, 10K, halfway, 30K, 40K, and finish splits`}
              width={1200}
              height={800}
              unoptimized
              className={styles.pngImg}
            />
            <div className={styles.pngActions}>
              <figcaption className={styles.sectionLead}>
                {config.shortLabel} Checkpoint Card — Save to Phone or Share
                (PNG)
              </figcaption>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={
                  <a
                    href={config.quickChartPng}
                    download={`marathon-${config.slug}-pace-chart.png`}
                  />
                }
              >
                <Download className="size-4 shrink-0" aria-hidden />
                PNG
              </Button>
            </div>
          </figure>
        </div>
      </section>
    </>
  );
}
