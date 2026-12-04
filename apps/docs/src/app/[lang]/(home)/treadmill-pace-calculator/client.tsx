"use client";

import { useState } from "react";
import Image from "next/image";
import { Download, Printer } from "lucide-react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
  solveTimeSec,
} from "@/lib/running-pace";
import {
  TREADMILL_INCLINE_COLUMNS,
  buildTreadmillInclineMatrix,
  buildTreadmillSpeedTable,
  clampIncline,
  roadPaceToTreadmillSpeed,
  speedToKph,
  treadmillToRoadPaceSecPerKm,
  type TreadmillSpeedUnit,
} from "@/lib/treadmill-pace";
import styles from "./treadmill-pace-calculator.module.css";

type Direction = "speed_to_pace" | "pace_to_speed";

export function TreadmillPaceClient({
  copy,
}: {
  copy: {
    converterTitle: string;
    speedToPace: string;
    paceToSpeed: string;
    speedLabel: string;
    inclineLabel: string;
    roadPaceLabel: string;
    minutes: string;
    seconds: string;
    equivMile: string;
    equivKm: string;
    rawPace: string;
    setSpeed: string;
    speedTableTitle: string;
    speedTableLead: string;
    inclineTableTitle: string;
    inclineTableLead: string;
    colSpeed: string;
    colAltSpeed: string;
    colMile: string;
    colKm: string;
    downloadPng: string;
    printChart: string;
    pngAlt: string;
  };
}) {
  const [unit, setUnit] = useState<TreadmillSpeedUnit>("mph");
  const [direction, setDirection] = useState<Direction>("speed_to_pace");
  const [speedText, setSpeedText] = useState("6.5");
  const [incline, setIncline] = useState(1);
  const [paceMin, setPaceMin] = useState("8");
  const [paceSec, setPaceSec] = useState("00");

  const speedVal = Number(speedText);
  const validSpeed = Number.isFinite(speedVal) && speedVal > 0 ? speedVal : null;
  const rawSecPerKm =
    validSpeed != null ? treadmillToRoadPaceSecPerKm(validSpeed, unit, 0) : null;
  const roadSecPerKm =
    direction === "speed_to_pace"
      ? validSpeed != null
        ? treadmillToRoadPaceSecPerKm(validSpeed, unit, incline)
        : null
      : (() => {
          const m = Number(paceMin || 0);
          const s = Number(paceSec || 0);
          if (!Number.isFinite(m) || !Number.isFinite(s) || m < 0 || s < 0 || s >= 60) {
            return null;
          }
          const total = m * 60 + s;
          if (total <= 0) return null;
          return unit === "mph" ? total / KM_PER_MILE : total;
        })();

  const requiredTreadmillSpeed =
    direction === "pace_to_speed" && roadSecPerKm != null
      ? roadPaceToTreadmillSpeed(roadSecPerKm, incline, unit)
      : validSpeed;

  const speedTable = buildTreadmillSpeedTable(unit);
  const inclineMatrix = buildTreadmillInclineMatrix(unit);

  const switchUnit = (next: TreadmillSpeedUnit) => {
    if (next === unit) return;
    if (validSpeed != null) {
      const kph = speedToKph(validSpeed, unit);
      const converted = next === "mph" ? kph / KM_PER_MILE : kph;
      setSpeedText(converted.toFixed(1));
    }
    if (roadSecPerKm != null) {
      const nextPaceSec =
        next === "mph" ? roadSecPerKm * KM_PER_MILE : roadSecPerKm;
      const rounded = Math.round(nextPaceSec);
      setPaceMin(String(Math.floor(rounded / 60)));
      setPaceSec(String(rounded % 60).padStart(2, "0"));
    }
    setUnit(next);
  };

  const raceTime = (km: number) => {
    if (roadSecPerKm == null) return "—";
    const sec = solveTimeSec(km, roadSecPerKm);
    return sec != null ? formatClock(sec) : "—";
  };

  return (
    <>
      <div className={styles.workbench}>
        <section className={styles.panel} aria-labelledby="treadmill-calc-title">
          <div className={styles.panelHead}>
            <h2 id="treadmill-calc-title" className={styles.panelTitle}>
              {copy.converterTitle}
            </h2>
            <ToolChoiceGroup
              value={unit}
              onValueChange={(next) => switchUnit(next as TreadmillSpeedUnit)}
              label="Unit"
              options={[
                { value: "mph", label: "mph" },
                { value: "kph", label: "km/h" },
              ]}
            />
          </div>

          <div className={styles.modeTabs} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={direction === "speed_to_pace"}
              className={styles.modeTab}
              data-active={direction === "speed_to_pace" || undefined}
              onClick={() => setDirection("speed_to_pace")}
            >
              {copy.speedToPace}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={direction === "pace_to_speed"}
              className={styles.modeTab}
              data-active={direction === "pace_to_speed" || undefined}
              onClick={() => setDirection("pace_to_speed")}
            >
              {copy.paceToSpeed}
            </button>
          </div>

          {direction === "speed_to_pace" ? (
            <Field className="gap-1.5">
              <FieldLabel htmlFor="treadmill-speed">
                {copy.speedLabel} ({unit === "mph" ? "mph" : "km/h"})
              </FieldLabel>
              <Input
                id="treadmill-speed"
                inputMode="decimal"
                value={speedText}
                onChange={(e) => setSpeedText(e.target.value)}
                placeholder={unit === "mph" ? "6.5" : "10.5"}
              />
            </Field>
          ) : (
            <Field className="gap-1.5">
              <FieldLabel htmlFor="treadmill-pace-min">
                {copy.roadPaceLabel} ({unit === "mph" ? "min/mile" : "min/km"})
              </FieldLabel>
              <div className={styles.paceInputs}>
                <Input
                  id="treadmill-pace-min"
                  inputMode="numeric"
                  aria-label={copy.minutes}
                  value={paceMin}
                  onChange={(e) => setPaceMin(e.target.value)}
                  placeholder="8"
                />
                <Input
                  id="treadmill-pace-sec"
                  inputMode="numeric"
                  aria-label={copy.seconds}
                  value={paceSec}
                  onChange={(e) => setPaceSec(e.target.value)}
                  placeholder="00"
                />
              </div>
            </Field>
          )}

          <div className={styles.inclineRow}>
            <div className={styles.inclineHead}>
              <label htmlFor="treadmill-incline">{copy.inclineLabel}</label>
              <span className={styles.inclineValue}>{incline.toFixed(1)}%</span>
            </div>
            <input
              id="treadmill-incline"
              type="range"
              min={0}
              max={12}
              step={0.5}
              value={incline}
              onChange={(e) => setIncline(clampIncline(Number(e.target.value)))}
              className={styles.rangeInput}
            />
          </div>
        </section>

        <div className={styles.resultsCol} aria-live="polite">
          <div className={styles.resultGrid}>
            {direction === "pace_to_speed" ? (
              <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
                <span className={styles.metricLabel}>{copy.setSpeed}</span>
                <strong className={styles.metricValue}>
                  {requiredTreadmillSpeed != null
                    ? `${requiredTreadmillSpeed.toFixed(1)} ${unit === "mph" ? "mph" : "km/h"}`
                    : "—"}
                </strong>
                <span className={styles.metricSub}>@ {incline.toFixed(1)}% incline</span>
              </div>
            ) : null}
            <div
              className={`${styles.metricCard} ${
                direction === "speed_to_pace" ? styles.metricCardPrimary : ""
              }`}
            >
              <span className={styles.metricLabel}>{copy.equivMile}</span>
              <strong className={styles.metricValue}>
                {roadSecPerKm != null
                  ? formatPaceClock(roadSecPerKm * KM_PER_MILE)
                  : "—"}
              </strong>
              <span className={styles.metricSub}>min/mile ({incline.toFixed(1)}% eq.)</span>
            </div>
            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>{copy.equivKm}</span>
              <strong className={styles.metricValue}>
                {roadSecPerKm != null ? formatPaceClock(roadSecPerKm) : "—"}
              </strong>
              <span className={styles.metricSub}>min/km ({incline.toFixed(1)}% eq.)</span>
            </div>
            {direction === "speed_to_pace" && rawSecPerKm != null ? (
              <div className={styles.metricCard}>
                <span className={styles.metricLabel}>{copy.rawPace}</span>
                <strong className={styles.metricValue}>
                  {unit === "mph"
                    ? formatPaceClock(rawSecPerKm * KM_PER_MILE)
                    : formatPaceClock(rawSecPerKm)}
                </strong>
                <span className={styles.metricSub}>
                  0% belt ({unit === "mph" ? "min/mile" : "min/km"})
                </span>
              </div>
            ) : null}
          </div>

          <dl className={styles.raceStrip}>
            <div>
              <dt>5K</dt>
              <dd>{raceTime(RACE_DISTANCES_KM["5k"])}</dd>
            </div>
            <div>
              <dt>10K</dt>
              <dd>{raceTime(RACE_DISTANCES_KM["10k"])}</dd>
            </div>
            <div>
              <dt>Half Marathon</dt>
              <dd>{raceTime(RACE_DISTANCES_KM.half)}</dd>
            </div>
            <div>
              <dt>Marathon</dt>
              <dd>{raceTime(RACE_DISTANCES_KM.marathon)}</dd>
            </div>
          </dl>
        </div>
      </div>

      <section id="speed-chart" className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2 className={styles.sectionTitle}>{copy.speedTableTitle}</h2>
            <p className={styles.sectionLead}>{copy.speedTableLead}</p>
          </div>
          <ToolChoiceGroup
            value={unit}
            onValueChange={(next) => switchUnit(next as TreadmillSpeedUnit)}
            label="Table unit"
            options={[
              { value: "mph", label: "mph" },
              { value: "kph", label: "km/h" },
            ]}
          />
        </div>
        <div className={styles.tableWrap} role="region" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{copy.colSpeed}</th>
                <th scope="col">{copy.colAltSpeed}</th>
                <th scope="col">{copy.colMile}</th>
                <th scope="col">{copy.colKm}</th>
                <th scope="col">5K</th>
                <th scope="col">10K</th>
                <th scope="col">Half</th>
                <th scope="col">Marathon</th>
              </tr>
            </thead>
            <tbody>
              {speedTable.map((row) => (
                <tr
                  key={row.speedLabel}
                  className={row.isWhole ? styles.wholeRow : undefined}
                >
                  <th scope="row">{row.speedLabel}</th>
                  <td>{row.altSpeedLabel}</td>
                  <td>{row.pacePerMile}</td>
                  <td>{row.pacePerKm}</td>
                  <td>{row.fiveK}</td>
                  <td>{row.tenK}</td>
                  <td>{row.half}</td>
                  <td>{row.marathon}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="incline-chart" className={styles.section}>
        <div>
          <h2 className={styles.sectionTitle}>{copy.inclineTableTitle}</h2>
          <p className={styles.sectionLead}>{copy.inclineTableLead}</p>
        </div>
        <div className={styles.tableWrap} role="region" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{copy.colSpeed}</th>
                {TREADMILL_INCLINE_COLUMNS.map((inc) => (
                  <th scope="col" key={inc}>
                    {inc}% incline
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inclineMatrix.map((row) => (
                <tr key={row.speedLabel}>
                  <th scope="row">{row.speedLabel}</th>
                  {row.paces.map((pace, idx) => (
                    <td key={`${row.speedLabel}-${TREADMILL_INCLINE_COLUMNS[idx]}`}>
                      {pace}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="printable-chart" className={styles.section}>
        <figure className={styles.chartFigure}>
          <Image
            src="/images/charts/treadmill-pace-chart-mph-to-min-mile.png"
            alt={copy.pngAlt}
            width={1200}
            height={874}
            unoptimized
            loading="lazy"
            className={styles.chartImage}
          />
          <div className={styles.chartFigureActions}>
            <figcaption className={styles.sectionLead}>{copy.pngAlt}</figcaption>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={
                  <a
                    href="/images/charts/treadmill-pace-chart-mph-to-min-mile.png"
                    download="treadmill-pace-chart-mph-to-min-mile.png"
                  />
                }
              >
                <Download className="size-4 shrink-0" aria-hidden />
                {copy.downloadPng}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="size-4 shrink-0" aria-hidden />
                {copy.printChart}
              </Button>
            </div>
          </div>
        </figure>
      </section>
    </>
  );
}
