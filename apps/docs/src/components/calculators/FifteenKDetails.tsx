import Link from "next/link";
import { KM_PER_MILE } from "@/lib/running-pace";
import { buildRaceChartRows } from "@/lib/pace-charts";
import styles from "@/app/[lang]/(home)/pace-charts/pace-charts.module.css";

export function FifteenKDetails() {
  const examples = buildRaceChartRows("15k").filter((row) =>
    [3600, 4500, 5400, 6300].includes(row.timeSec),
  );
  return (
    <>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>How many miles is a 15K?</h2>
        <p className={styles.sectionLead}>
          A 15K race covers 15,000 meters: 15 ÷ 1.609344 = 9.320568 miles. That
          is 37.5 laps of a standard 400-meter track in lane one. A{" "}
          <Link href="/pace-charts/10k">10K is 6.21 miles</Link>; a{" "}
          <Link href="/pace-charts/half-marathon">
            half marathon is 13.11 miles
          </Link>
          . A 15K sits between them and covers about 71% of the half marathon
          distance.
        </p>
        <p className={styles.sectionLead}>
          For mile splits, the first nine segments are one mile each. The final
          segment is 0.320568 mile. The calculator uses the full distance and
          only rounds display values, so the final cumulative time matches your
          goal.
        </p>
      </section>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>
          15K finish times: choosing a realistic goal
        </h2>
        <p className={styles.sectionLead}>
          There is no single average 15K time that describes every age,
          experience level and race field. The examples below are arithmetic
          pace references, rather than beginner, advanced or male/female
          standards. Choose a goal using recent training or a comparable race
          result.
        </p>
        <div
          className={styles.tableWrap}
          role="region"
          tabIndex={0}
          aria-label="15K goal time examples"
        >
          <table className={styles.table}>
            <caption className="sr-only">
              Illustrative 15K goals, not population averages
            </caption>
            <thead>
              <tr>
                <th scope="col">Finish time</th>
                <th scope="col">Pace · min/km</th>
                <th scope="col">Pace · min/mile</th>
              </tr>
            </thead>
            <tbody>
              {examples.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.finishTime}</th>
                  <td>{row.pacePerKm}</td>
                  <td>{row.pacePerMile}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.sectionLead}>
          Use the <Link href="/race-time-predictor">race time predictor</Link>{" "}
          to compare a recent 15K result with a half marathon or marathon
          estimate, or calculate{" "}
          <Link href="/vdot-calculator">VDOT training paces</Link>. Predictions
          depend on comparable fitness, training and conditions.
        </p>
      </section>
    </>
  );
}

export function FifteenKPrintChart() {
  return (
    <section
      className={styles.printSheet}
      aria-label="Printable 15K pace chart"
    >
      <h2>15K Pace Chart · 15 km = 9.32 miles</h2>
      <p>
        Constant-pace reference · min/km and min/mile · 5K and 10K checkpoints
      </p>
      <table className={styles.table}>
        <caption className="sr-only">Complete printable 15K pace chart</caption>
        <thead>
          <tr>
            {["Finish", "min/mile", "min/km", "5K", "10K", "mph", "km/h"].map(
              (label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {buildRaceChartRows("15k").map((row) => (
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
        trainingload.ai/pace-charts/15k
      </p>
    </section>
  );
}
