"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Download, Link2 } from "lucide-react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { PaceBandExporter } from "@/components/calculators/pace-band-exporter";
import { Button } from "@/components/ui/button";
import { KM_PER_MILE, formatClock, type DistanceUnit } from "@/lib/running-pace";
import {
  buildJaMarathon5kSplits,
  buildJaMarathonUnitSplits,
  buildMarathonTargetSplits,
  formatExactPace,
  getMarathonTargetHalfwaySeconds,
  getMarathonTargetMetrics,
  getMarathonTargetTotalSeconds,
  resolveJaMarathonHalfwaySeconds,
  resolveJaMarathonModeFromSearch,
  resolveJaMarathonTotalSeconds,
  type JaMarathonTargetConfig,
  type Marathon5kCheckpointKey,
  type MarathonMarginMode,
  type MarathonPacingMode,
  type MarathonPacingStrategy,
  type MarathonSplitCheckpointKey,
  type MarathonSplitIntervalView,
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

export type JaMarathonRoundingCheck = {
  pace: string;
  finish: string;
  status: "safe" | "over";
  note: string;
};

export type JaMarathonTargetClientCopy = {
  shortLabel: string;
  roundingNoteTitle: string;
  roundingNoteBody: string;
  roundingChecks: readonly JaMarathonRoundingCheck[];
};

export type JaMarathonTargetClientUi = {
  summary: {
    regionAriaLabel: string;
    paceKmLabel: string;
    exactPrefix: string;
    halfwayLabel: string;
    thirtyKmLabel: string;
    finishLabel: string;
    speedVdot: string;
  };
  rounding: {
    safeTag: string;
    overTag: string;
    compareTitle: string;
    compareAria: string;
    compareCaption: string;
    colCheckpoint: string;
    colExact: string;
    colMargin: string;
  };
  splits: {
    title: string;
    lead: string;
    intervalLabel: string;
    interval5km: string;
    interval1km: string;
    intervalMi: string;
    marginLabel: string;
    marginExact: string;
    margin30: string;
    pacingLabel: string;
    pacingEven: string;
    pacingNegative: string;
    shareLink: string;
    shareCopied: string;
    tableAria5km: string;
    tableAria1km: string;
    tableAriaMi: string;
    tableCaption: string;
    colDistance: string;
    colPace: string;
    colSplit: string;
    colElapsed: string;
    colNote: string;
    emptyNote: string;
    kmRowSuffix: string;
    mileRowPrefix: string;
    finishKmLabel: string;
    finishMiLabel: string;
    checkpoints5k: Record<Marathon5kCheckpointKey, string>;
    checkpoints1k: Record<MarathonSplitCheckpointKey, string>;
  };
  paceBand: {
    title: string;
    lead: string;
    metaSummary: string;
    downloadPng: string;
    printBand: string;
    openGenerator: string;
    modeExactEven: string;
    modeExactNegative: string;
    modeMarginEven: string;
    modeMarginNegative: string;
    asciiEven: string;
    asciiNegative: string;
    asciiMargin: string;
    asciiExact: string;
  };
};

const ASCII_5K_BAND_LABELS: Record<Marathon5kCheckpointKey, string> = {
  "5k": "5km",
  "10k": "10km",
  "15k": "15km",
  "20k": "20km",
  half: "Half (21.1km)",
  "25k": "25km",
  "30k": "30km",
  "35k": "35km",
  "40k": "40km",
  finish: "42.195km",
};

const ASCII_UNIT_BAND_LABELS = {
  mileLabel: (mile: number) => `${mile} mi`,
  kmLabel: (km: number) => `${km} km`,
  finishMiLabel: "26.22 mi",
  finishKmLabel: "42.195 km",
};

function subscribeLocationSearch(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("popstate", onStoreChange);
  return () => window.removeEventListener("popstate", onStoreChange);
}

function getClientLocationSearch() {
  return typeof window === "undefined" ? "" : window.location.search;
}

function getServerLocationSearch() {
  return "";
}

export function JaMarathonTargetClient({
  config,
  targetCopy,
  ui,
}: {
  config: JaMarathonTargetConfig;
  targetCopy: JaMarathonTargetClientCopy;
  ui: JaMarathonTargetClientUi;
}) {
  const browserSearch = useSyncExternalStore(
    subscribeLocationSearch,
    getClientLocationSearch,
    getServerLocationSearch,
  );
  const urlDefaults = useMemo(
    () => resolveJaMarathonModeFromSearch(browserSearch),
    [browserSearch],
  );
  const [modeOverride, setModeOverride] = useState<{
    marginMode?: MarathonMarginMode;
    pacingMode?: MarathonPacingMode;
    intervalView?: MarathonSplitIntervalView;
  }>({});
  const [copiedShare, setCopiedShare] = useState(false);

  const marginMode = modeOverride.marginMode ?? urlDefaults.marginMode;
  const pacingMode = modeOverride.pacingMode ?? urlDefaults.pacingMode;
  const intervalView = modeOverride.intervalView ?? urlDefaults.intervalView;

  const activeTotalSec = resolveJaMarathonTotalSeconds(config, marginMode);
  const metrics = useMemo(
    () => getMarathonTargetMetrics(activeTotalSec),
    [activeTotalSec],
  );
  const exactMetrics = useMemo(
    () => getMarathonTargetMetrics(config.exactSeconds),
    [config.exactSeconds],
  );
  const marginMetrics = useMemo(
    () => getMarathonTargetMetrics(config.marginSeconds),
    [config.marginSeconds],
  );

  const halfwaySec = resolveJaMarathonHalfwaySeconds(
    config,
    marginMode,
    pacingMode,
  );
  const negFirstHalfSec = resolveJaMarathonHalfwaySeconds(
    config,
    marginMode,
    "negative",
  );
  const negSecondHalfSec = activeTotalSec - negFirstHalfSec;
  const vdotDisplay = `~${config.vdotApprox.toFixed(1)}`;

  const compareExact5k = useMemo(
    () =>
      buildJaMarathon5kSplits(
        config,
        "exact",
        "even",
        ui.splits.checkpoints5k,
      ),
    [config, ui.splits.checkpoints5k],
  );
  const compareMargin5k = useMemo(
    () =>
      buildJaMarathon5kSplits(
        config,
        "margin30",
        "even",
        ui.splits.checkpoints5k,
      ),
    [config, ui.splits.checkpoints5k],
  );

  const active5kRows = useMemo(
    () =>
      buildJaMarathon5kSplits(
        config,
        marginMode,
        pacingMode,
        ui.splits.checkpoints5k,
      ),
    [config, marginMode, pacingMode, ui.splits.checkpoints5k],
  );

  const splitRowLabels = useMemo(
    () => ({
      mileLabel: (mile: number) => `${ui.splits.mileRowPrefix} ${mile}`,
      kmLabel: (km: number) => `${km}${ui.splits.kmRowSuffix}`,
      finishMiLabel: ui.splits.finishMiLabel,
      finishKmLabel: ui.splits.finishKmLabel,
    }),
    [
      ui.splits.finishKmLabel,
      ui.splits.finishMiLabel,
      ui.splits.kmRowSuffix,
      ui.splits.mileRowPrefix,
    ],
  );

  const kmRows = useMemo(
    () =>
      buildJaMarathonUnitSplits(
        config,
        "km",
        marginMode,
        pacingMode,
        splitRowLabels,
      ),
    [config, marginMode, pacingMode, splitRowLabels],
  );

  const mileRows = useMemo(
    () =>
      buildJaMarathonUnitSplits(
        config,
        "mi",
        marginMode,
        pacingMode,
        splitRowLabels,
      ),
    [config, marginMode, pacingMode, splitRowLabels],
  );

  // ASCII-safe rows for Canvas PNG rendering to prevent tofu/garbled CJK glyphs.
  const asciiBandRows = useMemo(() => {
    if (intervalView === "5km") {
      return buildJaMarathon5kSplits(
        config,
        marginMode,
        pacingMode,
        ASCII_5K_BAND_LABELS,
      );
    }
    return buildJaMarathonUnitSplits(
      config,
      intervalView === "mi" ? "mi" : "km",
      marginMode,
      pacingMode,
      ASCII_UNIT_BAND_LABELS,
    );
  }, [config, intervalView, marginMode, pacingMode]);

  const thirtyKmRow = active5kRows.find((r) => r.checkpointKey === "30k");
  const thirtyKmClock = thirtyKmRow
    ? formatClock(thirtyKmRow.displayElapsedSec)
    : "—";

  const modeSummary =
    marginMode === "exact"
      ? pacingMode === "even"
        ? ui.paceBand.modeExactEven
        : ui.paceBand.modeExactNegative
      : pacingMode === "even"
        ? ui.paceBand.modeMarginEven
        : ui.paceBand.modeMarginNegative;

  const asciiStrategyLabel = `${
    marginMode === "margin30" ? ui.paceBand.asciiMargin : ui.paceBand.asciiExact
  } · ${
    pacingMode === "negative" ? ui.paceBand.asciiNegative : ui.paceBand.asciiEven
  }`;

  const asciiAvgPace =
    intervalView === "mi"
      ? `${metrics.exactPacePerMile} min/mi`
      : `${metrics.exactPacePerKm} min/km`;

  const bandLabels = {
    downloadPng: ui.paceBand.downloadPng,
    printBand: ui.paceBand.printBand,
    bandTitle: `${config.bandAsciiLabel} Marathon Pace Band`,
    checkpoint: intervalView === "mi" ? "Mile" : "KM",
    split: "Split",
    elapsed: "Elapsed",
    finish: "Finish",
    cutLine: "Cut along dashed line",
  };

  const syncUrlParams = (
    nextMargin: MarathonMarginMode,
    nextPacing: MarathonPacingMode,
    nextInterval: MarathonSplitIntervalView,
  ) => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (nextMargin === "margin30") params.set("margin", "30");
    if (nextPacing === "negative") params.set("pacing", "negative");
    if (nextInterval !== "5km") params.set("interval", nextInterval);
    const qs = params.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  };

  const onCopyShareUrl = async () => {
    if (typeof window === "undefined" || !navigator.clipboard) return;
    syncUrlParams(marginMode, pacingMode, intervalView);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1800);
    } catch {
      setCopiedShare(false);
    }
  };

  const paceBandGeneratorHref = `/pace-band-generator?distance=marathon&time=${encodeURIComponent(
    metrics.finishClock,
  )}&unit=${intervalView === "mi" ? "mi" : "km"}&strategy=${
    pacingMode === "negative" ? "negative" : "even"
  }`;

  return (
    <>
      <section className={styles.section} aria-label={ui.summary.regionAriaLabel}>
        <dl className={styles.jaKpiGrid}>
          <div className={styles.jaKpiCard}>
            <dt>{ui.summary.paceKmLabel}</dt>
            <dd>
              {metrics.roundedPacePerKm} /km
              <span className={styles.jaKpiSub}>
                {ui.summary.exactPrefix} {metrics.exactPacePerKm}/km
              </span>
            </dd>
          </div>
          <div className={styles.jaKpiCard}>
            <dt>{ui.summary.halfwayLabel}</dt>
            <dd>
              {formatClock(halfwaySec)}
              <span className={styles.jaKpiSub}>{modeSummary}</span>
            </dd>
          </div>
          <div className={styles.jaKpiCard}>
            <dt>{ui.summary.thirtyKmLabel}</dt>
            <dd>{thirtyKmClock}</dd>
          </div>
          <div className={styles.jaKpiCard}>
            <dt>{ui.summary.finishLabel}</dt>
            <dd>
              {metrics.finishClock}
              <span className={styles.jaKpiSub}>
                {interpolate(ui.summary.speedVdot, {
                  speedKph: metrics.speedKph,
                  vdot: vdotDisplay,
                })}
              </span>
            </dd>
          </div>
        </dl>

        <div className={styles.jaRoundingBox}>
          <div>
            <p className={styles.roundingNoteTitle}>
              {targetCopy.roundingNoteTitle}
            </p>
            <p className={styles.roundingNoteBody}>
              {targetCopy.roundingNoteBody}
            </p>
          </div>
          <div className={styles.jaRoundingChecks}>
            {targetCopy.roundingChecks.map((chk) => (
              <div key={chk.pace} className={styles.jaRoundingCheck}>
                <span
                  className={
                    chk.status === "safe"
                      ? styles.jaStatusSafe
                      : styles.jaStatusOver
                  }
                >
                  {chk.status === "safe"
                    ? ui.rounding.safeTag
                    : ui.rounding.overTag}
                </span>
                <span className="font-semibold">
                  {chk.pace} → {chk.finish}
                </span>
                <span className="text-muted-foreground">（{chk.note}）</span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h2 className={styles.sectionTitle}>{ui.rounding.compareTitle}</h2>
          <div
            className={styles.jaTableWrap}
            role="region"
            tabIndex={0}
            aria-label={interpolate(ui.rounding.compareAria, {
              shortLabel: targetCopy.shortLabel,
            })}
          >
            <table className={styles.table}>
              <caption className="sr-only">
                {interpolate(ui.rounding.compareCaption, {
                  shortLabel: targetCopy.shortLabel,
                  exactClock: exactMetrics.finishClock,
                  marginClock: marginMetrics.finishClock,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{ui.rounding.colCheckpoint}</th>
                  <th scope="col">
                    {interpolate(ui.rounding.colExact, {
                      exactClock: exactMetrics.finishClock,
                      exactPace: exactMetrics.exactPacePerKm,
                    })}
                  </th>
                  <th scope="col">
                    {interpolate(ui.rounding.colMargin, {
                      marginClock: marginMetrics.finishClock,
                      marginPace: marginMetrics.exactPacePerKm,
                    })}
                  </th>
                </tr>
              </thead>
              <tbody>
                {compareExact5k.map((exactRow, idx) => {
                  const marginRow = compareMargin5k[idx];
                  return (
                    <tr
                      key={`cmp-${exactRow.checkpointKey}`}
                      className={
                        exactRow.isHighlight ? styles.highlightRow : undefined
                      }
                    >
                      <th scope="row">{exactRow.label}</th>
                      <td>{formatClock(exactRow.displayElapsedSec)}</td>
                      <td>{formatClock(marginRow.displayElapsedSec)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section id="splits" className={styles.section}>
        <div className="space-y-2">
          <h2 className={styles.sectionTitle}>
            {interpolate(ui.splits.title, {
              shortLabel: targetCopy.shortLabel,
            })}
          </h2>
          <p className={styles.sectionLead}>{ui.splits.lead}</p>
        </div>

        <div className={styles.jaControlBar}>
          <div className={styles.jaControlGroup}>
            <ToolChoiceGroup
              label={ui.splits.marginLabel}
              value={marginMode}
              onValueChange={(next) => {
                const mode = next as MarathonMarginMode;
                setModeOverride((prev) => ({ ...prev, marginMode: mode }));
                syncUrlParams(mode, pacingMode, intervalView);
              }}
              options={[
                {
                  value: "exact",
                  label: interpolate(ui.splits.marginExact, {
                    exactClock: exactMetrics.finishClock,
                  }),
                },
                {
                  value: "margin30",
                  label: interpolate(ui.splits.margin30, {
                    marginClock: marginMetrics.finishClock,
                  }),
                },
              ]}
            />
            <ToolChoiceGroup
              label={ui.splits.pacingLabel}
              value={pacingMode}
              onValueChange={(next) => {
                const mode = next as MarathonPacingMode;
                setModeOverride((prev) => ({ ...prev, pacingMode: mode }));
                syncUrlParams(marginMode, mode, intervalView);
              }}
              presentation="chips"
              options={[
                { value: "even", label: ui.splits.pacingEven },
                {
                  value: "negative",
                  label: interpolate(ui.splits.pacingNegative, {
                    firstHalf: formatClock(negFirstHalfSec),
                    secondHalf: formatClock(negSecondHalfSec),
                  }),
                },
              ]}
            />
            <ToolChoiceGroup
              label={ui.splits.intervalLabel}
              value={intervalView}
              onValueChange={(next) => {
                const view = next as MarathonSplitIntervalView;
                setModeOverride((prev) => ({ ...prev, intervalView: view }));
                syncUrlParams(marginMode, pacingMode, view);
              }}
              presentation="chips"
              options={[
                { value: "5km", label: ui.splits.interval5km },
                { value: "1km", label: ui.splits.interval1km },
                { value: "mi", label: ui.splits.intervalMi },
              ]}
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-0 whitespace-nowrap"
            onClick={onCopyShareUrl}
          >
            {copiedShare ? (
              <Check className="size-4 shrink-0" aria-hidden />
            ) : (
              <Link2 className="size-4 shrink-0" aria-hidden />
            )}
            {copiedShare ? ui.splits.shareCopied : ui.splits.shareLink}
          </Button>
        </div>

        {/* 5km checkpoint splits (visible by default for JA) */}
        <div
          hidden={intervalView !== "5km"}
          className={styles.jaTableWrap}
          role="region"
          tabIndex={0}
          aria-label={interpolate(ui.splits.tableAria5km, {
            shortLabel: targetCopy.shortLabel,
          })}
        >
          <table className={styles.table}>
            <caption className="sr-only">
              {interpolate(ui.splits.tableCaption, {
                shortLabel: targetCopy.shortLabel,
                modeSummary,
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{ui.splits.colDistance}</th>
                <th scope="col">{ui.splits.colPace}</th>
                <th scope="col">{ui.splits.colSplit}</th>
                <th scope="col">{ui.splits.colElapsed}</th>
              </tr>
            </thead>
            <tbody>
              {active5kRows.map((row) => (
                <tr
                  key={`ja-5k-${row.checkpointKey}`}
                  className={row.isHighlight ? styles.highlightRow : undefined}
                >
                  <th scope="row">{row.label}</th>
                  <td>{formatExactPace(row.segmentPaceSecPerKm)} /km</td>
                  <td>{formatClock(row.displaySplitSec)}</td>
                  <td>{formatClock(row.displayElapsedSec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Full 1km splits (all 42.195km in SSR DOM, toggled via 1km毎 button) */}
        <div
          hidden={intervalView !== "1km"}
          className={styles.jaTableWrap}
          role="region"
          tabIndex={0}
          aria-label={interpolate(ui.splits.tableAria1km, {
            shortLabel: targetCopy.shortLabel,
          })}
        >
          <table className={styles.table}>
            <caption className="sr-only">
              {interpolate(ui.splits.tableCaption, {
                shortLabel: targetCopy.shortLabel,
                modeSummary,
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{ui.splits.colDistance}</th>
                <th scope="col">{ui.splits.colPace}</th>
                <th scope="col">{ui.splits.colSplit}</th>
                <th scope="col">{ui.splits.colElapsed}</th>
                <th scope="col">{ui.splits.colNote}</th>
              </tr>
            </thead>
            <tbody>
              {kmRows.map((row, index) => {
                const prevKm = index === 0 ? 0 : kmRows[index - 1].distanceKm;
                const segKm = row.distanceKm - prevKm;
                const segPaceSec = row.splitSec / segKm;
                const note = row.checkpointKey
                  ? ui.splits.checkpoints1k[row.checkpointKey]
                  : undefined;
                return (
                  <tr
                    key={`ja-1km-${row.label}`}
                    className={note ? styles.highlightRow : undefined}
                  >
                    <th scope="row">{row.label}</th>
                    <td>{formatExactPace(segPaceSec)} /km</td>
                    <td>{formatClock(row.displaySplitSec)}</td>
                    <td>{formatClock(row.displayElapsedSec)}</td>
                    <td>
                      {note ? (
                        <span className={styles.rowBadge}>{note}</span>
                      ) : (
                        ui.splits.emptyNote
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Optional mile reference splits */}
        <div
          hidden={intervalView !== "mi"}
          className={styles.jaTableWrap}
          role="region"
          tabIndex={0}
          aria-label={interpolate(ui.splits.tableAriaMi, {
            shortLabel: targetCopy.shortLabel,
          })}
        >
          <table className={styles.table}>
            <caption className="sr-only">
              {interpolate(ui.splits.tableCaption, {
                shortLabel: targetCopy.shortLabel,
                modeSummary,
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{ui.splits.colDistance}</th>
                <th scope="col">{ui.splits.colPace}</th>
                <th scope="col">{ui.splits.colSplit}</th>
                <th scope="col">{ui.splits.colElapsed}</th>
                <th scope="col">{ui.splits.colNote}</th>
              </tr>
            </thead>
            <tbody>
              {mileRows.map((row, index) => {
                const prevKm = index === 0 ? 0 : mileRows[index - 1].distanceKm;
                const segMi = (row.distanceKm - prevKm) / KM_PER_MILE;
                const segPaceSec = row.splitSec / segMi;
                const note = row.checkpointKey
                  ? ui.splits.checkpoints1k[row.checkpointKey]
                  : undefined;
                return (
                  <tr
                    key={`ja-mi-${row.label}`}
                    className={note ? styles.highlightRow : undefined}
                  >
                    <th scope="row">{row.label}</th>
                    <td>{formatExactPace(segPaceSec)} /mi</td>
                    <td>{formatClock(row.displaySplitSec)}</td>
                    <td>{formatClock(row.displayElapsedSec)}</td>
                    <td>
                      {note ? (
                        <span className={styles.rowBadge}>{note}</span>
                      ) : (
                        ui.splits.emptyNote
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
        <div className="space-y-2">
          <h2 className={styles.sectionTitle}>
            {interpolate(ui.paceBand.title, {
              shortLabel: targetCopy.shortLabel,
            })}
          </h2>
          <p className={styles.sectionLead}>
            {interpolate(ui.paceBand.lead, { modeSummary })}
          </p>
        </div>

        <div className={styles.jaBandPanel}>
          <span className={styles.expandedMeta}>
            {interpolate(ui.paceBand.metaSummary, {
              shortLabel: targetCopy.shortLabel,
              finishClock: metrics.finishClock,
              paceKm: metrics.exactPacePerKm,
              modeSummary,
            })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <PaceBandExporter
              raceLabel={config.bandAsciiLabel}
              finishTime={metrics.finishClock}
              avgPaceLabel={asciiAvgPace}
              strategyLabel={asciiStrategyLabel}
              rows={asciiBandRows}
              fileSlug={`marathon-${config.slug}-ja-${marginMode}-${pacingMode}-${intervalView}`}
              labels={bandLabels}
            />
            <a href={paceBandGeneratorHref} className={styles.jaPrimaryAction}>
              {ui.paceBand.openGenerator}
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
