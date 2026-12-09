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
  getMarathonTargetHalfwaySeconds,
  getMarathonTargetMetrics,
  getMarathonTargetTotalSeconds,
  type MarathonPacingStrategy,
  type MarathonSplitCheckpointKey,
  type MarathonTargetConfig,
} from "@/lib/marathon-target-paces";
import styles from "../../pace-charts.module.css";

export type MarathonTargetClientTargetCopy = {
  shortLabel: string;
  roundingNoteTitle: string;
  roundingNoteBody: string;
};

export type MarathonTargetClientUi = {
  summary: {
    regionAriaLabel: string;
    avgPaceMile: string;
    avgPaceKm: string;
    speedHalfwayVdot: string;
    unitPerMile: string;
    unitPerKm: string;
    speedMph: string;
    speedKph: string;
    vdotLabel: string;
  };
  splits: {
    title: string;
    lead: string;
    unitLabel: string;
    unitMiles: string;
    unitKm: string;
    strategyLabel: string;
    strategyEven: string;
    strategyNegative: string;
    strategyBuffer: string;
    tableAriaLabel: string;
    tableCaption: string;
    unitSingularMile: string;
    unitSingularKm: string;
    colMile: string;
    colKm: string;
    colSegmentPace: string;
    colSegmentTime: string;
    colCumulativeElapsed: string;
    colCheckpoint: string;
    emptyCheckpoint: string;
    rowMilePrefix: string;
    rowKmSuffix: string;
    rowFinishMi: string;
    rowFinishKm: string;
    checkpoints: Record<MarathonSplitCheckpointKey, string>;
  };
  paceBand: {
    title: string;
    lead: string;
    unitPluralMiles: string;
    unitPluralKm: string;
    strategyEven: string;
    strategyNegative: string;
    strategyBuffer: string;
    avgPaceMile: string;
    avgPaceKm: string;
    downloadPng: string;
    printBand: string;
    bandTitle: string;
    checkpointMile: string;
    checkpointKm: string;
    split: string;
    elapsed: string;
    finish: string;
    cutLine: string;
    cardAlt: string;
    cardCaption: string;
    pngButton: string;
  };
};

function interpolate(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(
    /\{([a-zA-Z0-9_]+)\}/g,
    (_, key: string) => values[key] ?? `{${key}}`,
  );
}

export function MarathonTargetClient({
  config,
  targetCopy,
  ui,
}: {
  config: MarathonTargetConfig;
  targetCopy: MarathonTargetClientTargetCopy;
  ui: MarathonTargetClientUi;
}) {
  const [unit, setUnit] = useState<DistanceUnit>("mi");
  const [strategy, setStrategy] = useState<MarathonPacingStrategy>("even");

  const negativeTotalSec = getMarathonTargetTotalSeconds(config, "negative");
  const activeTotalSec = getMarathonTargetTotalSeconds(config, strategy);
  const metrics = useMemo(
    () => getMarathonTargetMetrics(activeTotalSec),
    [activeTotalSec],
  );
  const halfwayDisplayClock = formatClock(
    getMarathonTargetHalfwaySeconds(config, strategy),
  );
  const splitRowLabels = useMemo(
    () => ({
      mileLabel: (mile: number) => `${ui.splits.rowMilePrefix} ${mile}`,
      kmLabel: (km: number) => `${km} ${ui.splits.rowKmSuffix}`,
      finishMiLabel: ui.splits.rowFinishMi,
      finishKmLabel: ui.splits.rowFinishKm,
    }),
    [
      ui.splits.rowFinishKm,
      ui.splits.rowFinishMi,
      ui.splits.rowKmSuffix,
      ui.splits.rowMilePrefix,
    ],
  );
  const rows = useMemo(
    () => buildMarathonTargetSplits(config, unit, strategy, splitRowLabels),
    [config, unit, strategy, splitRowLabels],
  );

  const firstHalfClock = formatClock(config.negativeFirstHalfSec);
  const secondHalfClock = formatClock(
    negativeTotalSec - config.negativeFirstHalfSec,
  );
  const bufferClock = formatClock(config.bufferSeconds);
  const evenFinishClock = formatClock(config.targetSeconds);
  const vdotDisplay = `~${config.vdotApprox.toFixed(1)}`;

  const strategyLabel =
    strategy === "even"
      ? ui.paceBand.strategyEven
      : strategy === "negative"
        ? interpolate(ui.paceBand.strategyNegative, {
            firstHalf: firstHalfClock,
            secondHalf: secondHalfClock,
          })
        : interpolate(ui.paceBand.strategyBuffer, { bufferClock });

  const avgPaceLabel =
    unit === "mi"
      ? interpolate(ui.paceBand.avgPaceMile, { pace: metrics.exactPacePerMile })
      : interpolate(ui.paceBand.avgPaceKm, { pace: metrics.exactPacePerKm });

  const unitSingular =
    unit === "mi" ? ui.splits.unitSingularMile : ui.splits.unitSingularKm;
  const unitPlural =
    unit === "mi" ? ui.paceBand.unitPluralMiles : ui.paceBand.unitPluralKm;

  const bandLabels = {
    downloadPng: ui.paceBand.downloadPng,
    printBand: ui.paceBand.printBand,
    bandTitle: interpolate(ui.paceBand.bandTitle, {
      shortLabel: targetCopy.shortLabel,
      finishClock: metrics.finishClock,
    }),
    checkpoint:
      unit === "mi" ? ui.paceBand.checkpointMile : ui.paceBand.checkpointKm,
    split: ui.paceBand.split,
    elapsed: ui.paceBand.elapsed,
    finish: ui.paceBand.finish,
    cutLine: ui.paceBand.cutLine,
  };

  return (
    <>
      <section className={styles.section} aria-label={ui.summary.regionAriaLabel}>
        <dl className={styles.quickAnswer}>
          <div>
            <dt>{ui.summary.avgPaceMile}</dt>
            <dd>
              {metrics.roundedPacePerMile} {ui.summary.unitPerMile}{" "}
              <span>({metrics.exactPacePerMile})</span>
            </dd>
          </div>
          <div>
            <dt>{ui.summary.avgPaceKm}</dt>
            <dd>
              {metrics.roundedPacePerKm} {ui.summary.unitPerKm}{" "}
              <span>({metrics.exactPacePerKm})</span>
            </dd>
          </div>
          <div>
            <dt>{ui.summary.speedHalfwayVdot}</dt>
            <dd>
              {halfwayDisplayClock}{" "}
              <span>
                · {metrics.speedMph} {ui.summary.speedMph} / {metrics.speedKph}{" "}
                {ui.summary.speedKph} · {ui.summary.vdotLabel} {vdotDisplay}
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-4 rounded-surface border border-border bg-secondary/50 p-4 text-sm leading-6 text-foreground">
          <p className="font-semibold">{targetCopy.roundingNoteTitle}</p>
          <p className="mt-1 text-muted-foreground">
            {targetCopy.roundingNoteBody}
          </p>
        </div>
      </section>

      <section id="splits" className={styles.section}>
        <h2 className={styles.sectionTitle}>
          {interpolate(ui.splits.title, { shortLabel: targetCopy.shortLabel })}
        </h2>
        <p className={styles.sectionLead}>
          {interpolate(ui.splits.lead, { bufferClock })}
        </p>

        <div className={styles.toolbar}>
          <ToolChoiceGroup
            label={ui.splits.unitLabel}
            value={unit}
            onValueChange={(next) => setUnit(next as DistanceUnit)}
            options={[
              { value: "mi", label: ui.splits.unitMiles },
              { value: "km", label: ui.splits.unitKm },
            ]}
          />
          <ToolChoiceGroup
            label={ui.splits.strategyLabel}
            value={strategy}
            onValueChange={(next) =>
              setStrategy(next as MarathonPacingStrategy)
            }
            presentation="chips"
            options={[
              {
                value: "even",
                label: interpolate(ui.splits.strategyEven, {
                  finishClock: evenFinishClock,
                }),
              },
              {
                value: "negative",
                label: interpolate(ui.splits.strategyNegative, {
                  firstHalf: firstHalfClock,
                  secondHalf: secondHalfClock,
                }),
              },
              {
                value: "buffer",
                label: interpolate(ui.splits.strategyBuffer, { bufferClock }),
              },
            ]}
          />
        </div>

        <div
          className={styles.tableWrap}
          role="region"
          tabIndex={0}
          aria-label={interpolate(ui.splits.tableAriaLabel, {
            shortLabel: targetCopy.shortLabel,
            unitName: unitSingular,
          })}
        >
          <table className={styles.table}>
            <caption className="sr-only">
              {interpolate(ui.splits.tableCaption, {
                shortLabel: targetCopy.shortLabel,
                strategyLabel,
                unitName: unitSingular,
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  {unit === "mi" ? ui.splits.colMile : ui.splits.colKm}
                </th>
                <th scope="col">{ui.splits.colSegmentPace}</th>
                <th scope="col">{ui.splits.colSegmentTime}</th>
                <th scope="col">{ui.splits.colCumulativeElapsed}</th>
                <th scope="col">{ui.splits.colCheckpoint}</th>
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
                const checkpointLabel = row.checkpointKey
                  ? ui.splits.checkpoints[row.checkpointKey]
                  : undefined;
                return (
                  <tr
                    key={row.label}
                    className={
                      checkpointLabel ? styles.highlightRow : undefined
                    }
                  >
                    <th scope="row">{row.label}</th>
                    <td>
                      {formatExactPace(segPaceSec)} /{unit}
                    </td>
                    <td>{formatClock(row.displaySplitSec)}</td>
                    <td>{formatClock(row.displayElapsedSec)}</td>
                    <td>
                      {checkpointLabel ? (
                        <span className={styles.rowBadge}>
                          {checkpointLabel}
                        </span>
                      ) : (
                        ui.splits.emptyCheckpoint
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
          {interpolate(ui.paceBand.title, {
            shortLabel: targetCopy.shortLabel,
          })}
        </h2>
        <p className={styles.sectionLead}>
          {interpolate(ui.paceBand.lead, { unitPlural, strategyLabel })}
        </p>
        <div className={styles.pngCard}>
          <div className={styles.expandedHead}>
            <span className={styles.expandedMeta}>
              {targetCopy.shortLabel}: {metrics.finishClock} — {avgPaceLabel} ·{" "}
              {strategyLabel}
            </span>
            <PaceBandExporter
              raceLabel={targetCopy.shortLabel}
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
              alt={interpolate(ui.paceBand.cardAlt, {
                shortLabel: targetCopy.shortLabel,
              })}
              width={1200}
              height={800}
              unoptimized
              className={styles.pngImg}
            />
            <div className={styles.pngActions}>
              <figcaption className={styles.sectionLead}>
                {interpolate(ui.paceBand.cardCaption, {
                  shortLabel: targetCopy.shortLabel,
                })}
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
                {ui.paceBand.pngButton}
              </Button>
            </div>
          </figure>
        </div>
      </section>
    </>
  );
}
