import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EndurancePlanHubPage } from "@/components/EndurancePlanHubPage";
import { isSeoIndexedLanguage, i18n } from "@/lib/i18n";
import { absoluteAlternatesForPath, localePrefix } from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  normalizeEndurancePlanHub,
  type EndurancePlanHub,
  type EndurancePlanHubLabels,
} from "@/lib/endurance-plan-hubs";

function getSiteUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai";
  return raw.replace(/\/+$/, "");
}

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const prefix = localePrefix(lang);
  const siteUrl = getSiteUrl();
  const t = await getTranslations({
    locale: lang,
    namespace: "endurancePlanHubs.pages",
  });
  const page = normalizeEndurancePlanHub(
    t.raw("olympic-triathlon-training-plan") as EndurancePlanHub,
    "olympic-triathlon-training-plan",
  );
  const seo = optimizeSeoText({
    locale: lang,
    context: "product",
    title: page.metaTitle,
    description: page.metaDescription,
  });
  const indexed = isSeoIndexedLanguage(lang);

  return {
    title: seo.title,
    description: seo.description,
    keywords: page.keywords,
    alternates: {
      canonical: `${siteUrl}${prefix}${page.routePath}`,
      languages: absoluteAlternatesForPath(siteUrl, page.routePath),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: `${siteUrl}${prefix}${page.routePath}`,
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
    },
    robots: indexed ? undefined : { index: false, follow: true },
  };
}

export default async function OlympicTriathlonTrainingPlanPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const [t, tIntro, tScreenshot] = await Promise.all([
    getTranslations({ locale: lang, namespace: "endurancePlanHubs" }),
    getTranslations({ locale: lang, namespace: "toolIntro" }),
    getTranslations({ locale: lang, namespace: "docsScreenshot" }),
  ]);
  const page = normalizeEndurancePlanHub(
    t.raw("pages.olympic-triathlon-training-plan") as EndurancePlanHub,
    "olympic-triathlon-training-plan",
  );
  const labels = t.raw("labels") as EndurancePlanHubLabels;
  return (
    <EndurancePlanHubPage
      lang={lang}
      page={page}
      labels={labels}
      introLabels={{ expand: tIntro("expand"), collapse: tIntro("collapse") }}
      screenshotLabels={{
        webPlatform: tScreenshot("webPlatform"),
        mobilePlatform: tScreenshot("mobilePlatform"),
      }}
    />
  );
}
