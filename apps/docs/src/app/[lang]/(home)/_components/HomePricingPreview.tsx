import { getTranslations } from "next-intl/server";
import { ClientMessages } from "@/components/ClientMessages";
import { getPricingCreditLabels } from "@/lib/ai-plan-pricing";
import {
  formatNewUserGiftCredits,
  newUserGiftValues,
} from "@/lib/offer-content";
import { PricingPlansSection } from "@/components/PricingPlansSection";
import styles from "./home-landing.module.css";

export async function HomePricingPreview({
  lang,
  appUrl,
}: {
  lang: string;
  appUrl: string;
}) {
  const [t, tHome] = await Promise.all([
    getTranslations({ locale: lang, namespace: "pricingPage" }),
    getTranslations({ locale: lang, namespace: "home" }),
  ]);
  const creditLabels = getPricingCreditLabels(lang);
  const gift = newUserGiftValues(process.env);
  const newUserGift = {
    days: gift.accessDays,
    credits: formatNewUserGiftCredits(gift.bonusCredits, lang),
  };
  const previewTitle = tHome.has("pricingPreview.title")
    ? tHome("pricingPreview.title")
    : t("title");
  const previewSubtitle = tHome.has("pricingPreview.subtitle")
    ? tHome("pricingPreview.subtitle", newUserGift)
    : t("subtitle", newUserGift);

  return (
    <section id="pricing-preview" className={`${styles.section} ${styles.band}`}>
      <div className={styles.shell}>
        <div className="mx-auto max-w-2xl text-center">
          <h2 className={styles.sectionTitle}>{previewTitle}</h2>
          <p className={`${styles.sectionCopy} mx-auto`}>{previewSubtitle}</p>
        </div>

        <ClientMessages locale={lang} namespaces={["pricingPage"]}>
          <PricingPlansSection
            appUrl={appUrl}
            creditLabels={creditLabels}
            newUserGift={newUserGift}
          />
        </ClientMessages>
      </div>
    </section>
  );
}
