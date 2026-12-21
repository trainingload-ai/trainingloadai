"use client";

import {
  ArrowLeft02Icon,
  Home09Icon,
  RefreshIcon,
  RouteOffIcon,
  ShieldAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";

import { McpCopyButton } from "@/components/mcp/McpCopyButton";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";

type AppErrorKind = "not-found" | "server-error";

type AppErrorStateProps = {
  kind: AppErrorKind;
  digest?: string;
  requestId?: string;
  onRetry?: () => void;
};

const primaryButtonClass = "font-medium hover:bg-primary/90";

const outlineButtonClass =
  "bg-secondary font-medium text-foreground hover:bg-muted";

export function AppErrorState({
  kind,
  digest,
  requestId,
  onRetry,
}: AppErrorStateProps) {
  const t = useTranslations("AppError");
  const router = useRouter();
  const isNotFound = kind === "not-found";
  const copyKey = isNotFound ? "notFound" : "serverError";
  const eyebrowIcon = isNotFound ? RouteOffIcon : ShieldAlertIcon;
  const primaryRef = requestId || digest;
  const showDigestSeparately = Boolean(digest && requestId && digest !== requestId);

  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-7xl items-center px-4 py-8 sm:px-6 lg:px-8">
      <section className="max-w-3xl py-6">
        <div className="mb-5 inline-flex items-center gap-2 rounded-badge bg-brand-soft px-3 py-1 text-caption font-semibold uppercase text-brand-text">
          <HugeIcon icon={eyebrowIcon} className="h-4 w-4" />
          {t(`${copyKey}.eyebrow`)}
        </div>
        <h1 className="max-w-2xl text-4xl font-semibold leading-tight text-foreground sm:text-5xl">
          {t(`${copyKey}.title`)}
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
          {t(`${copyKey}.description`)}
        </p>

        <div className="mt-7 flex flex-col items-start gap-2 sm:flex-row sm:items-center">
          {isNotFound ? (
            <>
              <Button
                asChild
                size="sm"
                className={`${primaryButtonClass} sm:w-auto`}
              >
                <Link href="/">
                  <HugeIcon icon={Home09Icon} className="h-4 w-4" aria-hidden="true" />
                  {t("notFound.primary")}
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className={outlineButtonClass}
                onClick={() => router.back()}
              >
                <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
                {t("notFound.secondary")}
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                className={primaryButtonClass}
                onClick={onRetry}
              >
                <HugeIcon icon={RefreshIcon} className="h-4 w-4" />
                {t("serverError.primary")}
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                className={`${outlineButtonClass} sm:w-auto`}
              >
                <Link href="/">
                  <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" aria-hidden="true" />
                  {t("serverError.secondary")}
                </Link>
              </Button>
            </>
          )}
        </div>

        {!isNotFound && primaryRef ? (
          <div className="mt-6 max-w-xl space-y-2 rounded-surface bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-mobile-caption pc:text-xs font-medium text-muted-foreground">
                {requestId
                  ? t("serverError.requestId")
                  : t("serverError.reference")}
              </div>
              <McpCopyButton
                value={primaryRef}
                label={t("serverError.copyReference")}
                copiedLabel={t("serverError.copiedReference")}
                failedLabel={t("serverError.copyFailed")}
                size="xs"
                variant="ghost"
              />
            </div>
            <div className="break-all font-mono text-mobile-caption pc:text-xs text-foreground">
              {primaryRef}
            </div>
            {showDigestSeparately ? (
              <div className="pt-1 text-mobile-caption pc:text-xs text-muted-foreground">
                <span>{t("serverError.reference")}: </span>
                <span className="break-all font-mono text-foreground/80">
                  {digest}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
