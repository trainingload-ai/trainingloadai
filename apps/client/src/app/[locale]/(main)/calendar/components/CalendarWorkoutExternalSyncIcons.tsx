"use client";

import { useState } from "react";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  usePlanWorkoutExternalSyncStatus,
  useTriggerPlanWorkoutExternalSync,
  type PlanWorkoutExternalSyncItem,
  type PlanWorkoutExternalSyncItemStatus,
  type PlanWorkoutExternalSyncProvider,
  type PlanWorkoutExternalSyncWindowEligibility,
} from "@/api/plan-workout-external-sync";
import {
  ProviderFavicon,
  isThirdPartyProviderBrand,
  thirdPartyProviderName,
} from "@/components/third-party/provider-favicon";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type ExternalSyncVisualTone = "normal" | "muted" | "error";

const FALLBACK_PROVIDER_NAMES: Record<PlanWorkoutExternalSyncProvider, string> =
  {
    garmin: "Garmin",
    wahoo: "Wahoo",
    intervals_icu: "Intervals.icu",
    suunto: "Suunto",
    coros: "COROS",
  };

const INTERNAL_CODE_PATTERN = /^[A-Z][A-Z0-9_:-]{2,}$/;

export function resolveExternalSyncVisualTone(
  status: PlanWorkoutExternalSyncItemStatus,
): ExternalSyncVisualTone {
  if (status === "SYNCED" || status === "DEGRADED") return "normal";
  if (
    status === "FAILED" ||
    status === "CONFLICT" ||
    status === "UNSUPPORTED"
  ) {
    return "error";
  }
  return "muted";
}

function resolveProviderDisplayName(
  provider: PlanWorkoutExternalSyncProvider,
): string {
  if (isThirdPartyProviderBrand(provider)) {
    return thirdPartyProviderName(provider);
  }
  return FALLBACK_PROVIDER_NAMES[provider];
}

function formatLastSyncedAt(
  iso: string | null | undefined,
  locale: string,
): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}

function normalizeErrorCode(
  errorCode: string | null | undefined,
  errorMessage: string | null | undefined,
): string | null {
  const raw = (errorCode ?? "").trim().toUpperCase();
  if (raw) return raw.split(":")[0] ?? raw;
  const msg = (errorMessage ?? "").trim().toUpperCase();
  if (msg && INTERNAL_CODE_PATTERN.test(msg)) {
    return msg.split(":")[0] ?? msg;
  }
  return null;
}

function isHumanReadableMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  const trimmed = message.trim();
  if (!trimmed) return false;
  return !INTERNAL_CODE_PATTERN.test(trimmed);
}

export function resolveExternalSyncErrorReasonKey(
  code: string | null,
): string | null {
  if (!code) return null;
  switch (code) {
    case "TARGET_RANGE_INVALID":
    case "INVALID_TARGET_RANGE":
    case "UNRESOLVED_RELATIVE_TARGET":
    case "UNSUPPORTED_TARGET":
      return "reasons.targetRangeInvalid";
    case "WAHOO_UNSUPPORTED_SPORT":
    case "STRENGTH_WORKOUT_UNSUPPORTED":
    case "UNSUPPORTED_SPORT":
    case "COROS_UNSUPPORTED_SPORT":
    case "GARMIN_UNSUPPORTED_SPORT":
    case "SPORT_UNSUPPORTED":
      return "reasons.unsupportedSport";
    case "SWIM_POOL_REQUIRED":
    case "POOL_LENGTH_REQUIRED":
    case "MISSING_POOL_LENGTH":
      return "reasons.swimPoolRequired";
    case "GARMIN_STEP_LIMIT":
    case "STEP_LIMIT_EXCEEDED":
    case "TOO_MANY_STEPS":
    case "MAX_STEPS_EXCEEDED":
      return "reasons.stepLimitExceeded";
    case "AUTH_REVOKED":
    case "MISSING_PERMISSION":
    case "CONNECTION_INVALID":
    case "REAUTHORIZATION_REQUIRED":
    case "PERMISSION_REQUIRED":
    case "TOKEN_EXPIRED":
    case "GARMIN_AUTHORIZATION_CHANGED":
    case "HTTP_401":
    case "HTTP_403":
    case "401":
    case "403":
      return "reasons.connectionInvalid";
    case "RATE_LIMITED":
    case "PROVIDER_RATE_LIMITED":
    case "HTTP_429":
    case "429":
      return "reasons.rateLimited";
    case "WORKOUT_READ_ONLY_ORIGIN":
      return "reasons.readOnlyOrigin";
    case "EMPTY_STEPS":
    case "EMPTY_REPEAT":
    case "INVALID_REPEAT_COUNT":
    case "NESTED_REPEAT":
    case "UNSUPPORTED_DURATION":
    case "WAHOO_FREEFORM_UNSUPPORTED":
    case "FREEFORM_UNSUPPORTED":
    case "WORKOUT_UNSUPPORTED":
      return "reasons.unsupported";
    default:
      return null;
  }
}

function resolveReasonText(
  item: PlanWorkoutExternalSyncItem,
  windowEligibility: PlanWorkoutExternalSyncWindowEligibility,
  t: (key: string, values?: Record<string, string>) => string,
): string | null {
  if (item.status === "OUT_OF_WINDOW") {
    return t("reasons.outOfWindow");
  }
  if (item.status === "PAST_DATE") {
    return t("reasons.pastDate");
  }
  if (item.status === "NOT_SYNCED" && windowEligibility === "NOT_PLANNED") {
    return t("reasons.notPlanned");
  }

  const normalizedCode = normalizeErrorCode(item.errorCode, item.errorMessage);
  const mappedKey = resolveExternalSyncErrorReasonKey(normalizedCode);
  if (normalizedCode === "WORKOUT_READ_ONLY_ORIGIN" && mappedKey) {
    return t(mappedKey);
  }
  const trimmedErrorMessage = item.errorMessage?.trim() ?? "";
  const hasReadableErrorMessage =
    trimmedErrorMessage.length > 0 && isHumanReadableMessage(item.errorMessage);

  if (item.status === "UNSUPPORTED") {
    if (mappedKey) return t(mappedKey);
    if (hasReadableErrorMessage) {
      return trimmedErrorMessage;
    }
    return t("reasons.unsupported");
  }
  if (item.status === "DEGRADED") {
    if (hasReadableErrorMessage) {
      return `${t("reasons.degraded")} (${trimmedErrorMessage})`;
    }
    return t("reasons.degraded");
  }
  if (item.status === "FAILED" || item.status === "CONFLICT") {
    if (mappedKey) return t(mappedKey);
    if (hasReadableErrorMessage) {
      return trimmedErrorMessage;
    }
    return item.status === "CONFLICT"
      ? t("reasons.conflict")
      : t("reasons.failed");
  }
  return null;
}

function statusTranslationKey(
  status: PlanWorkoutExternalSyncItemStatus,
): string {
  switch (status) {
    case "SYNCED":
      return "statuses.synced";
    case "DEGRADED":
      return "statuses.degraded";
    case "PENDING":
      return "statuses.pending";
    case "FAILED":
      return "statuses.failed";
    case "CONFLICT":
      return "statuses.conflict";
    case "UNSUPPORTED":
      return "statuses.unsupported";
    case "OUT_OF_WINDOW":
      return "statuses.outOfWindow";
    case "PAST_DATE":
      return "statuses.pastDate";
    default:
      return "statuses.notSynced";
  }
}

function extractApiErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const record = error as Record<string, unknown>;
  if (typeof record.code === "string") return record.code;
  const response = record.response as Record<string, unknown> | undefined;
  if (response && typeof response.code === "string") return response.code;
  return null;
}

function ProviderGlyph({
  provider,
  muted,
  isSyncing,
}: {
  provider: PlanWorkoutExternalSyncProvider;
  muted: boolean;
  isSyncing: boolean;
}) {
  if (isSyncing) {
    return (
      <HugeIcon icon={Loading03Icon}
        aria-hidden="true"
        className="size-4 animate-spin text-muted-foreground"
      />
    );
  }
  if (isThirdPartyProviderBrand(provider)) {
    return (
      <ProviderFavicon
        provider={provider}
        size="sm"
        muted={muted}
        className={cn(
          "transition-opacity",
          muted && "grayscale opacity-50",
        )}
      />
    );
  }
  const initial = resolveProviderDisplayName(provider).slice(0, 1).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "text-caption font-semibold leading-none",
        muted ? "opacity-55" : "text-foreground",
      )}
    >
      {initial}
    </span>
  );
}

export function CalendarWorkoutExternalSyncIcons({
  workoutId,
  enabled = true,
}: {
  workoutId: string;
  enabled?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations("CalendarWorkoutSession.externalSync");
  const { data } = usePlanWorkoutExternalSyncStatus(workoutId, enabled);
  const triggerSync = useTriggerPlanWorkoutExternalSync(workoutId);
  const [activeProvider, setActiveProvider] =
    useState<PlanWorkoutExternalSyncProvider | null>(null);

  if (!data || data.providers.length === 0) {
    return null;
  }

  const handleSyncClick = async (item: PlanWorkoutExternalSyncItem) => {
    const isSyncing =
      item.status === "PENDING" ||
      (triggerSync.isPending && activeProvider === item.provider);
    if (!item.canSync || isSyncing) return;

    const providerName = resolveProviderDisplayName(item.provider);
    setActiveProvider(item.provider);
    try {
      const result = await triggerSync.mutateAsync(item.provider);
      const nextStatus = result.item?.status;
      if (nextStatus === "PENDING") {
        toast.info(t("toastQueued", { provider: providerName }));
      } else if (nextStatus === "UNSUPPORTED") {
        const nextCode = normalizeErrorCode(
          result.item?.errorCode,
          result.item?.errorMessage,
        );
        const mappedKey = resolveExternalSyncErrorReasonKey(nextCode);
        toast.error(
          mappedKey
            ? t(mappedKey)
            : t("toastUnsupported", { provider: providerName }),
        );
      } else if (nextStatus === "FAILED" || nextStatus === "CONFLICT") {
        toast.error(t("toastFailed", { provider: providerName }));
      } else {
        toast.success(t("toastSynced", { provider: providerName }));
      }
    } catch (error) {
      const code = extractApiErrorCode(error);
      if (code === "WORKOUT_OUTSIDE_SYNC_WINDOW") {
        toast.error(t("reasons.outOfWindow"));
      } else if (code === "WORKOUT_IN_PAST") {
        toast.error(t("reasons.pastDate"));
      } else {
        const mappedKey = resolveExternalSyncErrorReasonKey(
          code ? code.toUpperCase() : null,
        );
        toast.error(
          mappedKey
            ? t(mappedKey)
            : t("toastFailed", { provider: providerName }),
        );
      }
    } finally {
      setActiveProvider(null);
    }
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div
        role="group"
        aria-label={t("groupLabel")}
        data-testid="workout-external-sync-icons"
        className={cn(
          "grid shrink-0 items-center gap-1",
          data.providers.length >= 3 ? "grid-cols-3" : "grid-flow-col",
        )}
      >
        {data.providers.map((item, index) => {
          const providerName = resolveProviderDisplayName(item.provider);
          const isSyncing =
            item.status === "PENDING" ||
            (triggerSync.isPending && activeProvider === item.provider);
          const effectiveStatus: PlanWorkoutExternalSyncItemStatus = isSyncing
            ? "PENDING"
            : item.status;
          const tone = resolveExternalSyncVisualTone(effectiveStatus);
          const clickable = item.canSync && !isSyncing;
          const statusLabel = t(statusTranslationKey(effectiveStatus));
          const formattedTime = formatLastSyncedAt(item.lastSyncedAt, locale);
          const reason = resolveReasonText(item, data.windowEligibility, t);
          const actionHint = clickable
            ? item.status === "NOT_SYNCED"
              ? t("actions.clickSync")
              : t("actions.clickResync")
            : null;
          const ariaLabel = `${providerName}: ${statusLabel}`;

          const buttonClasses = cn(
            "relative inline-flex size-6 items-center justify-center rounded-badge transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            tone === "normal" &&
              "bg-card text-foreground shadow-xs hover:bg-accent/60",
            tone === "muted" &&
              "bg-muted/70 text-muted-foreground hover:bg-muted",
            tone === "error" &&
              "bg-destructive-soft text-destructive ring-1 ring-destructive/50 hover:ring-destructive",
            clickable ? "cursor-pointer" : "cursor-default",
          );

          const indicatorDot =
            tone === "error" && !isSyncing ? (
              <span
                aria-hidden="true"
                data-sync-badge="error"
                className="pointer-events-none absolute right-0 top-0 size-2 rounded-full bg-destructive ring-2 ring-popover"
              />
            ) : effectiveStatus === "DEGRADED" && !isSyncing ? (
              <span
                aria-hidden="true"
                data-sync-badge="degraded"
                className="pointer-events-none absolute right-0 top-0 size-2 rounded-full bg-warning ring-2 ring-popover"
              />
            ) : effectiveStatus === "SYNCED" && !isSyncing ? (
              <span
                aria-hidden="true"
                data-sync-badge="synced"
                className="pointer-events-none absolute right-0 top-0 size-2 rounded-full bg-success ring-2 ring-popover"
              />
            ) : null;

          const buttonElement = (
            <button
              type="button"
              disabled={!clickable}
              data-provider={item.provider}
              data-sync-status={effectiveStatus}
              data-sync-tone={tone}
              aria-label={ariaLabel}
              onClick={() => void handleSyncClick(item)}
              className={cn(buttonClasses, !clickable && "pointer-events-none")}
            >
              <ProviderGlyph
                provider={item.provider}
                muted={tone === "muted"}
                isSyncing={isSyncing}
              />
              {indicatorDot}
            </button>
          );

          return (
            <Tooltip key={item.provider}>
              <TooltipTrigger asChild>
                <span
                  tabIndex={clickable ? undefined : 0}
                  className={cn(
                    "inline-flex rounded-badge focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    index > 0 && index % 3 === 0 && [
                      data.providers.length - index === 1 && "col-start-3",
                      data.providers.length - index === 2 && "col-start-2",
                    ],
                  )}
                >
                  {buttonElement}
                </span>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                align="end"
                sideOffset={6}
                className="max-w-[260px] space-y-1 text-left"
              >
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span>{providerName}</span>
                  <span className="opacity-85">{statusLabel}</span>
                </div>
                {formattedTime ? (
                  <p className="text-caption opacity-80">
                    {t("lastSyncedAt", { time: formattedTime })}
                  </p>
                ) : null}
                {reason ? (
                  <p className="text-caption leading-snug opacity-90">
                    {reason}
                  </p>
                ) : null}
                {actionHint ? (
                  <p className="pt-1 text-caption font-medium opacity-95">
                    {actionHint}
                  </p>
                ) : null}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}
