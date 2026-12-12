"use client";

import { useTranslations } from "next-intl";
import { APP_VERSION } from "@/utils/version";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";

const SUPPORT_EMAIL = "support@trainingload.ai";
const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=Trainingload.ai%20feedback`;

export function MainAppFooter() {
  const t = useTranslations("SharedUI");
  const desktopT = useTranslations("desktopChrome");
  const { isDesktopSelfHost } = useRuntimeEnvironment();
  return (
    <footer className="hidden h-7 w-full shrink-0 items-center justify-center gap-2 border-t border-divider bg-background/85 px-4 py-1 text-center text-caption leading-none text-muted-foreground pc:flex">
      <span className="min-w-0 truncate">
        {isDesktopSelfHost
          ? `${desktopT("appName")} · ${APP_VERSION}`
          : t("platformTitleWithVersion", { version: APP_VERSION })}
      </span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">{t("feedback")}</span>
      <a
        href={SUPPORT_MAILTO}
        className="shrink-0 font-medium text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {SUPPORT_EMAIL}
      </a>
    </footer>
  );
}
