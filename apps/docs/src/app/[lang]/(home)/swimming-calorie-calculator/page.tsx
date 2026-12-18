import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  CHART_STROKES,
  CHART_WEIGHTS,
  POOL_METERS,
  SWIM_MET,
  poolSwim,
  swimCalories,
  type Pool,
} from "@/lib/swimming-calories";
import { SwimmingCalorieCalculatorClient } from "./client";
import styles from "../stationary-bike-calorie-calculator/stationary-bike-calorie-calculator.module.css";

const SITE_URL = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const PATH = "/swimming-calorie-calculator";
const PAGE_URL = SITE_URL + PATH;
const CHART = "/images/charts/swimming-calories-burned-by-stroke-chart.png";
const POOLS = Object.keys(POOL_METERS) as Pool[];
type Props = { params: Promise<{ lang: string }> };

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();
  const t = await getTranslations({
    locale: lang,
    namespace: "swimmingCalorieCalculator.metadata",
  });
  const seo = optimizeSeoText({
    locale: lang,
    context: "calculator",
    title: t("title"),
    description: t("description"),
  });
  const image = SITE_URL + "/og/swimming-calorie-calculator.png";
  return {
    ...seo,
    keywords: t.raw("keywords"),
    robots: robotsForPublicPath(lang, PATH),
    alternates: {
      canonical: PAGE_URL,
      languages: absoluteAlternatesForPath(SITE_URL, PATH),
    },
    openGraph: {
      ...seo,
      type: "website",
      locale: openGraphLocale(lang),
      url: PAGE_URL,
      images: [{ url: image, width: 1200, height: 630, alt: seo.title }],
    },
    twitter: { ...seo, card: "summary_large_image", images: [image] },
  };
}

export default async function SwimmingCalorieCalculatorPage({ params }: Props) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  const [t, client, ld, meta, tIntro] = await Promise.all([
    getTranslations({
      locale: lang,
      namespace: "swimmingCalorieCalculator.page",
    }),
    getTranslations({
      locale: lang,
      namespace: "swimmingCalorieCalculator.client",
    }),
    getTranslations({
      locale: lang,
      namespace: "swimmingCalorieCalculator.jsonLd",
    }),
    getTranslations({
      locale: lang,
      namespace: "swimmingCalorieCalculator.metadata",
    }),
    getTranslations({
      locale: lang,
      namespace: "toolIntro",
    }),
  ]);
  const faqs = normalizeFaqItems(t.raw("faq.items"));
  const related = t.raw("related.items") as { href: string; label: string }[];
  const appId = schemaId(PAGE_URL, "app");
  const common = {
    url: PAGE_URL,
    name: t("title"),
    description: meta("description"),
  };
  const graph = schemaGraph([
    webPageSchema({
      ...common,
      id: schemaId(PAGE_URL, "webpage"),
      lang,
      mainEntityId: appId,
      primaryImageUrl: SITE_URL + CHART,
    }),
    webApplicationSchema({
      ...common,
      id: appId,
      applicationCategory: ld("applicationCategory"),
      featureList: normalizeFeatureList(ld.raw("featureList")),
    }),
    breadcrumbSchema({
      id: schemaId(PAGE_URL, "breadcrumb"),
      items: [
        { name: ld("breadcrumb.home"), item: SITE_URL + "/" },
        { name: ld("breadcrumb.tools"), item: SITE_URL + "/tools" },
        { name: ld("breadcrumb.current"), item: PAGE_URL },
      ],
    }),
    faqPageSchema({
      id: schemaId(PAGE_URL, "faq"),
      mainEntity: normalizeSchemaFaqItems(faqs),
    }),
  ]);

  const chartImage = (
    <Image
      className={styles.chartImage}
      src={CHART}
      alt={t("chart.alt")}
      width={1200}
      height={900}
      unoptimized
    />
  );
  return (
    <div lang="en" className={styles.page}>
      <JsonLd id="swimming-calorie-structured-data" data={graph} />
      <div className={styles.shell}>
        <header className={styles.header}>
          <nav className={styles.breadcrumb} aria-label={t("breadcrumbLabel")}>
            <Link href="/">{ld("breadcrumb.home")}</Link>
            <span aria-hidden="true">/</span>
            <Link href="/tools">{ld("breadcrumb.tools")}</Link>
            <span aria-hidden="true">/</span>
            <span>{ld("breadcrumb.current")}</span>
          </nav>
          <h1>{t("title")}</h1>
          <ToolIntroToggle
            align="center"
            expandLabel={tIntro("expand")}
            collapseLabel={tIntro("collapse")}
          >
            {t("subtitle")}
          </ToolIntroToggle>
        </header>
        <SwimmingCalorieCalculatorClient />
        <section id="calorie-chart" className={styles.section}>
          <h2 id="stroke-chart-title">{t("chart.title")}</h2>
          <p>{t("chart.lead")}</p>
          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="stroke-chart-title"
          >
            <table className={styles.table}>
              <caption className="sr-only">{t("chart.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("chart.stroke")}</th>
                  <th scope="col">{t("chart.met")}</th>
                  <th scope="col">{t("chart.time")}</th>
                  {CHART_WEIGHTS.map((kg) => (
                    <th scope="col" key={kg}>
                      {t("chart.weight", { kg })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...CHART_STROKES, "open_water_triathlon" as const].flatMap(
                  (stroke) =>
                    [30, 45, 60].map((minutes) => (
                      <tr
                        key={stroke + minutes}
                        data-highlight={
                          (stroke === "freestyle_moderate" && minutes === 45) ||
                          undefined
                        }
                      >
                        <th scope="row" className="max-w-48 !whitespace-normal">
                          {client(`strokes.${stroke}.label`)}
                        </th>
                        <td>{SWIM_MET[stroke].toFixed(1)}</td>
                        <td>{minutes}</td>
                        {CHART_WEIGHTS.map((kg) => (
                          <td key={kg}>
                            {Math.round(
                              swimCalories(stroke, kg, minutes).kcalGross,
                            ).toLocaleString("en-US")}
                          </td>
                        ))}
                      </tr>
                    )),
                )}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>
            {client("strokes.open_water_triathlon.detail")}
          </p>
          <details>
            <summary className="cursor-pointer font-medium">
              {t("chart.preview")}
            </summary>
            <figure className={styles.chartFigure}>
              {chartImage}
              <figcaption>
                <a href={CHART} download>
                  {t("chart.download")}
                </a>
              </figcaption>
            </figure>
          </details>
        </section>
        <section id="calories-per-lap" className={styles.section}>
          <h2 id="lap-chart-title">{t("pool.title")}</h2>
          <p>{t("pool.lead")}</p>
          <div
            className={styles.tableScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="lap-chart-title"
          >
            <table className={styles.table}>
              <caption className="sr-only">{t("pool.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("pool.weight")}</th>
                  <th scope="col">{t("pool.thousand")}</th>
                  {POOLS.map((pool) => (
                    <th scope="col" key={pool}>
                      {t("pool.lap", { pool: client(`fields.pools.${pool}`) })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CHART_WEIGHTS.map((kg) => (
                  <tr key={kg} data-highlight={kg === 70 || undefined}>
                    <th scope="row">{t("chart.weight", { kg })}</th>
                    <td>
                      {Math.round(
                        swimCalories("freestyle_moderate", kg, 20).kcalGross,
                      )}
                    </td>
                    {POOLS.map((pool) => {
                      const pace = pool === "25yd" ? 120 * 0.9144 : 120;
                      const lap = poolSwim(
                        "freestyle_moderate",
                        kg,
                        pool,
                        { lengths: 1 },
                        pace,
                      );
                      return <td key={pool}>{lap.kcalPerLength.toFixed(1)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>{t("pool.note")}</p>
        </section>
        <section id="formulas" className={styles.section}>
          <h2>{t("formula.title")}</h2>
          <div className={styles.formulaGrid}>
            <article className={styles.formulaCard}>
              <h3>{t("formula.gross")}</h3>
              <code className={styles.formulaBlock}>
                {t("formula.equation")}
              </code>
              <p>{t("formula.grossText")}</p>
            </article>
            <article className={styles.formulaCard}>
              <h3>{t("formula.net")}</h3>
              <code className={styles.formulaBlock}>
                {t("formula.netEquation")}
              </code>
              <p>{t("formula.netText")}</p>
            </article>
          </div>
          <p>{t("formula.technique")}</p>
          <p>{t("formula.sourceNote")}</p>
          <p>
            <a href="https://pacompendium.com/water-activities/">
              {t("formula.source")}
            </a>
          </p>
          <p>
            <a href="https://ijass.sports.re.kr/v.30/1/80/808">
              {t("formula.watches")}
            </a>
          </p>
        </section>
        <section id="faq" className={styles.section}>
          <h2>{t("faq.title")}</h2>
          <div className={styles.faqGrid}>
            {faqs.map(({ question, answer }) => (
              <article key={question} className={styles.faqItem}>
                <h3>{question}</h3>
                <p>{answer}</p>
              </article>
            ))}
          </div>
        </section>
        <nav className={styles.relatedGrid} aria-label={t("related.title")}>
          {related.map(({ href, label }) => (
            <TrackedLink
              key={href}
              href={href}
              className={styles.relatedLink}
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: "swimming_calorie_calculator",
                location: "swimming_calorie_related",
                href,
                label,
              }}
            >
              <span>{label}</span>
              <span aria-hidden="true">→</span>
            </TrackedLink>
          ))}
        </nav>
      </div>
      <div className={styles.printSheet} aria-hidden="true">
        {chartImage}
      </div>
    </div>
  );
}
