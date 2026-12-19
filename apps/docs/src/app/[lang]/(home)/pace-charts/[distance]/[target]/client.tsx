"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import { Button } from "@/components/ui/button";
import { KM_PER_MILE, formatClock, type DistanceUnit } from "@/lib/running-pace";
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
import {
  buildHalfMarathonPageSplits,
  getHalfMarathonActiveMetrics,
  type HalfMarathonTargetClientContent,
  type HalfMarathonTargetPageSpec,
  type HalfMarathonTargetSplitRow,
  type HalfMarathonTargetUiCopy,
} from "@/lib/race-target-paces";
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
    customizeBand?: string;
  };
};

export function parseMarathonTargetSearch(search: string): {
  unit: DistanceUnit;
  strategy: MarathonPacingStrategy;
} {
  const params = new URLSearchParams(search);
  const unitParam = params.get("unit")?.trim().toLowerCase();
  const unit: DistanceUnit =
    unitParam === "km" || unitParam === "kilometers" ? "km" : "mi";

  const strategyParam = params.get("strategy")?.trim().toLowerCase();
  const bufferParam = params.get("buffer")?.trim().toLowerCase();
  let strategy: MarathonPacingStrategy = "even";
  if (
    strategyParam === "buffer" ||
    bufferParam === "1" ||
    bufferParam === "true" ||
    bufferParam === "30"
  ) {
    strategy = "buffer";
  } else if (strategyParam === "negative") {
    strategy = "negative";
  }

  return { unit, strategy };
}

export function buildMarathonPaceBandHref({
  finishClock,
  unit,
  strategy,
}: {
  finishClock: string;
  unit: DistanceUnit;
  strategy: MarathonPacingStrategy;
}): string {
  const params = new URLSearchParams({
    distance: "marathon",
    time: finishClock,
    unit,
    strategy: strategy === "negative" ? "negative" : "even",
    cushion: "0",
  });
  return `/pace-band-generator?${params.toString()}`;
}

function interpolate(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(
    /\{([a-zA-Z0-9_]+)\}/g,
    (_, key: string) =>
      key in values ? String(values[key]) : `{${key}}`,
  );
}

function MarathonSplitRowsTable({
  rows,
  unit,
  shortLabel,
  strategyLabel,
  ui,
  hidden,
}: {
  rows: ReturnType<typeof buildMarathonTargetSplits>;
  unit: DistanceUnit;
  shortLabel: string;
  strategyLabel: string;
  ui: MarathonTargetClientUi;
  hidden: boolean;
}) {
  const unitSingular =
    unit === "mi" ? ui.splits.unitSingularMile : ui.splits.unitSingularKm;

  return (
    <div
      hidden={hidden}
      className={styles.tableWrap}
      role="region"
      tabIndex={0}
      aria-label={interpolate(ui.splits.tableAriaLabel, {
        shortLabel,
        unitName: unitSingular,
      })}
    >
      <table className={styles.table}>
        <caption className="sr-only">
          {interpolate(ui.splits.tableCaption, {
            shortLabel,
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
                ? row.splitSec / (segKm / KM_PER_MILE)
                : row.splitSec / segKm;
            const checkpointLabel = row.checkpointKey
              ? ui.splits.checkpoints[row.checkpointKey]
              : undefined;
            return (
              <tr
                key={`${unit}-${row.label}`}
                className={checkpointLabel ? styles.highlightRow : undefined}
              >
                <th scope="row">{row.label}</th>
                <td>
                  {formatExactPace(segPaceSec)} /{unit}
                </td>
                <td>{formatClock(row.displaySplitSec)}</td>
                <td>{formatClock(row.displayElapsedSec)}</td>
                <td>
                  {checkpointLabel ? (
                    <span className={styles.rowBadge}>{checkpointLabel}</span>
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

  useEffect(() => {
    if (typeof window === "undefined" || !window.location.search) return;
    const parsed = parseMarathonTargetSearch(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    setUnit(parsed.unit);
    setStrategy(parsed.strategy);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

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
  const mileRows = useMemo(
    () => buildMarathonTargetSplits(config, "mi", strategy, splitRowLabels),
    [config, strategy, splitRowLabels],
  );
  const kmRows = useMemo(
    () => buildMarathonTargetSplits(config, "km", strategy, splitRowLabels),
    [config, strategy, splitRowLabels],
  );
  const rows = unit === "mi" ? mileRows : kmRows;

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

        <div className={styles.roundingNote}>
          <p className={styles.roundingNoteTitle}>
            {targetCopy.roundingNoteTitle}
          </p>
          <p className={styles.roundingNoteBody}>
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

        <MarathonSplitRowsTable
          rows={mileRows}
          unit="mi"
          shortLabel={targetCopy.shortLabel}
          strategyLabel={strategyLabel}
          ui={ui}
          hidden={unit !== "mi"}
        />
        <MarathonSplitRowsTable
          rows={kmRows}
          unit="km"
          shortLabel={targetCopy.shortLabel}
          strategyLabel={strategyLabel}
          ui={ui}
          hidden={unit !== "km"}
        />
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
            <div className={styles.paceBandActions}>
              <PaceBandExporter
                raceLabel={targetCopy.shortLabel}
                finishTime={metrics.finishClock}
                avgPaceLabel={avgPaceLabel}
                strategyLabel={strategyLabel}
                rows={rows}
                fileSlug={`marathon-${config.slug}-${strategy}-${unit}`}
                labels={bandLabels}
              />
              {ui.paceBand.customizeBand ? (
                <Button
                  variant="default"
                  size="default"
                  className="border-0"
                  nativeButton={false}
                  render={
                    <Link
                      href={buildMarathonPaceBandHref({
                        finishClock: metrics.finishClock,
                        unit,
                        strategy,
                      })}
                    />
                  }
                >
                  {interpolate(ui.paceBand.customizeBand, {
                    shortLabel: targetCopy.shortLabel,
                  })}
                  <ArrowRight className="size-4 shrink-0" aria-hidden />
                </Button>
              ) : null}
            </div>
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
                variant="secondary"
                size="sm"
                className="border-0"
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

function formatHalfMarathonSplitRowLabel(
  row: HalfMarathonTargetSplitRow,
  unit: DistanceUnit,
  ui: HalfMarathonTargetUiCopy,
): string {
  if (row.isFinish) {
    return unit === "mi" ? ui.finishMileRowLabel : ui.finishKmRowLabel;
  }
  const step = row.stepNumber ?? 1;
  return unit === "mi"
    ? interpolate(ui.mileRowTemplate, { step })
    : interpolate(ui.kmRowTemplate, { step });
}

function HalfMarathonSplitRowsTable({
  rows,
  unit,
  shortLabel,
  strategyLabel,
  ui,
  hidden,
}: {
  rows: readonly HalfMarathonTargetSplitRow[];
  unit: DistanceUnit;
  shortLabel: string;
  strategyLabel: string;
  ui: HalfMarathonTargetUiCopy;
  hidden: boolean;
}) {
  const tableAria = unit === "mi" ? ui.tableAriaMile : ui.tableAriaKm;
  const tableCaption = interpolate(
    unit === "mi" ? ui.tableCaptionMile : ui.tableCaptionKm,
    { shortLabel, strategyLabel },
  );
  const unitPaceSuffix =
    unit === "mi" ? ui.pacePerMileUnit : ui.pacePerKmUnit;

  return (
    <div
      hidden={hidden}
      className={styles.tableWrap}
      role="region"
      tabIndex={0}
      aria-label={tableAria}
    >
      <table className={styles.table}>
        <caption className="sr-only">{tableCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{unit === "mi" ? ui.colMile : ui.colKilometer}</th>
            <th scope="col">{ui.colSegmentPace}</th>
            <th scope="col">{ui.colSegmentTime}</th>
            <th scope="col">{ui.colCumulativeElapsed}</th>
            <th scope="col">{ui.colSplitCheckpoint}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const prevKm = index === 0 ? 0 : rows[index - 1].distanceKm;
            const segKm = row.distanceKm - prevKm;
            const segPaceSec =
              unit === "mi"
                ? row.splitSec / (segKm / KM_PER_MILE)
                : row.splitSec / segKm;
            const rowLabel = formatHalfMarathonSplitRowLabel(row, unit, ui);
            const tagLabel = row.checkpointTagId
              ? ui.tagLabels[row.checkpointTagId]
              : null;

            return (
              <tr
                key={`${unit}-${index}`}
                className={tagLabel ? styles.highlightRow : undefined}
              >
                <th scope="row">{rowLabel}</th>
                <td>
                  {formatExactPace(segPaceSec)} {unitPaceSuffix}
                </td>
                <td>{formatClock(row.displaySplitSec)}</td>
                <td>{formatClock(row.displayElapsedSec)}</td>
                <td>
                  {tagLabel ? (
                    <span className={styles.rowBadge}>{tagLabel}</span>
                  ) : (
                    ui.emptyCell
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function HalfMarathonTargetClient({
  spec,
  content,
  ui,
}: {
  spec: HalfMarathonTargetPageSpec;
  content: HalfMarathonTargetClientContent;
  ui: HalfMarathonTargetUiCopy;
}) {
  const [unit, setUnit] = useState<DistanceUnit>("mi");
  const [strategy, setStrategy] = useState<MarathonPacingStrategy>("even");

  useEffect(() => {
    if (typeof window === "undefined" || !window.location.search) return;
    const parsed = parseMarathonTargetSearch(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    setUnit(parsed.unit);
    setStrategy(parsed.strategy);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const metrics = useMemo(
    () => getHalfMarathonActiveMetrics(spec, strategy),
    [spec, strategy],
  );
  const mileRows = useMemo(
    () => buildHalfMarathonPageSplits(spec, "mi", strategy),
    [spec, strategy],
  );
  const kmRows = useMemo(
    () => buildHalfMarathonPageSplits(spec, "km", strategy),
    [spec, strategy],
  );
  const activeRows = useMemo(
    () =>
      (unit === "mi" ? mileRows : kmRows).map((row) => ({
        ...row,
        label: formatHalfMarathonSplitRowLabel(row, unit, ui),
      })),
    [unit, mileRows, kmRows, ui],
  );

  const strategyLabel =
    strategy === "even"
      ? ui.strategyEvenLabel
      : strategy === "negative"
        ? ui.strategyNegativeLabel
        : ui.strategyBufferLabel;

  const avgPaceLabel =
    unit === "mi"
      ? interpolate(ui.avgPacePerMileTemplate, {
          pace: metrics.exactPacePerMile,
        })
      : interpolate(ui.avgPacePerKmTemplate, {
          pace: metrics.exactPacePerKm,
        });

  const bandLabels = {
    downloadPng: ui.downloadPng,
    printBand: ui.printBand,
    bandTitle: interpolate(ui.bandTitleTemplate, {
      bandLabel: content.bandLabel,
      finishTime: metrics.finishClock,
    }),
    checkpoint: unit === "mi" ? ui.bandCheckpointMile : ui.bandCheckpointKm,
    split: ui.bandSplit,
    elapsed: ui.bandElapsed,
    finish: ui.bandFinish,
    cutLine: ui.bandCutLine,
  };

  const paceBandLead = interpolate(ui.paceBandLeadTemplate, {
    unitName: unit === "mi" ? ui.unitMiles : ui.unitKilometers,
    strategyLabel,
  });

  const paceBandMeta = interpolate(ui.paceBandMetaTemplate, {
    bandLabel: content.bandLabel,
    finishTime: metrics.finishClock,
    avgPaceLabel,
    strategyLabel,
  });

  const speedAndVdot = interpolate(ui.speedAndVdotTemplate, {
    speedMph: metrics.speedMph,
    speedKph: metrics.speedKph,
    vdot: spec.vdotApprox,
  });

  return (
    <>
      <section className={styles.section} aria-label={ui.summaryAriaLabel}>
        <dl className={styles.quickAnswer}>
          <div>
            <dt>{ui.avgPacePerMile}</dt>
            <dd>
              {metrics.roundedPacePerMile} {ui.perMileSuffix}{" "}
              <span>({metrics.exactPacePerMile})</span>
            </dd>
          </div>
          <div>
            <dt>{ui.avgPacePerKm}</dt>
            <dd>
              {metrics.roundedPacePerKm} {ui.perKmSuffix}{" "}
              <span>({metrics.exactPacePerKm})</span>
            </dd>
          </div>
          <div>
            <dt>{content.summaryThirdLabel}</dt>
            <dd>
              {metrics.keySplitClock} <span>{speedAndVdot}</span>
            </dd>
          </div>
        </dl>

        <div className={styles.roundingNote}>
          <p className={styles.roundingNoteTitle}>
            {content.roundingNoteTitle}
          </p>
          <p className={styles.roundingNoteBody}>{content.roundingNoteBody}</p>
        </div>

        <div
          className={`${styles.tableWrap} mt-4`}
          role="region"
          tabIndex={0}
          aria-label={ui.checkpointsAria}
        >
          <table className={styles.table}>
            <caption className="sr-only">{ui.checkpointsCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{ui.colCheckpoint}</th>
                <th scope="col">{ui.colEven}</th>
                <th scope="col">{ui.colNegative}</th>
                <th scope="col">{ui.colBuffer}</th>
              </tr>
            </thead>
            <tbody>
              {spec.checkpointRows.map((cp) => (
                <tr
                  key={cp.id}
                  className={cp.isHighlight ? styles.highlightRow : undefined}
                >
                  <th scope="row">{ui.checkpointLabels[cp.id]}</th>
                  <td>{cp.evenElapsed}</td>
                  <td>{cp.negativeElapsed}</td>
                  <td>{cp.bufferElapsed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="splits" className={styles.section}>
        <h2 className={styles.sectionTitle}>{ui.splitsSectionTitle}</h2>
        <p className={styles.sectionLead}>{content.splitSectionLead}</p>

        <div className={styles.toolbar}>
          <ToolChoiceGroup
            label={ui.unitLabel}
            value={unit}
            onValueChange={(next) => setUnit(next as DistanceUnit)}
            options={[
              { value: "mi", label: content.milesToggleLabel },
              { value: "km", label: content.kmToggleLabel },
            ]}
          />
          <ToolChoiceGroup
            label={ui.strategyLabel}
            value={strategy}
            onValueChange={(next) =>
              setStrategy(next as MarathonPacingStrategy)
            }
            presentation="chips"
            options={[
              { value: "even", label: ui.strategyEvenChip },
              { value: "negative", label: ui.strategyNegativeChip },
              { value: "buffer", label: ui.strategyBufferChip },
            ]}
          />
        </div>

        <HalfMarathonSplitRowsTable
          rows={mileRows}
          unit="mi"
          shortLabel={content.shortLabel}
          strategyLabel={strategyLabel}
          ui={ui}
          hidden={unit !== "mi"}
        />
        <HalfMarathonSplitRowsTable
          rows={kmRows}
          unit="km"
          shortLabel={content.shortLabel}
          strategyLabel={strategyLabel}
          ui={ui}
          hidden={unit !== "km"}
        />
      </section>

      <section id="pace-band" className={styles.section}>
        <h2 className={styles.sectionTitle}>{ui.paceBandSectionTitle}</h2>
        <p className={styles.sectionLead}>{paceBandLead}</p>
        <div className={styles.pngCard}>
          <div className={styles.expandedHead}>
            <span className={styles.expandedMeta}>{paceBandMeta}</span>
            <PaceBandExporter
              raceLabel={content.bandLabel}
              finishTime={metrics.finishClock}
              avgPaceLabel={avgPaceLabel}
              strategyLabel={strategyLabel}
              rows={activeRows}
              fileSlug={`${spec.paceBandFilePrefix}-${strategy}-${unit}`}
              labels={bandLabels}
            />
          </div>
        </div>
        <div className={`${styles.singleChart} mt-5`}>
          <figure className={styles.pngCard}>
            <Image
              src={spec.quickChartPng}
              alt={content.quickChartAlt}
              width={1200}
              height={800}
              unoptimized
              className={styles.pngImg}
            />
            <div className={styles.pngActions}>
              <figcaption className={styles.sectionLead}>
                {ui.checkpointCardCaption}
              </figcaption>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={
                  <a
                    href={spec.quickChartPng}
                    download={spec.quickChartDownloadName}
                  />
                }
              >
                <Download className="size-4 shrink-0" aria-hidden />
                {ui.pngButton}
              </Button>
            </div>
          </figure>
        </div>
      </section>
    </>
  );
}
