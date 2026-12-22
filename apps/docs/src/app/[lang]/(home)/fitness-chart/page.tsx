import { notFound, permanentRedirect } from "next/navigation";
import { isSupportedLocale } from "@/lib/i18n";
import { withLocalePath } from "@/lib/locale-url";

export default async function FitnessChartAliasPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isSupportedLocale(lang)) notFound();
  permanentRedirect(withLocalePath(lang, "/features/pmc-fitness-chart"));
}
