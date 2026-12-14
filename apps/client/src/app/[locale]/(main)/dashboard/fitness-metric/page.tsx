import { redirect } from "@/i18n/navigation";
import { isSupportedLocale, routing } from "@/i18n/routing";

export default async function RetiredFitnessMetricRedirectPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect({
    href: "/",
    locale: isSupportedLocale(locale) ? locale : routing.defaultLocale,
  });
}
