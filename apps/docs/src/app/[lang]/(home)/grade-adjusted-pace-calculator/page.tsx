import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import {
  ToolFaqSection,
  ToolPageMain,
  ToolRelatedLinks,
  ToolSection,
} from "@/components/ToolPageLayout";
import {
  gradeFactors,
  roundSeconds,
  segmentPace,
} from "@/lib/grade-adjusted-pace";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { formatPaceClock } from "@/lib/running-pace";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeFaqItems,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { GradePaceClient } from "./client";
import styles from "./grade.module.css";

const path = "/grade-adjusted-pace-calculator";
const chart = "/images/charts/grade-adjusted-pace-gap-curve-chart.png";
const site = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const url = site + path;
const namespace = "gradeAdjustedPaceCalculator";
type Props = { params: Promise<{ lang: string }> };

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();
  const t = await getTranslations({ locale: lang, namespace });
  const title = t("metadata.title");
  const description = t("metadata.description");
  const image = site + "/og/grade-adjusted-pace-calculator.png";
  return {
    title,
    description,
    keywords: t.raw("metadata.keywords"),
    robots: robotsForPublicPath(lang, path),
    alternates: {
      canonical: url,
      languages: absoluteAlternatesForPath(site, path),
    },
    openGraph: {
      title,
      description,
      type: "website",
      url,
      images: [
        { url: image, width: 1200, height: 630, alt: t("metadata.imageAlt") },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

const related = {
  gap: "/docs/metrics/pace/grade-adjusted-pace",
  heat: "/heat-adjusted-pace-calculator",
  altitude: "/altitude-pace-calculator",
  treadmill: "/treadmill-pace-calculator",
  pace: "/running-pace-calculator",
  ngp: "/docs/metrics/pace/normalized-graded-pace",
  race: "/race-time-predictor",
  all: "/tools",
};
const grades = [-15, -10, -6, -3, 0, 2, 4, 6, 8, 10, 12, 15];

export default async function GradePacePage({ params }: Props) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  const t = await getTranslations({ locale: lang, namespace });
  const tIntro = await getTranslations({ locale: lang, namespace: "toolIntro" });
  const name = t("page.title");
  const description = t("metadata.description");
  const appId = schemaId(url, "app");
  const items = normalizeFaqItems(t.raw("page.faq"));
  const crumbs = [
    { name: t("page.home"), item: site + "/" },
    { name: t("page.tools"), item: site + "/tools" },
    { name: t("page.name"), item: url },
  ];
  const graph = schemaGraph([
    webPageSchema({
      id: schemaId(url, "webpage"),
      url,
      name,
      description,
      lang,
      mainEntityId: appId,
      primaryImageUrl: site + chart,
    }),
    webApplicationSchema({
      id: appId,
      url,
      name,
      description,
      applicationCategory: "HealthApplication",
    }),
    breadcrumbSchema({ id: schemaId(url, "breadcrumb"), items: crumbs }),
    faqPageSchema({
      id: schemaId(url, "faq"),
      mainEntity: normalizeSchemaFaqItems(items),
    }),
  ]);

  return (
    <ToolPageMain>
      <JsonLd id="grade-pace-structured-data" data={graph} />
      <header className="mx-auto grid max-w-3xl justify-items-center gap-2 text-center sm:gap-3">
        <nav
          aria-label={t("page.breadcrumb")}
          className="flex flex-wrap justify-center gap-2 text-xs text-muted-foreground"
        >
          <Link href="/" className="hover:underline">
            {crumbs[0].name}
          </Link>
          <span aria-hidden>/</span>
          <Link href="/tools" className="hover:underline">
            {crumbs[1].name}
          </Link>
          <span aria-hidden>/</span>
          <span>{crumbs[2].name}</span>
        </nav>
        <h1 className="font-display text-2xl font-bold tracking-tight text-balance sm:text-4xl">
          {name}
        </h1>
        <ToolIntroToggle
          align="center"
          expandLabel={tIntro("expand")}
          collapseLabel={tIntro("collapse")}
        >
          {t("page.subtitle")}
        </ToolIntroToggle>
      </header>

      <GradePaceClient />

      <ToolSection
        id="chart"
        title={t("page.chart.title")}
        description={t("page.chart.lead")}
      >
        <div
          className={styles.scroll}
          tabIndex={0}
          role="region"
          aria-label={t("page.chart.caption")}
        >
          <table>
            <caption className="sr-only">{t("page.chart.caption")}</caption>
            <thead>
              <tr>
                <th rowSpan={2} scope="col">
                  {t("page.chart.grade")}
                </th>
                <th colSpan={3} scope="colgroup">
                  {t("page.chart.empirical")}
                </th>
                <th colSpan={3} scope="colgroup">
                  {t("page.chart.minetti")}
                </th>
              </tr>
              <tr>
                {["factor", "km", "mi", "factor", "km", "mi"].map((key, i) => (
                  <th key={i} scope="col">
                    {t("page.chart." + key)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grades.map((grade) => {
                const { empirical, minetti } = gradeFactors(grade);
                return (
                  <tr key={grade}>
                    <th scope="row">
                      {t("calculator.result.percent", {
                        grade: grade > 0 ? "+" + grade : grade,
                      })}
                    </th>
                    {[empirical, minetti].flatMap((factor, i) => [
                      <td key={i + "factor"}>
                        {t("calculator.result.multiple", {
                          value: factor.toFixed(4),
                        })}
                      </td>,
                      ...[300, 480].map((seconds) => (
                        <td key={i + "-" + seconds}>
                          {formatPaceClock(
                            roundSeconds(segmentPace(seconds, factor, "hill")),
                          )}
                        </td>
                      )),
                    ])}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ToolSection>

      <ToolSection id="models" title={t("page.models.title")}>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="grid gap-4 leading-relaxed">
            <p>{t("page.models.comparison")}</p>
            <p>{t("page.models.example")}</p>
            <p>{t("page.models.lab")}</p>
            <p className="font-mono text-sm">{t("page.models.formula")}</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm underline underline-offset-4">
              <a href="https://support.strava.com/en-us/articles/15402117-what-is-grade-adjusted-pace-gap-on-strava">
                {t("page.models.strava")}
              </a>
              <a href="https://iris.unibs.it/bitstream/11379/540545/1/Minetti%20JAP%202002.pdf">
                {t("page.models.minetti")}
              </a>
            </div>
          </div>
          <figure className="grid gap-2">
            <Image
              src={chart}
              alt={t("page.chart.alt")}
              width={1200}
              height={900}
              unoptimized
              className="h-auto w-full"
            />
            <figcaption>
              <a
                className="text-sm underline underline-offset-4"
                href={chart}
                download
              >
                {t("page.chart.download")}
              </a>
            </figcaption>
          </figure>
        </div>
      </ToolSection>

      <ToolSection id="pacing" title={t("page.use.title")}>
        <div className="grid gap-6 md:grid-cols-3">
          {[
            ["hills", "split"],
            ["trail", "course"],
            ["treadmill", "incline"],
          ].map(([heading, body]) => (
            <div key={heading} className="space-y-2">
              <h3 className="font-display text-xl font-semibold">
                {t("page.use." + heading)}
              </h3>
              <p className="leading-relaxed text-muted-foreground">
                {t("page.use." + body)}
              </p>
            </div>
          ))}
        </div>
      </ToolSection>
      <ToolFaqSection title={t("page.faqTitle")} items={items} />
      <ToolRelatedLinks
        title={t("page.related.title")}
        links={Object.entries(related).map(([key, href]) => ({
          href,
          label: t("page.related." + key),
        }))}
      />
    </ToolPageMain>
  );
}
