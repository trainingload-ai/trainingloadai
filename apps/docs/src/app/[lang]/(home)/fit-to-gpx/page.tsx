import {
  ConverterDirectionPage,
  generateConverterDirectionMetadata,
} from "../converter-direction-page";
import { i18n } from "@/lib/i18n";
import { setRequestLocale } from "next-intl/server";

const slug = "fit-to-gpx";

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export function generateMetadata(props: { params: Promise<{ lang: string }> }) {
  return generateConverterDirectionMetadata(props, slug);
}

export default async function Page(props: { params: Promise<{ lang: string }> }) {
  const { lang } = await props.params;
  setRequestLocale(lang);
  return <ConverterDirectionPage {...props} slug={slug} />;
}
