import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { TrackedLink } from "@/components/TrackedLink";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { TopographicContourBackdrop } from "@/components/endurance-hub/EnduranceHubPrimitives";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  COMMON_RACE_DISTANCES,
  PACE_CONVERSION_IMAGE,
  PACE_CONVERSION_PATH,
  buildPrintableConversionRows,
  buildUltra100kPaceRows,
} from "@/lib/pace-conversion";
import { KM_PER_MILE } from "@/lib/running-pace";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import {
  ConversionTable,
  PaceConversionClient,
  PrintConversionChart,
} from "./client";
import styles from "./pace-conversion.module.css";

const TITLE = "Race Pace Conversion Chart — min/km to min/mile & Speed (PDF)";
const H1 = "Race Pace Conversion Chart: min/km to min/mile";
const SHARE_IMAGE = "/og/race-pace-conversion-chart.png";
const siteUrl = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const pageUrl = `${siteUrl}${PACE_CONVERSION_PATH}`;
const printableRows = buildPrintableConversionRows();
const ultra100kRows = buildUltra100kPaceRows();

type UltraFaqItem = {
  question: string;
  answer: string;
  link?: { href: string; label: string };
};

type UltraRelatedItem = {
  href: string;
  label: string;
};

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();
  setRequestLocale(lang);
  const tMeta = await getTranslations({
    locale: "en",
    namespace: "racePaceConversionChart.metadata",
  });
  const description = tMeta("description");
  return {
    title: TITLE,
    description,
    robots: robotsForPublicPath(lang, PACE_CONVERSION_PATH),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, PACE_CONVERSION_PATH),
    },
    openGraph: {
      title: TITLE,
      description,
      type: "website",
      url: pageUrl,
      images: [
        {
          url: `${siteUrl}${SHARE_IMAGE}`,
          width: 1200,
          height: 630,
          alt: "Running pace equivalents: 5:00 min/km equals 8:03 min/mile, 12.00 km/h and 7.46 mph",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: TITLE,
      description,
      images: [`${siteUrl}${SHARE_IMAGE}`],
    },
  };
}

const faqs = [
  {
    question: "What is 5:00 min/km in min/mile?",
    answer:
      "5:00 min/km equals 8:03 min/mile, 12.00 km/h, or 7.46 mph. At that constant pace, 5K takes 25:00, 10K 50:00, a half marathon 1:45:29, and a marathon 3:30:59.",
  },
  {
    question: "What is an 8-minute mile in min/km?",
    answer:
      "8:00 min/mile equals 4:58 min/km, 12.07 km/h, or 7.50 mph. At that constant pace, 5K takes 24:51 and 10K takes 49:43. Finish times use the unrounded pace, so rounding does not build up over the distance.",
  },
  {
    question: "What is 5:30 min/km in min/mile?",
    answer:
      "5:30 min/km equals 8:51 min/mile, 10.91 km/h, or 6.78 mph. Read 5:30 as five minutes and thirty seconds, not 5.30 decimal minutes.",
  },
  {
    question: "How many miles is a 10K run?",
    answer:
      "A 10K run is 6.2137 miles, usually rounded to 6.21 miles. A half marathon is 21.0975 km (13.1094 miles), and a marathon is 42.195 km (26.2188 miles).",
  },
  {
    question: "How do I convert min/km to min/mile in my head?",
    answer:
      "Convert the pace to seconds, then multiply by about 1.61. For 5:00/km, 300 × 1.61 = 483 seconds, or 8:03/mile. The exact factor is 1.609344; divide by it to convert mile pace to kilometer pace.",
  },
  {
    question: "Is treadmill speed the same as outdoor road pace?",
    answer:
      "The unit conversion is the same: 12 km/h equals 5:00/km. The effort can differ because of air resistance, incline, calibration, and conditions. A 1% incline is a rough adjustment studied at certain running speeds, not a universal rule.",
    link: {
      href: "/treadmill-pace-calculator",
      label: "Treadmill pace and incline calculator",
    },
  },
];

export default async function PaceConversionPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  setRequestLocale(lang);
  const [tMeta, tUltra] = await Promise.all([
    getTranslations({
      locale: "en",
      namespace: "racePaceConversionChart.metadata",
    }),
    getTranslations({
      locale: "en",
      namespace: "racePaceConversionChart",
    }),
  ]);
  const description = tMeta("description");
  const ultraFaqs = (tUltra.raw("ultraFaqs") as UltraFaqItem[]) ?? [];
  const ultraRelated =
    (tUltra.raw("ultraRelatedLinks") as UltraRelatedItem[]) ?? [];
  const allFaqs: UltraFaqItem[] = [...faqs, ...ultraFaqs];

  const appId = schemaId(pageUrl, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: H1,
      description,
      lang,
      mainEntityId: appId,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: H1,
      description,
      applicationCategory: "SportsApplication",
      featureList: [
        "Convert min/km, min/mile, km/h and mph",
        "Compare constant-pace race finish times",
        "Search and filter the full pace conversion table",
        "Convert ultra distances including 50K, 50 miles, 100K (62.14 mi), and 100 miles",
        "Download a PNG chart or print an A4 PDF",
      ],
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: "Home", item: `${siteUrl}/` },
        { name: "Tools", item: `${siteUrl}/tools` },
        { name: "Race Pace Conversion Chart", item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(allFaqs),
    }),
  ]);
  return (
    <div className={styles.page}>
      <JsonLd id="pace-conversion-structured-data" data={jsonLd} />
      <header className={styles.heroHeader}>
        <TopographicContourBackdrop />
        <div className={styles.heroInner}>
          <nav className={styles.breadcrumb} aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <span aria-hidden="true">/</span>
            <Link href="/tools">Tools</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className={styles.breadcrumbCurrent}>
              Race Pace Conversion Chart
            </span>
          </nav>
          <h1 className={styles.heroTitle}>{H1}</h1>
          <div className={styles.heroSubtitleWrap}>
            <ToolIntroToggle align="center" className={styles.heroSubtitle}>
              Convert your running pace between kilometers and miles, find the
              equivalent speed, and compare race finish times. Save the chart
              for your next run.
            </ToolIntroToggle>
          </div>
          <nav className={styles.jumpLinks} aria-label="On this page">
            <a href="#converter">Converter</a>
            <a href="#conversion-chart">Full chart</a>
            <a href="#printable-chart">PNG & PDF</a>
            <a href="#race-distances">Race distances</a>
            <a href="#ultra-100k">{tUltra("ultra.jumpLabel")}</a>
          </nav>
        </div>
      </header>
      <div className={styles.shell}>
        <PaceConversionClient />

        <section id="printable-chart" className={styles.section}>
          <div className={styles.sectionHeading}>
            <h2>Printable pace conversion chart</h2>
            <div className={styles.actions}>
              <TrackedLink
                className={styles.textLink}
                href={PACE_CONVERSION_IMAGE}
                download
                eventName="tool_exported"
                eventProperties={{
                  tool_id: "race_pace_conversion_chart",
                  output_format: "png",
                }}
              >
                Download PNG ↓
              </TrackedLink>
              <PrintConversionChart />
            </div>
          </div>
          <p>
            A phone-friendly reference with {printableRows.length} selected
            paces from 3:00 to 8:00 min/km. Print the same selection on one A4
            page, or choose Save as PDF in your browser’s print dialog.
          </p>
          <figure className={styles.chartFigure}>
            <Image
              src={PACE_CONVERSION_IMAGE}
              width={1200}
              height={1600}
              sizes="(max-width: 680px) 100vw, 600px"
              alt="Race pace conversion chart with min/km, min/mile, km/h, mph, and 5K, 10K, half marathon and marathon finish times"
              className={styles.chartImage}
            />
            <figcaption>
              * Exact mile preset; kilometer pace is rounded for display. Times
              assume a constant pace. Use the full chart above for additional
              paces; the converter accepts values outside the chart’s range.
            </figcaption>
          </figure>
        </section>

        <section id="race-distances" className={styles.section}>
          <h2 id="race-distances-title">
            Common race distances: kilometers to miles
          </h2>
          <p>
            Divide kilometers by 1.609344 to get miles. Half marathon and
            marathon times use the exact distances of 21.0975 km and 42.195 km,
            even when distance labels are rounded.
          </p>
          <div
            className={styles.distanceScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="race-distances-title"
          >
            <table className={styles.table}>
              <caption className="sr-only">
                Common running distances in kilometers and miles
              </caption>
              <thead>
                <tr>
                  {[
                    "Race / distance",
                    "Kilometers (km)",
                    "Miles (mi)",
                    "Target pace chart",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMMON_RACE_DISTANCES.map((race) => (
                  <tr key={race.name}>
                    <th scope="row">{race.name}</th>
                    <td>{race.km.toFixed(2)}</td>
                    <td>{(race.km / KM_PER_MILE).toFixed(2)}</td>
                    <td>
                      {"chart" in race ? (
                        <a href={`/pace-charts/${race.chart}`}>
                          {race.name} pace chart →
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>
            Official race distances:{" "}
            <a href="https://worldathletics.org/disciplines/road-running/marathon">
              World Athletics
            </a>
            . The international mile is exactly 1.609344 km.
          </p>
        </section>

        <section id="ultra-100k" className={styles.section}>
          <h2 id="ultra-100k-title">{tUltra("ultra.title")}</h2>
          <p>{tUltra("ultra.directAnswer")}</p>
          <div
            className={styles.distanceScroll}
            tabIndex={0}
            role="region"
            aria-labelledby="ultra-100k-title"
          >
            <table className={styles.table}>
              <caption className="sr-only">{tUltra("ultra.tableCaption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tUltra("ultra.colGoalTime")}</th>
                  <th scope="col">{tUltra("ultra.colPaceKm")}</th>
                  <th scope="col">{tUltra("ultra.colPaceMi")}</th>
                  <th scope="col">{tUltra("ultra.colSpeedKph")}</th>
                  <th scope="col">{tUltra("ultra.colSpeedMph")}</th>
                </tr>
              </thead>
              <tbody>
                {ultra100kRows.map((row) => (
                  <tr key={row.hours}>
                    <th scope="row">
                      {tUltra("ultra.hoursLabel", { hours: row.hours })}
                    </th>
                    <td>{row.paceKm} /km</td>
                    <td>{row.paceMi} /mi</td>
                    <td>{row.speedKph} km/h</td>
                    <td>{row.speedMph} mph</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>
            {tUltra("ultra.trailNoteBefore")}{" "}
            <Link href="/grade-adjusted-pace-calculator">
              {tUltra("ultra.gapLinkLabel")}
            </Link>{" "}
            {tUltra("ultra.trailNoteMiddle")}{" "}
            <Link href="/hiking-calorie-calculator">
              {tUltra("ultra.hikingLinkLabel")}
            </Link>
            {tUltra("ultra.trailNoteAfter")}
          </p>
        </section>

        <section id="formulas" className={styles.section}>
          <h2>How to convert min/km to min/mile</h2>
          <div className={styles.formulaGrid}>
            <div>
              <h3>Min/km to min/mile</h3>
              <p>
                Convert minutes and seconds to total seconds, multiply by{" "}
                <strong>1.609344</strong>, then format the result as
                minutes:seconds.
              </p>
              <p className={styles.formula}>
                5:00/km → 300 × 1.609344 → 8:03/mile
              </p>
            </div>
            <div>
              <h3>Min/mile to min/km</h3>
              <p>
                Divide the pace in seconds per mile by <strong>1.609344</strong>
                . Round only the final display value, not the pace used to
                calculate finish times.
              </p>
              <p className={styles.formula}>
                8:00/mile → 480 ÷ 1.609344 → 4:58/km
              </p>
            </div>
            <div>
              <h3>Pace to speed: km/h and mph</h3>
              <p>
                Divide <strong>3,600</strong> by seconds per kilometer to get
                km/h, or by seconds per mile to get mph. To convert speed back
                to pace, divide 3,600 by that speed.
              </p>
              <p className={styles.formula}>
                5:00/km → 3,600 ÷ 300 → 12.00 km/h
              </p>
            </div>
          </div>
          <p>
            Need to calculate pace from a known distance and time? Use the{" "}
            <Link href="/running-pace-calculator">running pace calculator</Link>
            . For race-specific goals and splits, open the{" "}
            <Link href="/pace-charts">pace charts</Link>.
          </p>
        </section>

        <section id="faq" className={styles.section}>
          <h2>Pace conversion FAQ</h2>
          <div className={styles.faqGrid}>
            {allFaqs.map((faq) => (
              <div key={faq.question}>
                <h3>{faq.question}</h3>
                <p>{faq.answer}</p>
                {faq.link ? (
                  <a href={faq.link.href}>{faq.link.label} →</a>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section className={styles.section}>
          <h2>Put your pace into practice</h2>
          <p>
            Use your converted pace to plan splits, check training paces from a
            recent race, or explore a training plan for your next goal.
          </p>
          <div className={styles.relatedGrid}>
            {[
              ["/running-pace-calculator", "Running pace calculator"],
              ["/treadmill-pace-calculator", "Treadmill pace & incline"],
              ["/vdot-calculator", "VDOT training paces"],
              ["/pace-charts/half-marathon", "Half marathon pace chart"],
              ["/pace-charts/marathon", "Marathon pace chart"],
              ["/marathon-training-plan", "Marathon training plan"],
              ...ultraRelated.map(({ href, label }) => [href, label] as const),
            ].map(([href, label]) => (
              <TrackedLink
                key={href}
                href={href}
                className={styles.relatedLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  tool_id: "race_pace_conversion_chart",
                  location: "conversion_related",
                  label,
                }}
              >
                <span>{label}</span>
                <span aria-hidden="true">→</span>
              </TrackedLink>
            ))}
          </div>
        </section>
      </div>
      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="runningPaceCalculator.page.promo"
        variant="plan"
      />
      <section
        className={styles.printSheet}
        aria-label="Printable pace conversion chart"
      >
        <h2>Race pace conversion chart</h2>
        <p>min/km ↔ min/mile · km/h · mph · constant-pace race finish times</p>
        <ConversionTable
          rows={printableRows}
          caption="Selected running paces and race finish times for printing"
        />
        <p>
          * Exact mile preset; finish times use unrounded pace.
          <br />
          1 mile = 1.609344 km · Half marathon = 21.0975 km · Marathon = 42.195
          km
          <br />
          trainingload.ai/race-pace-conversion-chart
        </p>
      </section>
    </div>
  );
}
