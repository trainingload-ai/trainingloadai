import type { Metadata } from "next";
import { i18n } from "@/lib/i18n";
import { setRequestLocale } from "next-intl/server";
import {
  OfficialPlanTemplateDetailPage,
  officialPlanTemplateMetadata,
} from "@/components/OfficialPlanTemplateDetailPage";

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  return officialPlanTemplateMetadata({
    lang,
    slug: "improve-half-marathon",
  });
}

export default async function HalfImproveOfficialPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  return (
    <OfficialPlanTemplateDetailPage lang={lang} slug="improve-half-marathon" />
  );
}
