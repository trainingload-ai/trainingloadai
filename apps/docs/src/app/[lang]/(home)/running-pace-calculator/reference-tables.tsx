import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { paceRows, targetRows } from "@/lib/pace-reference-tables";
import {
  formatClock,
  formatPaceClock,
  RACE_DISTANCES_KM,
} from "@/lib/running-pace";
import styles from "./references.module.css";

function ReferenceTable({
  id,
  title,
  note,
  columns,
  children,
}: {
  id: string;
  title: string;
  note: string;
  columns: string[];
  children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <h2 id={id}>{title}</h2>
      <p>{note}</p>
      <div
        role="region"
        aria-labelledby={id}
        tabIndex={0}
        className={styles.wrap}
      >
        <table className={styles.table}>
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}

type Goal = (typeof targetRows)[number];
type Row = Goal | (typeof paceRows)[number];

export function PaceReferenceTables({
  distanceKm,
  secPerKm,
  onSelect,
}: {
  distanceKm?: number;
  secPerKm?: number;
  onSelect: (secPerKm: number, goal?: Goal) => void;
}) {
  const t = useTranslations("paceReferenceTables.client");
  const unit = useTranslations("runningPaceCalculator.client.comparison");
  const row = (entry: Row) => {
    const goal = "targetSec" in entry ? entry : undefined;
    const pace = t("paceValue", { pace: formatPaceClock(entry.secPerKm) });
    const label = goal
      ? t(
          goal.distanceKm === RACE_DISTANCES_KM.marathon
            ? "marathonTime"
            : "halfTime",
          {
            time: formatClock(goal.targetSec),
          },
        )
      : pace;
    const active =
      secPerKm != null &&
      Math.abs(secPerKm - entry.secPerKm) < 0.000002 &&
      (!goal || distanceKm === goal.distanceKm);
    return (
      <tr key={label} data-active={active || undefined}>
        <th scope="row">
          <button
            type="button"
            aria-label={t("useRow", { value: label })}
            aria-current={active || undefined}
            onClick={() => onSelect(entry.secPerKm, goal)}
          >
            {label}
          </button>
        </th>
        {goal && <td>{pace}</td>}
        <td>
          {entry.speedKmh.toFixed(1)} {unit("kmh")}
        </td>
        {entry.elapsed.map((seconds) => (
          <td key={seconds}>{formatClock(seconds)}</td>
        ))}
        {goal?.distanceKm === RACE_DISTANCES_KM.half && (
          <>
            <td>{t("missing")}</td>
            <td>{t("missing")}</td>
          </>
        )}
      </tr>
    );
  };

  const columns = ["pace", "speed", "five", "ten", "half"];
  return (
    <>
      <ReferenceTable
        id="pace-targets"
        title={t("targets")}
        note={t("targetNote")}
        columns={["target", ...columns, "thirty", "forty"].map((key) => t(key))}
      >
        {targetRows.map(row)}
      </ReferenceTable>
      <ReferenceTable
        id="pace-equivalents"
        title={t("paces")}
        note={t("paceNote")}
        columns={[...columns, "full"].map((key) => t(key))}
      >
        {paceRows.map(row)}
      </ReferenceTable>
    </>
  );
}
