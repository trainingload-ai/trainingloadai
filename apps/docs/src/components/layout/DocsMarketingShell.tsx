import type { ReactNode } from "react";

import { CustomHeader } from "@/components/CustomHeader";
import { Footer } from "@/components/Footer";
import { newUserGiftValues } from "@/lib/offer-content";

export async function DocsMarketingShell({
  lang,
  children,
}: {
  lang: string;
  children: ReactNode;
}) {
  const newUserGift = newUserGiftValues(process.env);

  return (
    <>
      <CustomHeader newUserGift={newUserGift} />
      <main id="main-content" tabIndex={-1} className="flex-1">{children}</main>
      <Footer lang={lang} />
    </>
  );
}
