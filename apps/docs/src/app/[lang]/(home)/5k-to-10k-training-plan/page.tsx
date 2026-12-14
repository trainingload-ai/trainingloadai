import {
  TenKBridgePage,
  tenKBridgeMetadata,
} from "@/components/TenKBridgePage";
import { i18n } from "@/lib/i18n";
import { setRequestLocale } from "next-intl/server";

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return tenKBridgeMetadata(lang, "5k-to-10k-training-plan");
}

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  return <TenKBridgePage lang={lang} slug="5k-to-10k-training-plan" />;
}
