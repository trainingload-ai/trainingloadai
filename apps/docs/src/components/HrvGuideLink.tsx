import Link from "next/link";
import en from "@trainingloadai/messages/docs/en.json";
import { isEnglishOnlyIndexedPath } from "@/lib/locale-url";

export function HrvGuideLink({
  lang,
  className,
}: {
  lang: string;
  className?: string;
}) {
  const href = "/blog/hrv-numbers-by-age";
  if (lang !== "en" && isEnglishOnlyIndexedPath(href)) return null;
  return (
    <Link
      href={href}
      className={className ?? "font-medium underline underline-offset-4"}
    >
      {en.hrvNumbersByAge.backlink}
    </Link>
  );
}
