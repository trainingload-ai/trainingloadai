import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { localePrefix } from "@/lib/locale-url";
import {
  getRacePaceGoals,
  PACE_RACE_KEYS,
  PACE_SOURCES,
} from "@/lib/running-pace-education";
import styles from "./running-pace-calculator.module.css";

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`${styles.section} ${styles.educationSection}`}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

const CHART_CARD_TARGETS: Record<
  (typeof PACE_RACE_KEYS)[number],
  { enHref: string; localQuery: string; sampleGoal: string }
> = {
  "5k": {
    enHref: "/pace-charts/5k",
    localQuery: "solve=time&race=5k&pm=5&ps=00&chart=5k",
    sampleGoal: "25:00",
  },
  "10k": {
    enHref: "/pace-charts/10k",
    localQuery: "solve=time&race=10k&pm=5&ps=00&chart=10k",
    sampleGoal: "50:00",
  },
  half: {
    enHref: "/pace-charts/half-marathon",
    localQuery: "solve=time&race=half&pm=5&ps=41&chart=half",
    sampleGoal: "2:00:00",
  },
  marathon: {
    enHref: "/pace-charts/marathon",
    localQuery: "solve=time&race=marathon&pm=5&ps=41&chart=marathon",
    sampleGoal: "4:00:00",
  },
};

export async function PaceEducation({ lang }: { lang: string }) {
  const t = await getTranslations({
    locale: lang,
    namespace: "runningPaceCalculator.page.education",
  });
  const prefix = localePrefix(lang);

  return (
    <div className={styles.education}>
      <Section id="race-pace-charts" title={t("goals.title")}>
        <p>{t("goals.body")}</p>
        <div className={styles.chartCardGrid}>
          {PACE_RACE_KEYS.map((race) => {
            const goals = getRacePaceGoals(race);
            const target = CHART_CARD_TARGETS[race];
            const first = goals[0];
            const last = goals[goals.length - 1];
            return (
              <a
                key={race}
                rel={lang === "en" ? undefined : "nofollow"}
                href={
                  lang === "en"
                    ? target.enHref
                    : `${prefix}/running-pace-calculator?${target.localQuery}#splits`
                }
                className={styles.chartCard}
              >
                <span className={styles.chartCardTitle}>
                  {t(`goals.titles.${race}`)}
                </span>
                <span className={styles.chartCardMeta}>
                  <span>
                    {first.time} – {last.time}
                  </span>
                  <span data-unit="km">
                    {first.perKm} – {last.perKm} {t("conversion.km")}
                  </span>
                  <span data-unit="mi">
                    {first.perMile} – {last.perMile} {t("conversion.mile")}
                  </span>
                </span>
                <span className={styles.chartCardAction}>
                  {t("goals.cardAction", { time: target.sampleGoal })} →
                </span>
              </a>
            );
          })}
        </div>
        <p className={styles.note}>{t("goals.note")}</p>
        <p className={styles.note}>
          {t("sources.distances")}{" "}
          <a href={PACE_SOURCES.distances}>World Athletics</a>
        </p>
      </Section>
      <Section id="choose-a-running-tool" title={t("next.title")}>
        <p>{t("next.body")}</p>
        <div className={styles.toolLinks}>
          {lang === "en" ? (
            <Link href="/race-pace-conversion-chart">
              Full min/km to min/mile conversion chart →
            </Link>
          ) : null}
          <a href={`${prefix}/vdot-calculator`}>{t("next.vdot")} →</a>
          <a href={`${prefix}/race-time-predictor`}>{t("next.predictor")} →</a>
          <a href={`${prefix}/docs/metrics/pace/zones`}>{t("next.zones")} →</a>
        </div>
      </Section>
    </div>
  );
}
