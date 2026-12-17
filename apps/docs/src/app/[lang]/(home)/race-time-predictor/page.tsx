import Link from "next/link";
import { paceBandLink } from "@/lib/pace-band-link";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqList, ToolFaqItem } from "@/components/ToolPageLayout";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { optimizeSeoText } from "@/lib/seo-metadata";
import { hasPaceReferences } from "../running-pace-calculator/reference-locales";
import { RaceTimePredictorClient } from "./client";
import { RaceAppPromo } from "./promo";
import { RaceEducation, RaceSources } from "./education";
import { hasRaceTimeShareParams, readRaceTimeShare } from "./share-inputs";
import styles from "./race-time-predictor.module.css";
import {
  absoluteAlternatesForPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { TrackedLink } from "@/components/TrackedLink";
import {
  breadcrumbSchema,
  faqPageSchema,
  howToSchema,
  normalizeFaqItems,
  normalizeFeatureList,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const prefix = localePrefix(lang);
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const pageUrl = `${siteUrl}${prefix}/race-time-predictor`;
  const ogImageUrl = `${siteUrl}/og/race-time-predictor.png`;
  const t = await getTranslations({
    locale: lang,
    namespace: "raceTimePredictor.metadata",
  });
  const keywordsRaw = t.raw("keywords");
  const keywords = Array.isArray(keywordsRaw) ? keywordsRaw : undefined;
  const seo = optimizeSeoText({
    locale: lang,
    context: "calculator",
    title: t("title"),
    description: t("description"),
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords,
    robots: robotsForPublicPath(lang, "/race-time-predictor"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, "/race-time-predictor"),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [{ url: ogImageUrl }],
    },
  };
}

export default async function RaceTimePredictorPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearchParams = await searchParams;
  const initialInputs = readRaceTimeShare(resolvedSearchParams);
  const hasInitialQuery = hasRaceTimeShareParams(resolvedSearchParams);
  const { lang } = await params;
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  const siteUrl = rawSiteUrl.replace(/\/+$/, "");
  const prefix = localePrefix(lang);
  const tPage = await getTranslations({
    locale: lang,
    namespace: "raceTimePredictor.page",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const tCommon = await getTranslations({
    locale: lang,
    namespace: "commonLinks",
  });
  const t = await getTranslations({
    locale: lang,
    namespace: "raceTimePredictor.jsonLd",
  });

  const pageFaq = normalizeFaqItems(tPage.raw("faq"));
  const ui = tPage.raw("ui") as {
    badge: string;
    jump: Record<string, string>;
    related: string;
  };
  const howToSteps = [
    {
      name: tPage("howTo.steps.inputs.title"),
      text: tPage("howTo.steps.inputs.body"),
    },
    {
      name: tPage("howTo.steps.formula.title"),
      text: tPage("howTo.steps.formula.body"),
    },
    {
      name: tPage("howTo.steps.next.title"),
      text: tPage("howTo.steps.next.body"),
    },
  ];

  const pageUrl = `${siteUrl}${prefix}/race-time-predictor`;
  const appId = schemaId(pageUrl, "app");
  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: t("name"),
      description: t("description"),
      lang,
      mainEntityId: appId,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: t("name"),
      applicationCategory: t("applicationCategory"),
      description: t("description"),
      featureList: normalizeFeatureList(t.raw("featureList")),
    }),
    howToSchema({
      id: schemaId(pageUrl, "howto"),
      name: tPage("howTo.title"),
      description: tPage("subtitle"),
      steps: howToSteps,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: t("breadcrumb.home"), item: `${siteUrl}${prefix}/` },
        { name: t("breadcrumb.tools"), item: `${siteUrl}${prefix}/tools` },
        { name: t("name"), item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(pageFaq),
    }),
  ]);

  const tRunningStandards =
    lang === "en"
      ? await getTranslations({
          locale: "en",
          namespace: "runningStandards.common",
        })
      : null;

  const paceLabel = hasPaceReferences(lang)
    ? (await getTranslations({ locale: lang, namespace: "paceReferenceTables" }))(
        "predictorLink",
      )
    : tCommon("runningPaceCalculatorAction");

  const band = paceBandLink(lang);
  const relatedLinks: Array<readonly [string, string]> = [
    ...(band ? ([[band.href, band.label]] as const) : []),
    [`${prefix}/vdot-calculator`, tCommon("vdotCalculatorAction")],
    [`${prefix}/running-pace-calculator`, paceLabel],
    [`${prefix}/10k-training-plan`, tPage("links.tenK")],
    [`${prefix}/half-marathon-training-plan`, tPage("links.half")],
    [`${prefix}/marathon-training-plan`, tPage("links.marathon")],
    ...(tRunningStandards
      ? ([
          ["/running-times/10k", tRunningStandards("reciprocal10kLabel")],
          [
            "/running-times/half-marathon",
            tRunningStandards("reciprocalHalfMarathonLabel"),
          ],
        ] as const)
      : []),
  ];

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <header className={styles.heroBanner}>
        <div aria-hidden="true" className={styles.heroAtmosphere}>
          <div className={styles.heroGlow} />
          <svg
            viewBox="0 0 1440 420"
            preserveAspectRatio="xMidYMid slice"
            className={styles.heroContours}
          >
            <g fill="none" stroke="currentColor" strokeWidth="1.25">
              <path d="M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370" />
              <path d="M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390" />
              <path d="M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356" />
              <path d="M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345" />
              <path d="M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342" />
              <path d="M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144" />
              <path d="M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120" />
              <path d="M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174" />
              <path d="M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202" />
              <path d="M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232" />
            </g>
          </svg>
        </div>

        <div className={styles.heroInner}>
          <nav aria-label="Breadcrumb" className={styles.heroBreadcrumb}>
            <ol>
              <li>
                <Link href={prefix || "/"}>{t("breadcrumb.home")}</Link>
              </li>
              <li>
                <Link href={`${prefix}/tools`}>{t("breadcrumb.tools")}</Link>
              </li>
              <li>
                <a
                  href={`${prefix}/race-time-predictor`}
                  aria-current="page"
                  className={styles.heroBreadcrumbCurrent}
                >
                  {t("name")}
                </a>
              </li>
            </ol>
          </nav>

          <div className={styles.heroBadge} data-hero-badge="true">
            <span aria-hidden="true" className={styles.heroBadgeDot} />
            {ui.badge}
          </div>

          <h1 className={styles.heroTitle}>{tPage("title")}</h1>

          <div className={styles.heroSubtitleWrap}>
            <ToolIntroToggle
              align="center"
              className={styles.heroSubtitle}
              expandLabel={tIntro("expand")}
              collapseLabel={tIntro("collapse")}
            >
              {tPage("subtitle")}
            </ToolIntroToggle>
          </div>
        </div>
      </header>
      <div className={`${styles.shell} ${styles.toolShell}`}>
        <div className={styles.stack}>
          <RaceTimePredictorClient
            key={JSON.stringify(initialInputs)}
            initialInputs={initialInputs}
            hasInitialQuery={hasInitialQuery}
            method={
              <>
                <nav
                  aria-label={tPage("ui.onThisPage")}
                  className={styles.jumpList}
                >
                  {(
                    [
                      ["#calculator", ui.jump.calculator],
                      ["#result", ui.jump.result],
                      ["#what-is-race-time-prediction", ui.jump.definition],
                      ["#marathon-time-predictor", ui.jump.marathon],
                      ["#prediction-examples", ui.jump.examples],
                      ["#prediction-accuracy", ui.jump.accuracy],
                      ["#choose-race-result", ui.jump.input],
                      ["#method", ui.jump.formula],
                      ["#faq", ui.jump.faq],
                      ["#related", ui.jump.related],
                    ] as const
                  ).map(([href, label]) => (
                    <a key={href} href={href} className={styles.jumpItem}>
                      {label}
                    </a>
                  ))}
                </nav>
                <RaceEducation lang={lang} />
                <section id="method" className={styles.section}>
                  <div className={styles.sectionHeading}>
                    <h2 className={styles.sectionTitle}>
                      {tPage("sections.answer.title")}
                    </h2>
                    <p className={styles.sectionBody}>
                      {tPage("sections.answer.description")}
                    </p>
                  </div>
                  <ol className={styles.stepList}>
                    {howToSteps.map((step, index) => (
                      <li key={step.name} className={styles.stepItem}>
                        <span className={styles.stepIndex}>{index + 1}</span>
                        <p>
                          <strong>{step.name}</strong> {step.text}
                        </p>
                      </li>
                    ))}
                  </ol>
                  <div className={styles.formulaBlock}>
                    <p className={styles.note}>
                      {tPage("sections.answer.body")}
                    </p>
                    <pre className={styles.formulaPre}>
                      {tPage("sections.answer.formula")}
                    </pre>
                    <p className={styles.note}>
                      {tPage("sections.answer.limits")}
                    </p>
                    <p className={styles.sourceNote}>
                      {tPage("sections.answer.source")}{" "}
                      <a
                        href="https://vdoto2.com/calculator/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {tPage("sections.answer.sourceLink")}
                      </a>
                    </p>
                  </div>
                </section>
                <RaceSources lang={lang} />
              </>
            }
          />
        </div>
      </div>

      <div className={styles.shell}>
        <div className={styles.stack}>
          <section id="faq" className={styles.section}>
            <div className={styles.sectionHeading}>
              <h2 className={styles.sectionTitle}>{tPage("faqTitle")}</h2>
            </div>
            <ToolFaqList>
              {pageFaq.map((item) => (
                <ToolFaqItem key={item.question} question={item.question}>
                  {item.answer.split(/\n\n+/).map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </ToolFaqItem>
              ))}
            </ToolFaqList>
          </section>

          <section id="related" className={styles.section}>
            <div className={styles.sectionHeading}>
              <h2 className={styles.sectionTitle}>{ui.related}</h2>
            </div>
            <div className={styles.relatedGrid}>
              {relatedLinks.map(([href, label]) => (
                <TrackedLink
                  key={href}
                  href={href}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href,
                    label,
                    location: "tool_related_links",
                  }}
                  className={styles.relatedLink}
                >
                  {label}
                </TrackedLink>
              ))}
            </div>
            <TrackedLink
              href={`${prefix}/tools`}
              eventName="related_tool_clicked"
              eventProperties={{
                href: `${prefix}/tools`,
                location: "tool_related_links",
              }}
              className={styles.relatedMore}
            >
              {tCommon("allToolsAction")} <span aria-hidden="true">→</span>
            </TrackedLink>
          </section>
        </div>
      </div>
      <RaceAppPromo lang={lang} />
    </div>
  );
}
