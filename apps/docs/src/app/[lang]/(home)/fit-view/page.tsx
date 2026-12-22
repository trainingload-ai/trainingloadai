import { notFound, permanentRedirect } from "next/navigation";
import { isSupportedLocale } from "@/lib/i18n";
import { withLocalePath } from "@/lib/locale-url";

export default async function LegacyFitViewPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isSupportedLocale(lang)) notFound();
  permanentRedirect(withLocalePath(lang, "/fit-file-viewer"));
}
