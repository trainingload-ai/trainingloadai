import { getTranslations } from "next-intl/server";
import { HYDRATION_DECISION_ROWS } from "@/lib/sweat-sodium";
import styles from "./SweatSodiumCalculator.module.css";

export async function RunningElectrolytesDecisionTable() {
  const t = await getTranslations({
    locale: "en",
    namespace: "runningElectrolytesCalculator.decisionTable",
  });

  return (
    <div
      className={`not-prose ${styles.tableWrapper}`}
      role="region"
      tabIndex={0}
      aria-label={t("regionLabel")}
    >
      <table className={styles.decisionTable}>
        <caption className={styles.visuallyHidden}>{t("caption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("columns.durationHeat")}</th>
            <th scope="col">{t("columns.strategy")}</th>
            <th scope="col">{t("columns.sodium")}</th>
            <th scope="col">{t("columns.fluid")}</th>
            <th scope="col">{t("columns.carbs")}</th>
          </tr>
        </thead>
        <tbody>
          {HYDRATION_DECISION_ROWS.map((row) => (
            <tr
              key={row.id}
              className={row.isHighlighted ? styles.highlightRow : undefined}
            >
              <th scope="row">{t(`rows.${row.id}.durationHeat`)}</th>
              <td>{t(`rows.${row.id}.strategy`)}</td>
              <td className={styles.numericCell}>
                {t(`rows.${row.id}.sodium`)}
              </td>
              <td className={styles.numericCell}>
                {t(`rows.${row.id}.fluid`)}
              </td>
              <td className={styles.numericCell}>
                {t(`rows.${row.id}.carbs`)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
