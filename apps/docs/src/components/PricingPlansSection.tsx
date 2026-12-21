"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import type { PricingCreditLabels } from "@/lib/ai-plan-pricing";
import { cn } from "@/lib/cn";

type Billing = "monthly" | "yearly";

const DEFAULT_BILLING: Billing = "yearly";
type PlanKey = "free" | "plus" | "pro";

type PricingPlansSectionProps = {
  heading?: string;
  className?: string;
  appUrl: string;
  creditLabels: PricingCreditLabels;
  newUserGift: { days: number; credits: string };
};

type CreditPackItem = {
  name: string;
  credits: string;
  price: string;
  note: string;
};

export function PricingPlansSection({
  heading,
  className,
  appUrl,
  creditLabels,
  newUserGift,
}: PricingPlansSectionProps) {
  const t = useTranslations("pricingPage");
  const [billing, setBilling] = useState<Billing>(DEFAULT_BILLING);
  const plans: PlanKey[] = ["free", "plus", "pro"];

  return (
    <section className={cn("mt-9", className)}>
      {heading ? <h2 className="sr-only">{heading}</h2> : null}
      <div className="mx-auto flex max-w-lg flex-col items-stretch gap-2 sm:max-w-xl">
        <span className="text-center text-xs font-medium text-muted-foreground">
          {t("billingToggle.label")}
        </span>
        <div
          className="inline-flex self-center rounded-control-lg border-0 bg-surface p-1"
          role="group"
          aria-label={t("billingToggle.label")}
        >
          <button
            type="button"
            className={cn(
              "rounded-control border-0 px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-4",
              billing === "monthly"
                ? "bg-card text-foreground shadow-card dark:bg-card"
                : "text-muted-foreground hover:text-foreground",
            )}
            aria-pressed={billing === "monthly"}
            onClick={() => setBilling("monthly")}
          >
            {t("billingToggle.monthly")}
          </button>
          <button
            type="button"
            className={cn(
              "rounded-control border-0 px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-4",
              billing === "yearly"
                ? "bg-card text-foreground shadow-card dark:bg-card"
                : "text-muted-foreground hover:text-foreground",
            )}
            aria-pressed={billing === "yearly"}
            onClick={() => setBilling("yearly")}
          >
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span>{t("billingToggle.yearly")}</span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                  billing === "yearly"
                    ? "bg-brand-soft text-brand-text"
                    : "bg-secondary text-muted-foreground",
                )}
              >
                {t("billingToggle.yearlySave")}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* Borderless Scheme A Pricing Tiers: Free & PRO on bg-surface, PLUS elevated on bg-card + shadow-card */}
      <div className="mx-auto mt-9 grid max-w-[1120px] gap-5 md:grid-cols-3 md:gap-y-0">
        {plans.map((plan) => {
          const items = (t.raw(`plans.${plan}.items`) as string[]).slice(0, 4);
          const isPlus = plan === "plus";
          const isPaid = plan !== "free";
          const description =
            plan === "plus"
              ? t("plans.plus.desc", { credits: creditLabels.plus })
              : plan === "pro"
                ? t("plans.pro.desc", { credits: creditLabels.pro })
                : t("plans.free.desc", newUserGift);

          return (
            <article
              key={plan}
              data-home-card="true"
              className={cn(
                "relative flex flex-col rounded-surface border-0 p-6 transition-colors md:row-span-5 md:grid-rows-subgrid md:supports-[grid-template-rows:subgrid]:grid",
                isPlus
                  ? "bg-card shadow-card dark:bg-card"
                  : "bg-surface dark:bg-surface",
              )}
            >
              {isPlus ? (
                <span className="absolute right-5 top-5 rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-text">
                  {t("plans.plus.badge")}
                </span>
              ) : null}
              <h3 className="pr-20 text-lg font-bold tracking-tight text-foreground">
                {t(`plans.${plan}.name`)}
              </h3>
              <p className="mt-2 text-sm leading-6 text-pretty text-muted-foreground">
                {description}
              </p>

              <div className="mt-6 min-h-24">
                {plan === "free" ? (
                  <div className="text-3xl font-bold tracking-tight text-foreground">
                    {t("plans.free.price")}
                  </div>
                ) : billing === "monthly" ? (
                  <>
                    <div className="text-xs font-medium text-muted-foreground">
                      {t(`plans.${plan}.monthlyLabel`)}
                    </div>
                    <div className="mt-1 text-3xl font-bold tracking-tight tabular-nums text-foreground">
                      {t(`plans.${plan}.priceMonthly`)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {t(`plans.${plan}.yearlyLabel`)}
                      </span>
                      <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-text">
                        {t(`plans.${plan}.yearlyDiscountBadge`)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline gap-2">
                      <span className="text-3xl font-bold tracking-tight tabular-nums text-foreground">
                        {t(`plans.${plan}.priceYearly`)}
                      </span>
                      <span className="text-sm text-muted-foreground line-through">
                        {t(`plans.${plan}.priceYearlyStrike`)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">
                      {t(`plans.${plan}.yearlyCompare`)}
                    </p>
                  </>
                )}
              </div>

              <ul className="mt-5 flex flex-1 flex-col gap-2.5">
                {items.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-sm leading-6 text-muted-foreground"
                  >
                    <Check
                      className="mt-1 size-4 shrink-0 text-foreground"
                      aria-hidden="true"
                    />
                    <span>
                      {isPaid
                        ? item.replaceAll("{credits}", creditLabels[plan])
                        : item}
                      {isPaid && item.includes("{credits}") && (
                        <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-balance text-muted-foreground">
                          {t(`plans.${plan}.turnEstimate`)}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>

              <Link
                href={appUrl}
                className={cn(
                  "mt-7 inline-flex min-h-[42px] w-full items-center justify-center rounded-control border-0 px-4 text-sm font-semibold transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  isPlus
                    ? "bg-primary text-primary-foreground hover:opacity-88"
                    : "bg-secondary text-foreground hover:bg-muted",
                )}
              >
                {isPaid
                  ? t(`cta${plan === "plus" ? "Plus" : "Pro"}`)
                  : t("ctaFree")}
              </Link>
            </article>
          );
        })}
      </div>

      <p className="mx-auto mt-6 max-w-2xl text-center text-xs leading-5 text-muted-foreground">
        {t("creditNote")}
      </p>
      <p className="mx-auto mt-1.5 max-w-2xl text-center text-xs leading-5 text-muted-foreground">
        {t("estimateNote")}
      </p>
      <p className="mx-auto mt-1.5 max-w-2xl text-center text-xs leading-5 text-muted-foreground">
        {t("checkoutNote")}
      </p>

      {/* Borderless Credit Packs */}
      <div className="mx-auto mt-12 max-w-[1120px]">
        <div className="mx-auto max-w-2xl text-center">
          <h3 className="text-lg font-bold tracking-tight text-foreground">
            {t("creditPacks.title")}
          </h3>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            {t("creditPacks.subtitle")}
          </p>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {(t.raw("creditPacks.items") as CreditPackItem[]).map((pack) => (
            <article
              key={pack.credits}
              data-home-card="true"
              className="rounded-card border-0 bg-surface p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    {pack.name}
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                    {pack.credits}
                  </p>
                </div>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {pack.price}
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-5 text-muted-foreground">
                {pack.note}
              </p>
            </article>
          ))}
        </div>
        <p className="mx-auto mt-4 max-w-3xl text-center text-xs leading-5 text-muted-foreground">
          {t("creditPacks.memberNote")}
        </p>
      </div>
    </section>
  );
}
