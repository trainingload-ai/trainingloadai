import { notFound, redirect } from "next/navigation";
import { isSupportedLocale } from "@/lib/i18n";
import { localePrefix } from "@/lib/locale-url";

export default async function LegacyVo2maxCalculatorRedirect(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  if (!isSupportedLocale(lang)) notFound();
  const prefix = localePrefix(lang);
  redirect(`${prefix}/vo2-max-calculator`);
}
