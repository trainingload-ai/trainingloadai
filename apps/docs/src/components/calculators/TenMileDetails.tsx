import Link from "next/link";
import { KM_PER_MILE, RACE_DISTANCES_KM, formatClock } from "@/lib/running-pace";
import { buildRaceChartRows } from "@/lib/pace-charts";
import styles from "@/app/[lang]/(home)/pace-charts/pace-charts.module.css";

const TEN_MILES_KM = 10 * KM_PER_MILE;
const RIEGEL_TEN_MILE_TO_HALF = Math.pow(
  RACE_DISTANCES_KM.half / TEN_MILES_KM,
  1.06,
);

export function TenMileDetails() {
  const examples = buildRaceChartRows("10-miles").filter((row) =>
    [3600, 4200, 4800, 5400, 6000].includes(row.timeSec),
  );
  return (
    <>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>
          10 miles vs. 10K: exact distance conversion
        </h2>
        <p className={styles.sectionLead}>
          A 10-mile race covers 16.09344 kilometers (16,093 meters), making it a
          popular spring tune-up distance for half marathons. Do not confuse it
          with a <Link href="/pace-charts/10k">10K (6.21 miles)</Link> or a{" "}
          <Link href="/pace-charts/15k">15K (9.32 miles)</Link>.
        </p>
        <p className={styles.sectionLead}>
          Because 10 miles is an exact integer in miles, every whole-minute mile
          pace produces a clean finish time: 6:00/mi finishes in 1:00:00,
          7:00/mi in 1:10:00, 8:00/mi in 1:20:00, 9:00/mi in 1:30:00, and
          10:00/mi in 1:40:00.
        </p>
      </section>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>
          Average 10-mile finish times &amp; half marathon equivalency
        </h2>
        <p className={styles.sectionLead}>
          Use the table below to compare common 10-mile milestones with their
          Riegel-equivalent{" "}
          <Link href="/pace-charts/half-marathon">half marathon</Link> finish
          times. Estimates assume comparable fitness, course profile, and race
          conditions.
        </p>
        <div
          className={styles.tableWrap}
          role="region"
          tabIndex={0}
          aria-label="10-mile to half marathon equivalency table"
        >
          <table className={styles.table}>
            <caption className="sr-only">
              Popular 10-mile finish times with pace and equivalent half
              marathon estimate
            </caption>
            <thead>
              <tr>
                <th scope="col">10-Mile Finish</th>
                <th scope="col">Pace · min/mile</th>
                <th scope="col">Pace · min/km</th>
                <th scope="col">Half Marathon Eq.</th>
              </tr>
            </thead>
            <tbody>
              {examples.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.finishTime}</th>
                  <td>{row.pacePerMile} /mi</td>
                  <td>{row.pacePerKm} /km</td>
                  <td>{formatClock(row.timeSec * RIEGEL_TEN_MILE_TO_HALF)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.sectionLead}>
          Want a personalized projection across 5K, 10K, half marathon, and
          marathon? Try the{" "}
          <Link href="/race-time-predictor">race time predictor</Link> or build
          training zones with the{" "}
          <Link href="/vdot-calculator">VDOT calculator</Link>.
        </p>
      </section>
    </>
  );
}

export function TenMilePrintChart() {
  return (
    <section
      className={styles.printSheet}
      aria-label="Printable 10-mile pace chart"
    >
      <h2>10 Mile Pace Chart · 10 Miles = 16.09 km</h2>
      <p>
        Constant-pace reference · min/mile and min/km · 5-mile and 10K
        checkpoints
      </p>
      <table className={styles.table}>
        <caption className="sr-only">
          Complete printable 10-mile pace chart
        </caption>
        <thead>
          <tr>
            {[
              "Finish",
              "min/mile",
              "min/km",
              "5-Mile",
              "10K",
              "mph",
              "km/h",
            ].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buildRaceChartRows("10-miles").map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.finishTime}</th>
              <td>{row.pacePerMile}</td>
              <td>{row.pacePerKm}</td>
              {row.splits.map((time, i) => (
                <td key={i}>{time}</td>
              ))}
              <td>{(3600 / row.secPerKm / KM_PER_MILE).toFixed(2)}</td>
              <td>{(3600 / row.secPerKm).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Times assume a constant pace; they are not race predictions.
        <br />
        trainingload.ai/pace-charts/10-miles
      </p>
    </section>
  );
}
