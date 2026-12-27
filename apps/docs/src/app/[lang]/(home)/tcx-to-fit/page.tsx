import {
  generateConverterDirectionMetadata,
  loadConverterDirectionPageData,
} from "../converter-direction-page";
import { TcxToFitClient } from "@/components/TcxToFitClient";
import { i18n } from "@/lib/i18n";
import { setRequestLocale } from "next-intl/server";

const slug = "tcx-to-fit";

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export function generateMetadata(props: { params: Promise<{ lang: string }> }) {
  return generateConverterDirectionMetadata(props, slug);
}

export default async function Page(props: { params: Promise<{ lang: string }> }) {
  const { lang } = await props.params;
  setRequestLocale(lang);
  const { direction, relatedDirections, jsonLd, expandLabel, collapseLabel } =
    await loadConverterDirectionPageData(lang, slug);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <TcxToFitClient
        direction={direction}
        relatedDirections={relatedDirections}
        lang={lang}
        expandLabel={expandLabel}
        collapseLabel={collapseLabel}
      />
    </>
  );
}
