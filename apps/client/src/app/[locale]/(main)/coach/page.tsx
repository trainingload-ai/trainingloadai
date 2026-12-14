import { redirect } from "@/i18n/navigation";
import { isSupportedLocale, routing } from "@/i18n/routing";

export default async function RetiredCoachRedirectPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect({
    href: "/ai-coach",
    locale: isSupportedLocale(locale) ? locale : routing.defaultLocale,
  });
}
