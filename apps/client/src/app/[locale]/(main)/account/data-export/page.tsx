import { cn } from "@/lib/utils";
import { sectionTitleSpacingClassName } from "@/components/ui/section-header";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { getTranslations } from "next-intl/server";

import { MainScrollPageShell } from "@/components/layout/MainScrollPageShell";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

import { AccountPageTitle } from "../AccountPageTitle";
import { AccountDataExportSection } from "../component/AccountDataExportSection";

export default async function AccountDataExportPage() {
  const t = await getTranslations("AccountInner.dataExport");

  return (
    <MainScrollPageShell maxWidthClass="max-w-3xl">
      <AccountPageTitle title={t("title")} />
      <header className={cn("mb-4 flex items-start gap-2", sectionTitleSpacingClassName)}>
        <Button asChild variant="ghost" size="icon-sm" className="tablet:hidden">
          <Link href="/account" aria-label={t("backToAccount")}>
            <HugeIcon icon={ArrowLeft02Icon} aria-hidden="true" />
          </Link>
        </Button>
        <div className="min-w-0 pt-1">
          <h1 className="text-lg font-semibold">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-mobile-caption leading-relaxed text-muted-foreground pc:text-xs">
            {t("description")}
          </p>
        </div>
      </header>
      <AccountDataExportSection showHeader={false} />
    </MainScrollPageShell>
  );
}
