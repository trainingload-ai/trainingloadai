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
    <div className={cn("px-4 pt-3.5 md:pt-5", className)}>
      <div className="mx-auto flex min-h-8 w-fit max-w-full items-center gap-2 rounded-full bg-[color-mix(in_oklab,var(--foreground)_3.8%,var(--background))] px-3.5 text-[12.5px] leading-4 text-muted-foreground md:text-[13px]">
        <span className="hidden shrink-0 font-medium md:inline">
          {t("eyebrow")}
        </span>
        <span aria-hidden="true" className="hidden opacity-60 md:inline">
          ·
        </span>
        <p className="min-w-0 text-balance">
          <span className="lg:hidden">{t("mobileMessage", giftValues)}</span>
          <span className="hidden lg:inline">{t("message", giftValues)}</span>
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
          <span className="md:hidden">{t("mobileCta")}</span>
          <span className="hidden md:inline">{t("cta")}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
          />
        </a>
      </div>
    </div>
  );
}
