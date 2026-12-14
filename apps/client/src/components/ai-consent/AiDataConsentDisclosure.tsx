"use client";

import {
  ArrowUpRight01Icon,
  SquareLock02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";

export function AiDataConsentDisclosure({
  recipient,
  showPrivacyLink = true,
}: {
  recipient: string;
  showPrivacyLink?: boolean;
}) {
  const t = useTranslations("AiDataConsent");
  const locale = useLocale();

  return (
    <div>
      <div className="flex items-center gap-3 rounded-card bg-info-soft px-4 py-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-control bg-card text-info">
          <HugeIcon icon={ArrowUpRight01Icon} className="size-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-caption font-medium text-info">
            {t("recipientLabel")}
          </div>
          <div className="mt-1 text-title font-semibold text-foreground">
            {recipient}
          </div>
        </div>
      </div>

      <dl className="mt-4 space-y-4">
        <div>
          <dt className="text-body font-semibold text-foreground">
            {t("dataLabel")}
          </dt>
          <dd className="mt-1 text-body leading-6 text-muted-foreground">
            {t("dataValue")}
          </dd>
        </div>
        <div>
          <dt className="text-body font-semibold text-foreground">
            {t("purposeLabel")}
          </dt>
          <dd className="mt-1 text-body leading-6 text-muted-foreground">
            {t("purposeValue")}
          </dd>
        </div>
        <div>
          <dt className="text-body font-semibold text-foreground">
            {t("processingLabel")}
          </dt>
          <dd className="mt-1 text-body leading-6 text-muted-foreground">
            {t("processingValue")}
          </dd>
        </div>
        <div>
          <dt className="text-body font-semibold text-foreground">
            {t("protectionLabel")}
          </dt>
          <dd className="mt-1 text-body leading-6 text-muted-foreground">
            {t("protectionValue")}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex items-start gap-3 rounded-card bg-surface px-4 py-3">
        <HugeIcon
          icon={SquareLock02Icon}
          className="mt-1 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <p className="text-body leading-5 text-muted-foreground">{t("choice")}</p>
      </div>

      {showPrivacyLink ? (
        <a
          href={`https://www.trainingload.ai/${locale}/privacy`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-10 items-center rounded-sm text-sm font-semibold text-primary underline decoration-primary/60 decoration-1 underline-offset-4 transition-[text-decoration-color] hover:decoration-primary hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {t("privacyPolicy")}
        </a>
      ) : null}
    </div>
  );
}
