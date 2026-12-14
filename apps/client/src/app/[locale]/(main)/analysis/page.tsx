import { redirect } from "@/i18n/navigation";

/**
 * Compatibility redirect for legacy `/analysis` bookmarks and docs links (NV05).
 */
export default async function LegacyAnalysisRedirectPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect({ href: "/dashboard", locale });
}
