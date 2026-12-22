import { notFound, permanentRedirect } from "next/navigation";
import { isSupportedLocale } from "@/lib/i18n";
import { localePrefix } from "@/lib/locale-url";

/** SEO alias: “gpx converter” entry URL → canonical /converter */
export default async function GpxConverterAliasRedirect(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  if (!isSupportedLocale(lang)) notFound();
  const prefix = localePrefix(lang);
  permanentRedirect(`${prefix}/converter`);
}
