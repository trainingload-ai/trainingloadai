import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ConverterDirectionClient } from "@/components/ConverterDirectionClient";
import type { TimelessGpxCopy } from "@/components/TimelessGpxPacePanel";
import {
  buildConverterDirection,
  type ConverterDirection,
  type ConverterDirectionCopy,
} from "@/lib/converter-directions";
import {
  absoluteAlternatesForPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  breadcrumbSchema,
  faqPageSchema,
  howToSchema,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { optimizeSeoText } from "@/lib/seo-metadata";

function getSiteUrl() {
  const rawSiteUrl =
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return rawSiteUrl.replace(/\/+$/, "");
}

export async function generateConverterDirectionMetadata(
  {
    params,
  }: {
    params: Promise<{ lang: string }>;
  },
  slug: string,
): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({
    locale: lang,
    namespace: "converterDirections",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const direction = buildConverterDirection(
    slug,
    t.raw("copy") as ConverterDirectionCopy,
  );
  if (!direction) return {};

  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${prefix}/${direction.slug}`;
  const ogImageUrl = `${siteUrl}/og/converter.png`;
  const seo = optimizeSeoText({
    locale: lang,
    context: "converter",
    title: direction.metadataTitle,
    description: direction.metadataDescription,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: direction.keywords,
    robots: robotsForPublicPath(lang, `/${direction.slug}`),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, `/${direction.slug}`),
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

export async function loadConverterDirectionPageData(
  lang: string,
  slug: string,
) {
  const t = await getTranslations({
    locale: lang,
    namespace: "converterDirections",
  });
  const tIntro = await getTranslations({
    locale: lang,
    namespace: "toolIntro",
  });
  const directionCopy = t.raw("copy") as ConverterDirectionCopy;
  const direction = buildConverterDirection(slug, directionCopy);
  if (!direction) notFound();

  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const pageUrl = `${siteUrl}${prefix}/${direction.slug}`;
  const appId = schemaId(pageUrl, "app");
  const relatedDirections = direction.related
    .map((relatedSlug) => buildConverterDirection(relatedSlug, directionCopy))
    .filter((item): item is ConverterDirection => Boolean(item));

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: direction.title,
      description: direction.metadataDescription,
      lang,
      mainEntityId: appId,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: direction.title,
      description: direction.metadataDescription,
      applicationCategory: "UtilitiesApplication",
      featureList: [
        direction.ui.uploadAria,
        direction.title,
        direction.ui.convertTo,
      ],
    }),
    howToSchema({
      id: schemaId(pageUrl, "howto"),
      name: direction.ui.howToTitle,
      description: direction.subtitle,
      steps: direction.howTo.map((text) => ({ name: text, text })),
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: normalizeSchemaFaqItems(direction.faq),
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        {
          name: direction.ui.tools,
          item: `${siteUrl}${prefix}/tools`,
        },
        {
          name: direction.ui.gpxConverter,
          item: `${siteUrl}${prefix}/converter`,
        },
        {
          name: direction.label,
          item: pageUrl,
        },
      ],
    }),
  ]);

  return {
    direction,
    relatedDirections,
    jsonLd,
    expandLabel: tIntro("expand"),
    collapseLabel: tIntro("collapse"),
  };
}

export async function ConverterDirectionPage({
  params,
  slug,
}: {
  params: Promise<{ lang: string }>;
  slug: string;
}) {
  const { lang } = await params;
  const { direction, relatedDirections, jsonLd, expandLabel, collapseLabel } =
    await loadConverterDirectionPageData(lang, slug);

  let timelessGpxCopy: TimelessGpxCopy | undefined;
  if (slug === "gpx-to-fit") {
    const tGpxToFit = await getTranslations({
      locale: lang,
      namespace: "gpxToFit",
    });
    timelessGpxCopy = {
      timelessNoticeTitle: tGpxToFit.raw("timelessNoticeTitle") as string,
      timelessNoticeBody: tGpxToFit.raw("timelessNoticeBody") as string,
      paceLabel: tGpxToFit.raw("paceLabel") as string,
      paceHint: tGpxToFit.raw("paceHint") as string,
      paceUnitLabel: tGpxToFit.raw("paceUnitLabel") as string,
      unitKm: tGpxToFit.raw("unitKm") as string,
      unitMi: tGpxToFit.raw("unitMi") as string,
      presetsLabel: tGpxToFit.raw("presetsLabel") as string,
      estimatedDuration: tGpxToFit.raw("estimatedDuration") as string,
      invalidPace: tGpxToFit.raw("invalidPace") as string,
    };
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ConverterDirectionClient
        direction={direction}
        relatedDirections={relatedDirections}
        lang={lang}
        timelessGpxCopy={timelessGpxCopy}
        expandLabel={expandLabel}
        collapseLabel={collapseLabel}
      />
    </>
  );
}
