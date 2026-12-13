import { setRequestLocale } from "next-intl/server";
import { SiteErrorState } from "@/components/site-error-state";
import { i18n } from "@/lib/i18n";

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export default async function FourOhFourPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  return <SiteErrorState kind="not-found" />;
}
