import Link from "next/link";
import en from "@trainingloadai/messages/docs/en.json";
import { isEnglishOnlyIndexedPath } from "@/lib/locale-url";

const href = "/grade-adjusted-pace-calculator";

export function GradePaceLink({
  lang,
  className,
  guide = false,
}: {
  lang: string;
  className: string;
  guide?: boolean;
}) {
  if (lang !== "en" || !isEnglishOnlyIndexedPath(href)) return null;
  const page = en.gradeAdjustedPaceCalculator.page;
  return (
    <Link href={href} className={className}>
      {guide ? page.guideLink : page.name}
      <span aria-hidden="true"> →</span>
    </Link>
  );
}
