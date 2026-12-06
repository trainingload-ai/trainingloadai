"use client";

import type { ReactNode } from "react";
import styles from "./interactive-pace-chart-table.module.css";

export type PaceChartUnitMode = "km" | "mi" | "both";

export type PaceChartTableRow = {
  id: string;
  finishTime: string;
  pacePerKm: string;
  pacePerMile: string;
  splits?: readonly string[];
  badge?: string;
  href?: string;
};

export function InteractivePaceChartTable({
  caption,
  rows,
  splitHeaders = [],
  unitMode = "both",
  highlightTimes = [],
  labels,
  onSelectRow,
  renderAction,
}: {
  caption: string;
  rows: readonly PaceChartTableRow[];
  splitHeaders?: readonly string[];
  unitMode?: PaceChartUnitMode;
  highlightTimes?: readonly string[];
  labels: {
    finishTime: string;
    pacePerKm: string;
    pacePerMile: string;
    action?: string;
  };
  onSelectRow?: (row: PaceChartTableRow) => void;
  renderAction?: (row: PaceChartTableRow) => ReactNode;
}) {
  const highlighted = new Set(highlightTimes);
  const showKm = unitMode === "km" || unitMode === "both";
  const showMi = unitMode === "mi" || unitMode === "both";
  const showAction = Boolean(renderAction);

  return (
    <div className={styles.wrap} role="region" tabIndex={0} aria-label={caption}>
      <table className={styles.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{labels.finishTime}</th>
            {showKm ? <th scope="col">{labels.pacePerKm}</th> : null}
            {showMi ? <th scope="col">{labels.pacePerMile}</th> : null}
            {splitHeaders.map((header) => (
              <th scope="col" key={header}>
                {header}
              </th>
            ))}
            {showAction ? <th scope="col">{labels.action ?? ""}</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isHighlighted = highlighted.has(row.finishTime);
            return (
              <tr
                key={row.id}
                className={isHighlighted ? styles.highlighted : undefined}
                data-highlighted={isHighlighted || undefined}
                onClick={onSelectRow ? () => onSelectRow(row) : undefined}
              >
                <th scope="row">
                  <span className={styles.finishCell}>
                    {row.href ? (
                      <a href={row.href} className={styles.rowLink}>
                        {row.finishTime}
                      </a>
                    ) : (
                      row.finishTime
                    )}
                    {row.badge ? (
                      <span className={styles.badge}>{row.badge}</span>
                    ) : null}
                  </span>
                </th>
                {showKm ? <td>{row.pacePerKm}</td> : null}
                {showMi ? <td>{row.pacePerMile}</td> : null}
                {splitHeaders.map((header, index) => (
                  <td key={`${row.id}-${header}`}>{row.splits?.[index] ?? "—"}</td>
                ))}
                {showAction ? <td>{renderAction?.(row)}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
