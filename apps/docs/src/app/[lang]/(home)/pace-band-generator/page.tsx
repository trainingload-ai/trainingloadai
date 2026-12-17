import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import messages from "@trainingloadai/messages/docs/en.json";
import { JsonLd } from "@/components/JsonLd";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { ToolFaqItem, ToolRelatedLinks } from "@/components/ToolPageLayout";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { PACE_BAND_PATH } from "@/lib/pace-band-link";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  openGraphLocale,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { PaceBandGenerator } from "./client";
import styles from "./band.module.css";

const copy = messages.paceBandGenerator;
const site = (
  process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
).replace(/\/+$/, "");
const url = site + PACE_BAND_PATH;
const chart = "/images/charts/printable-marathon-pace-band-preview.png";
const relatedPaths = [
  "/pace-charts",
  "/pace-charts/marathon",
  "/pace-charts/half-marathon",
  "/running-pace-calculator",
  "/race-time-predictor",
  "/marathon-training-plan",
  "/blog/running-electrolytes",
  "/tools",
];
type Props = { params: Promise<{ lang: string }> };

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") notFound();
  const { title, description } = optimizeSeoText({
    locale: lang,
    context: "calculator",
    ...copy.metadata,
  });
  const image = site + "/og/pace-band-generator.png";
  return {
    title,
    description,
    keywords: copy.metadata.keywords,
    robots: robotsForPublicPath(lang, PACE_BAND_PATH),
    alternates: {
      canonical: url,
      languages: absoluteAlternatesForPath(site, PACE_BAND_PATH),
    },
    openGraph: {
      title,
      description,
      type: "website",
      locale: openGraphLocale(lang),
      url,
      images: [{ url: image, width: 1200, height: 630, alt: copy.imageAlt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  const appId = schemaId(url, "app");
  const description = copy.metadata.description;
  const graph = schemaGraph([
    webPageSchema({
      id: schemaId(url, "webpage"),
      url,
      name: copy.h1,
      description,
      lang,
      mainEntityId: appId,
      primaryImageUrl: site + chart,
    }),
    webApplicationSchema({
      id: appId,
      url,
      name: copy.name,
      description,
      applicationCategory: copy.applicationCategory,
      featureList: [copy.tool.print, copy.tool.download, copy.tool.share],
    }),
    breadcrumbSchema({
      id: schemaId(url, "breadcrumb"),
      items: [
        { name: copy.home, item: site + "/" },
        { name: copy.tools, item: site + "/tools" },
        { name: copy.name, item: url },
      ],
    }),
    faqPageSchema({
      id: schemaId(url, "faq"),
      mainEntity: normalizeSchemaFaqItems(copy.faqs),
    }),
  ]);
  return (
    <div className={styles.page}>
      <JsonLd data={graph} />
      <header className={styles.header}>
        <nav aria-label={copy.breadcrumb}>
          <Link href="/">{copy.home}</Link>
          <span aria-hidden>/</span>
          <Link href="/tools">{copy.tools}</Link>
          <span aria-hidden>/</span>
          {copy.name}
        </nav>
        <h1>{copy.h1}</h1>
        <ToolIntroToggle
          align="center"
          expandLabel={messages.toolIntro.expand}
          collapseLabel={messages.toolIntro.collapse}
        >
          {copy.intro}
        </ToolIntroToggle>
      </header>
      <PaceBandGenerator copy={copy.tool} />
      <section className={styles.explanation}>
        <div>
          <h2>{copy.strategyHeading}</h2>
          {copy.strategyText.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
        <Image
          width={1200}
          height={900}
          src={chart}
          alt={copy.imageAlt}
          unoptimized
        />
      </section>
      <section>
        <h2>{copy.guideHeading}</h2>
        <ol className={styles.steps}>
          {copy.guide.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
      <section>
        <h2>{copy.faqHeading}</h2>
        {copy.faqs.map(({ question, answer }) => (
          <ToolFaqItem key={question} question={question}>
            <p>{answer}</p>
          </ToolFaqItem>
        ))}
      </section>
      <ToolRelatedLinks
        title={copy.relatedHeading}
        links={relatedPaths.map((href, index) => ({
          href,
          label: copy.related[index],
        }))}
      />
    </div>
  );
}
