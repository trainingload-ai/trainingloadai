import { getTranslations } from "next-intl/server";
import type { RpeBandId } from "@/lib/rpe-scale";

export const RPE_SCALE_PATH = "/rpe-scale";

export const RPE_SCALE_CONTENT_LOCALES = [
  "en",
  "zh",
  "zh-hant",
  "ja",
  "ko",
  "de",
  "fr",
  "es",
  "it",
  "pt-BR",
] as const;

export type RpeScaleRow = {
  id: string;
  range: string;
  label: string;
  feel: string;
  talkTest: string;
  training: string;
};

export type RpeBorgBandCopy = {
  effort: string;
  session: string;
  talkTest: string;
};

export type RpeToolLinkCopy = {
  title: string;
  description: string;
};

export type RpeScaleContent = {
  metadataTitle: string;
  metadataDescription: string;
  keywords: string[];
  shortTitle: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  directAnswer: string;
  meaningBoxLabel: string;
  meaningBoxBody: string;
  effortFirstLabel: string;
  primaryCta: string;
  secondaryCta: string;
  toc: string;
  tocItems: Array<[string, string]>;
  borgSectionTitle: string;
  borgSectionIntro: string;
  borgHeaders: [string, string, string, string, string, string];
  borgRuleTitle: string;
  borgRuleFormula: string;
  borgRuleBody: string;
  borgActiveTag: string;
  borgBands: Record<RpeBandId, RpeBorgBandCopy>;
  chartSectionTitle: string;
  chartSectionIntro: string;
  chartImageAlt: string;
  chartCaption: string;
  chartDownloadLabel: string;
  toolsSectionTitle: string;
  toolsSectionIntro: string;
  toolLinks: {
    heartRateZones: RpeToolLinkCopy;
    zone2: RpeToolLinkCopy;
    tss: RpeToolLinkCopy;
    trainingLoad: RpeToolLinkCopy;
    plan5k: RpeToolLinkCopy;
  };
  jsonLd: {
    appName: string;
    appDescription: string;
    applicationCategory: string;
    featureList: string[];
    toolsBreadcrumb: string;
  };
  definitionTitle: string;
  definitionParagraphs: string[];
  scaleTitle: string;
  scaleIntro: string;
  scaleHeaders: [string, string, string, string, string];
  scaleRows: RpeScaleRow[];
  scaleCaution: string;
  plansTitle: string;
  plansIntro: string;
  plans: Array<{
    title: string;
    range: string;
    description: string;
    href: string;
  }>;
  compareTitle: string;
  compareIntro: string;
  comparisons: Array<{ title: string; strength: string; limitation: string }>;
  compareConclusion: string;
  coachTitle: string;
  coachParagraphs: string[];
  coachSteps: Array<{ title: string; description: string }>;
  meaningsTitle: string;
  meaningsIntro: string;
  meanings: Array<{ title: string; description: string; href?: string }>;
  calibrateTitle: string;
  calibrateIntro: string;
  calibrateSteps: string[];
  mistakesTitle: string;
  mistakes: string[];
  faqTitle: string;
  faq: Array<[string, string]>;
  sourcesTitle: string;
  sourceNote: string;
  safety: string;
  relatedTitle: string;
  related: Array<[string, string, string]>;
  homeLabel: string;
  scheduleGuideLabel: string;
  intensityLinkLabel: string;
};

type RpeScaleLocale = (typeof RPE_SCALE_CONTENT_LOCALES)[number];

export function isRpeScaleContentLocale(
  locale: string,
): locale is RpeScaleLocale {
  return (RPE_SCALE_CONTENT_LOCALES as readonly string[]).includes(locale);
}

export async function getRpeScaleContent(
  locale: string,
): Promise<RpeScaleContent> {
  const t = await getTranslations({
    locale: isRpeScaleContentLocale(locale) ? locale : "en",
    namespace: "rpeScale",
  });
  return t.raw("content") as RpeScaleContent;
}
