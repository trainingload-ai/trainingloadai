"use client";

import { ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import type { V2ExternalActivityMirror } from "@/api/v2-activities";
import { Link } from "@/i18n/navigation";
import {
  ProviderFavicon,
  isThirdPartyProviderBrand,
  thirdPartyProviderName,
} from "@/components/third-party/provider-favicon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ActivitySummaryCard } from "@/components/activities/activity-summary-card";
import { apiFetch } from "@/lib/api";
import { useLocale } from "next-intl";
import * as React from "react";

type Translate = (
  key: string,
  values?: Record<string, string | number | Date>,
) => string;

function reasonKey(mirror: V2ExternalActivityMirror) {
  if (mirror.reason === "UPSTREAM_DATA_UNAVAILABLE")
    return "mirror.dataUnavailable";
  if (mirror.status === "ROUTING") return "mirror.syncing";
  if (mirror.reason === "ORIGIN_IMPORT_DISABLED")
    return "mirror.importDisabled";
  if (
    mirror.reason === "ORIGIN_REAUTH_REQUIRED" ||
    mirror.reason === "ORIGIN_SCOPE_REQUIRED"
  )
    return "mirror.reauthRequired";
  if (mirror.reason === "ORIGIN_ACTIVITY_NOT_FOUND") return "mirror.notFound";
  if (mirror.reason === "ORIGIN_ACTIVITY_AMBIGUOUS") return "mirror.ambiguous";
  if (mirror.reason === "ORIGIN_SYNC_FAILED") return "mirror.syncFailed";
  return "mirror.connectionRequired";
}

/**
 * MANAGE_CONNECTION 是后端给前端的动作类型，不是给用户看的文案。
 * 卡片上的按钮应该说明用户此刻要完成的具体动作。
 */
function connectionActionKey(mirror: V2ExternalActivityMirror) {
  if (mirror.reason === "ORIGIN_CONNECTION_REQUIRED") {
    return "mirror.connectSource";
  }
  if (
    mirror.reason === "ORIGIN_REAUTH_REQUIRED" ||
    mirror.reason === "ORIGIN_SCOPE_REQUIRED"
  ) {
    return "mirror.reauthorizeSource";
  }
  if (mirror.reason === "ORIGIN_IMPORT_DISABLED") {
    return "mirror.enableSourceImport";
  }
  return "mirror.checkSourceConnection";
}

function formatUnknownProviderLabel(provider: string, fallback: string) {
  const trimmed = provider.trim();
  if (!trimmed || trimmed === "unknown" || /[_-]/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

function ProviderMark({
  provider,
  unknownFallback,
}: {
  provider: string;
  unknownFallback: string;
}) {
  const knownProvider = isThirdPartyProviderBrand(provider);
  const label = knownProvider
    ? thirdPartyProviderName(provider)
    : formatUnknownProviderLabel(provider, unknownFallback);
  if (knownProvider) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="img"
            tabIndex={0}
            aria-label={label}
            title={label}
            className="inline-flex size-5 shrink-0 cursor-default items-center justify-center rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ProviderFavicon provider={provider} size="md" />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          <span translate="no">{label}</span>
        </TooltipContent>
      </Tooltip>
    );
  }
  return (
    <span
      aria-label={label}
      className="inline-flex h-5 max-w-full items-center rounded-xs bg-surface px-2 text-caption font-medium text-foreground"
    >
      <span className="truncate">{label}</span>
    </span>
  );
}

export function ExternalActivityMirrorCard({
  mirror,
  t,
  onRetried,
}: {
  mirror: V2ExternalActivityMirror;
  t: Translate;
  onRetried?: () => void;
}) {
  const [retrying, setRetrying] = React.useState(false);
  const locale = useLocale();
  const time = mirror.startTime ? new Date(mirror.startTime) : null;
  const timeLabel =
    time && Number.isFinite(time.getTime())
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(time)
      : t("common.unknownTime");
  const unknownSourceFallback = t("mirror.thirdPartySource");
  const sourceFlow = (
    <div className="flex items-center gap-2">
      {mirror.discoveredVia !== mirror.originProvider && (
        <>
          <ProviderMark
            provider={mirror.discoveredVia}
            unknownFallback={unknownSourceFallback}
          />
          <HugeIcon
            icon={ArrowRight02Icon}
            className="size-3 text-muted-foreground/70"
            aria-hidden="true"
          />
        </>
      )}
      <ProviderMark
        provider={mirror.originProvider}
        unknownFallback={unknownSourceFallback}
      />
    </div>
  );
  return (
    <ActivitySummaryCard
      title={mirror.title || t("mirror.untitled")}
      sportType="UNKNOWN"
      sportLabel={t("mirror.discoveredVia", {
        provider: isThirdPartyProviderBrand(mirror.discoveredVia)
          ? thirdPartyProviderName(mirror.discoveredVia)
          : formatUnknownProviderLabel(
              mirror.discoveredVia,
              unknownSourceFallback,
            ),
      })}
      startLabel={timeLabel}
      note={t(reasonKey(mirror))}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          {sourceFlow}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`https://www.trainingload.ai/${locale.startsWith("zh") ? "zh" : "en"}/docs/guide/shadow-activities`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 shrink-0 items-center rounded-control px-3 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("mirror.why")}
            </a>
            {mirror.action === "RETRY" ? (
              <button
                type="button"
                disabled={retrying}
                onClick={async () => {
                  setRetrying(true);
                  try {
                    await apiFetch(
                      `/activities/external-mirrors/${mirror.id}/retry`,
                      { method: "POST" },
                    );
                    onRetried?.();
                  } finally {
                    setRetrying(false);
                  }
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-control bg-secondary px-3 text-caption font-medium text-secondary-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <span aria-live="polite">
                  {retrying ? t("mirror.retrying") : t("mirror.retry")}
                </span>
              </button>
            ) : mirror.action === "MANAGE_CONNECTION" ? (
              <Link
                href={`/account?repairExternalMirror=${encodeURIComponent(mirror.id)}#connections`}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-control bg-secondary px-3 text-caption font-medium text-secondary-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t(connectionActionKey(mirror))}
                <HugeIcon icon={ArrowRight02Icon} className="size-3.5" aria-hidden />
              </Link>
            ) : (
              <span className="inline-flex h-8 shrink-0 items-center rounded-control bg-muted px-3 text-caption text-muted-foreground">
                {t("mirror.pending")}
              </span>
            )}
          </div>
        </div>
      }
    />
  );
}
