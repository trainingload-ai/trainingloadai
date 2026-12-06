import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_SLUGS,
  isMarathonTargetSlug,
} from "@/lib/marathon-target-paces";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { MarathonTargetClient } from "./client";
import styles from "../../pace-charts.module.css";

export function generateStaticParams() {
  return MARATHON_TARGET_SLUGS.map((target) => ({
    distance: "marathon",
    target,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; distance: string; target: string }>;
}): Promise<Metadata> {
  const { lang, distance, target } = await params;
  if (distance !== "marathon" || !isMarathonTargetSlug(target) || lang !== "en")
    return {};
  const cfg = MARATHON_TARGET_CONFIGS[target];
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const routePath = `/pace-charts/marathon/${cfg.slug}`;
  const pageUrl = `${siteUrl}${routePath}`;
  const ogImageUrl = `${siteUrl}${cfg.ogImage}`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: cfg.metadata.title,
    description: cfg.metadata.description,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: cfg.metadata.keywords,
    robots: robotsForPublicPath(lang, routePath),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, routePath),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [{ url: ogImageUrl }],
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
  };
}

export default async function MarathonTargetPacePage({
  params,
}: {
  params: Promise<{ lang: string; distance: string; target: string }>;
}) {
  const { lang, distance, target } = await params;
  if (
    distance !== "marathon" ||
    !isMarathonTargetSlug(target) ||
    lang !== "en"
  ) {
    notFound();
  }

  const cfg = MARATHON_TARGET_CONFIGS[target];
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const routePath = `/pace-charts/marathon/${cfg.slug}`;
  const pageUrl = `${siteUrl}${routePath}`;

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: cfg.h1,
      description: cfg.metadata.description,
      lang,
      primaryImageUrl: `${siteUrl}${cfg.quickChartPng}`,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: "Home", item: `${siteUrl}/` },
        { name: "Pace Charts", item: `${siteUrl}/pace-charts` },
        {
          name: "Marathon Pace Chart",
          item: `${siteUrl}/pace-charts/marathon`,
        },
        { name: cfg.breadcrumbLabel, item: pageUrl },
      ],
    }),
    webApplicationSchema({
      id: schemaId(pageUrl, "calculator"),
      url: pageUrl,
      name: `${cfg.shortLabel} split chart and pace band generator`,
      description: cfg.metadata.description,
      applicationCategory: "SportsApplication",
      featureList: [
        `Exact mile and kilometer splits for ${cfg.shortLabel}`,
        "Even split, negative split, and GPS buffer pacing presets",
        "Printable PNG and PDF race wristband exporter",
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: cfg.faqs.map((item) => ({
        question: item.question,
        answer: item.answer,
      })),
    }),
  ]);

  const relatedLinks: Array<readonly [string, string]> = [
    ["/pace-charts/marathon", "Full Marathon Pace Chart (2:30 – 5:45)"],
    ...cfg.siblingTargets.map(
      (sib) => [`/pace-charts/marathon/${sib.slug}`, sib.label] as const,
    ),
    ["/vdot-calculator", "VDOT Training Pace Calculator"],
    ["/race-time-predictor", "Race Time Predictor"],
    ["/marathon-training-plan", "Marathon Training Plan"],
    ["/running-pace-calculator", "Running Pace Calculator"],
    ["/blog/what-to-eat-before-running", "What to Eat Before a Run"],
  ];

  return (
    <div className={`${styles.page} ${styles.fifteenKPage}`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <Link href="/">Home</Link>
              <span aria-hidden>/</span>
              <Link href="/pace-charts">Pace Charts</Link>
              <span aria-hidden>/</span>
              <Link href="/pace-charts/marathon">Marathon Pace Chart</Link>
              <span aria-hidden>/</span>
              <span>{cfg.breadcrumbLabel}</span>
            </nav>
            <h1 className={styles.heroTitle}>{cfg.h1}</h1>
            <p className={styles.heroSubtitle}>{cfg.subtitle}</p>
          </header>

          <MarathonTargetClient config={cfg} />

          <section id="readiness" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              Are You Ready for {cfg.shortLabel}? Equivalent Race Times &amp;
              VDOT Training Paces
            </h2>
            <p className={styles.sectionLead}>
              Most runners who hit {cfg.shortLabel} show the following benchmark
              race times and train near VDOT {cfg.vdotApprox}. Fine-tune your
              exact zones with the{" "}
              <Link href="/vdot-calculator">VDOT calculator</Link> or follow a
              structured{" "}
              <Link href="/marathon-training-plan">marathon training plan</Link>
              .
            </p>

            <div
              className={styles.tableWrap}
              role="region"
              tabIndex={0}
              aria-label={`${cfg.shortLabel} equivalent race benchmarks`}
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  Equivalent race benchmarks for {cfg.shortLabel}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Race Distance</th>
                    <th scope="col">Benchmark Range</th>
                    <th scope="col">What It Signals</th>
                  </tr>
                </thead>
                <tbody>
                  {cfg.benchmarks.map((item) => (
                    <tr key={item.distance}>
                      <th scope="row">{item.distance}</th>
                      <td>{item.targetRange}</td>
                      <td>{item.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              className={`${styles.tableWrap} mt-4`}
              role="region"
              tabIndex={0}
              aria-label={`${cfg.shortLabel} VDOT training paces`}
            >
              <table className={styles.table}>
                <caption className="sr-only">
                  VDOT {cfg.vdotApprox} training paces for {cfg.shortLabel}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Training Zone</th>
                    <th scope="col">Pace / Mile</th>
                    <th scope="col">Pace / KM</th>
                    <th scope="col">Training Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  {cfg.trainingPaces.map((item) => (
                    <tr key={item.zone}>
                      <th scope="row">{item.zone}</th>
                      <td>{item.pacePerMile}</td>
                      <td>{item.pacePerKm}</td>
                      <td>{item.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="strategy" className={styles.section}>
            <h2 className={styles.sectionTitle}>
              Race-Day Pacing Strategy for {cfg.shortLabel}
            </h2>
            <div className="grid gap-4 md:grid-cols-3">
              {cfg.tips.map((tip) => (
                <div
                  key={tip.title}
                  className="rounded-surface border border-border bg-card p-5"
                >
                  <h3 className="text-base font-semibold text-foreground">
                    {tip.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {tip.body}
                  </p>
                  {tip.link ? (
                    <p className="mt-3 text-sm font-medium">
                      <Link
                        href={tip.link.href}
                        className="underline decoration-border underline-offset-4 hover:decoration-foreground"
                      >
                        {tip.link.label} →
                      </Link>
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{cfg.shortLabel} Pace FAQ</h2>
            <div className={styles.faqTwoCol}>
              {cfg.faqs.map((item) => (
                <ToolFaqItem
                  key={item.question}
                  question={
                    <h3 className={styles.faqQuestionHeading}>
                      {item.question}
                    </h3>
                  }
                >
                  <p>{item.answer}</p>
                  {item.link ? (
                    <p className={styles.faqInlineCta}>
                      <TrackedLink
                        href={item.link.href}
                        eventName="related_tool_clicked"
                        eventProperties={{
                          href: item.link.href,
                          label: item.link.label,
                          location: "marathon_target_faq",
                        }}
                      >
                        {item.link.label} →
                      </TrackedLink>
                    </p>
                  ) : null}
                </ToolFaqItem>
              ))}
            </div>
          </section>

          <section id="related" className={styles.section}>
            <h2 className={styles.sectionTitle}>Related Pace Tools &amp; Plans</h2>
            <div className={styles.relatedGrid}>
              {relatedLinks.map(([href, label]) => (
                <TrackedLink
                  key={href}
                  href={href}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href,
                    label,
                    location: "marathon_target_related",
                  }}
                  className={styles.relatedCard}
                >
                  <span>{label}</span>
                  <span aria-hidden>→</span>
                </TrackedLink>
              ))}
            </div>
          </section>
        </div>
      </div>
      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="runningPaceCalculator.page.promo"
        variant="plan"
      />
    </div>
  );
}
