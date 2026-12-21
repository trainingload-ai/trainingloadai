"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { trackMarketingEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import {
  formatNewUserGiftCredits,
  type NewUserGiftValues,
} from "@/lib/offer-content";

export function ReleaseBanner({
  lang,
  className,
  newUserGift,
}: {
  lang: string;
  className?: string;
  newUserGift: NewUserGiftValues;
}) {
  const t = useTranslations("banner.release");
  const giftValues = {
    days: newUserGift.accessDays,
    credits: formatNewUserGiftCredits(newUserGift.bonusCredits, lang),
  };

  return (
    <div className={cn("px-4 pt-4 md:pt-7", className)}>
      <div className="mx-auto flex w-fit max-w-full items-center gap-2.5 rounded-2xl bg-foreground/[0.04] px-3.5 py-1.5 text-xs leading-5 sm:gap-3 sm:rounded-full sm:text-[13px]">
        <span className="hidden shrink-0 rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-xs font-medium text-muted-foreground md:inline">
          {t("eyebrow")}
        </span>
        <p className="min-w-0 text-balance text-muted-foreground">
          <span className="sm:hidden">{t("mobileMessage", giftValues)}</span>
          <span className="hidden sm:inline">{t("message", giftValues)}</span>
        </p>
        <a
          href={`https://app.trainingload.ai/${lang}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() =>
            trackMarketingEvent("marketing_cta_clicked", {
              href: `https://app.trainingload.ai/${lang}`,
              label: t("cta"),
              location: "release_banner",
              campaign: "new_user_gift",
            })
          }
          className="group inline-flex min-h-6 shrink-0 items-center gap-1 rounded-xs font-semibold text-foreground hover:underline hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("cta")}
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
          />
        </a>
      </div>
    </div>
  );
}
