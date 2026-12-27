"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  Database01Icon,
  FavouriteIcon,
  Loading03Icon,
  PenLineIcon,
  Upload01Icon,
} from "@hugeicons/core-free-icons";
import { STRENGTH_SPORT_ICON } from "@/components/icons/sport-icon";
import { toast } from "sonner";
import type { Activity } from "@/api/activities";
import { unmergeActivityStrengthFusion } from "@/api/activity";
import {
  isThirdPartyProviderLogo,
  ThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUserProfile } from "@/hooks/useUserProfile";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/store";
import { clockIntlOptions } from "@/lib/time-format";
import { resolveActivityDisplayTimezone } from "@/lib/user-timezone";
import { cn } from "@/lib/utils";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { getThirdPartyProviderName } from "@deployment/provider-presentation";
import type { ActivityStrengthActualSummary } from "@shared/strength-activity";

type Props = {
  activity: Activity;
  readOnly?: boolean;
  strengthSummary?: ActivityStrengthActualSummary | null;
  className?: string;
};

function normalizeProviderKey(provider: string): string {
  return provider
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, "_");
}

function formatProviderDisplay(
  provider: string,
  uploadLabel: string,
  manualLabel: string,
): string {
  const normalized = normalizeProviderKey(provider);
  if (normalized === "manual") {
    return manualLabel;
  }
  if (normalized === "upload" || normalized === "file") {
    return uploadLabel;
  }
  return getThirdPartyProviderName(normalized) ?? provider;
}

function formatDurationMinutes(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

function ProviderBadgeIcon({ provider }: { provider: string }) {
  const normalized = normalizeProviderKey(provider);
  if (isThirdPartyProviderLogo(provider)) {
    return <ThirdPartyProviderLogo provider={provider} size="xs" />;
  }
  if (normalized === "manual") {
    return (
      <HugeIcon
        icon={PenLineIcon}
        data-fusion-source-icon="manual"
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
    );
  }
  if (normalized === "upload" || normalized === "file") {
    return (
      <HugeIcon
        icon={Upload01Icon}
        data-fusion-source-icon="upload"
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
    );
  }
  return (
    <HugeIcon
      icon={Database01Icon}
      aria-hidden="true"
      className="size-3.5 shrink-0 text-muted-foreground"
    />
  );
}

export function ActivityStrengthFusionBadge({
  activity,
  readOnly = false,
  strengthSummary,
  className,
}: Props) {
  const fusion = activity.strengthFusion;
  const t = useTranslations("ActivityDetail.strength.fusion");
  const tDetail = useTranslations("ActivityDetail");
  const locale = useLocale();
  const { data: profile } = useUserProfile();
  const { timeFormat } = useStore();
  const publicDemo = usePublicDemo();
  const queryClient = useQueryClient();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const unmergeMutation = useMutation({
    mutationFn: () => unmergeActivityStrengthFusion(activity.hashId!),
    onSuccess: () => {
      toast.success(t("unmergeSuccess"));
      setConfirmOpen(false);
      setPopoverOpen(false);
      if (activity.hashId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.activity.detail(activity.hashId),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.activity.strength(activity.hashId),
        });
      }
      queryClient.invalidateQueries({
        queryKey: queryKeys.root.activities,
      });
    },
    onError: (error: Error) => {
      toast.error(
        error.message
          ? `${t("unmergeFailed")}: ${error.message}`
          : t("unmergeFailed"),
      );
    },
  });

  if (!fusion || !activity.hashId) return null;

  const uploadLabel = tDetail("sourceUpload");
  const manualLabel = tDetail("sourceManual");
  const physiologyName = formatProviderDisplay(
    fusion.physiologyProvider,
    uploadLabel,
    manualLabel,
  );
  const strengthName = formatProviderDisplay(
    fusion.strengthProvider,
    uploadLabel,
    manualLabel,
  );
  const displayTz = resolveActivityDisplayTimezone(
    { timezone: activity.timezone },
    profile ?? undefined,
  );
  const formatStartTime = (value: string | null | undefined) => {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleTimeString(locale, {
      timeZone: displayTz,
      hour: "2-digit",
      minute: "2-digit",
      ...clockIntlOptions(timeFormat),
    });
  };

  const physiologyStart = formatStartTime(
    fusion.physiologyStartedAt ?? activity.startTime,
  );
  const physiologyDuration = formatDurationMinutes(
    fusion.physiologyDurationSeconds ?? activity.duration ?? activity.elapsedTime,
  );
  const physiologyMeta = [physiologyStart, physiologyDuration]
    .filter(Boolean)
    .join(" · ");

  const exerciseCount =
    strengthSummary?.exerciseCount ?? fusion.strengthExerciseCount ?? null;
  const setCount = strengthSummary?.setCount ?? fusion.strengthSetCount ?? null;
  const volumeKg =
    strengthSummary?.volumeLoadKg ?? fusion.strengthVolumeLoadKg ?? 0;
  const volumeLb =
    strengthSummary?.volumeLoadLb ?? fusion.strengthVolumeLoadLb ?? 0;
  const volumeParts = [
    volumeKg > 0 ? `${volumeKg} kg` : null,
    volumeLb > 0 ? `${volumeLb} lb` : null,
  ].filter(Boolean);
  const strengthMeta = [
    exerciseCount != null && setCount != null
      ? t("exerciseSetSummary", {
          exercises: exerciseCount,
          sets: setCount,
        })
      : null,
    volumeParts.length > 0 ? volumeParts.join(" · ") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const canUnmerge = fusion.canUnmerge && !readOnly && !publicDemo.active;

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t("badgeAriaLabel", {
              physiology: physiologyName,
              strength: strengthName,
            })}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-2 rounded-control bg-muted px-3 text-mobile-caption font-medium text-foreground transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pc:text-caption",
              className,
            )}
          >
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <ProviderBadgeIcon provider={fusion.physiologyProvider} />
              <span className="text-muted-foreground">+</span>
              <ProviderBadgeIcon provider={fusion.strengthProvider} />
            </span>
            <span className="truncate">{t("badgeLabel")}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-80 space-y-3 p-4"
        >
          <div className="space-y-1">
            <p className="text-body font-semibold text-foreground">
              {t("popoverTitle")}
            </p>
            <p className="text-mobile-caption text-muted-foreground pc:text-caption">
              {t("popoverDescription")}
            </p>
          </div>

          <div className="space-y-2">
            <div className="rounded-control bg-muted/60 px-3 py-2">
              <div className="flex items-center gap-2 text-mobile-caption text-muted-foreground pc:text-caption">
                <HugeIcon
                  icon={FavouriteIcon}
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                <span>{t("physiologySourceLabel")}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2 text-caption font-medium text-foreground">
                  <ProviderBadgeIcon provider={fusion.physiologyProvider} />
                  <span className="truncate">{physiologyName}</span>
                </span>
                {physiologyMeta ? (
                  <span className="shrink-0 text-mobile-caption tabular-nums text-muted-foreground pc:text-caption">
                    {physiologyMeta}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="rounded-control bg-muted/60 px-3 py-2">
              <div className="flex items-center gap-2 text-mobile-caption text-muted-foreground pc:text-caption">
                <HugeIcon
                  icon={STRENGTH_SPORT_ICON}
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                <span>{t("strengthSourceLabel")}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2 text-caption font-medium text-foreground">
                  <ProviderBadgeIcon provider={fusion.strengthProvider} />
                  <span className="truncate">{strengthName}</span>
                </span>
                {strengthMeta ? (
                  <span className="shrink-0 text-mobile-caption tabular-nums text-muted-foreground pc:text-caption">
                    {strengthMeta}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {canUnmerge ? (
            <div className="pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 w-full justify-center rounded-control text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setPopoverOpen(false);
                  setConfirmOpen(true);
                }}
              >
                {t("unmergeAction")}
              </Button>
            </div>
          ) : null}
        </PopoverContent>
      </Popover>

      <AlertDialog
        open={canUnmerge && confirmOpen}
        onOpenChange={(open) => {
          if (unmergeMutation.isPending) return;
          setConfirmOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("confirmDescription", {
                physiology: physiologyName,
                strength: strengthName,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              autoFocus
              disabled={unmergeMutation.isPending}
            >
              {t("confirmCancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={unmergeMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                unmergeMutation.mutate();
              }}
            >
              {unmergeMutation.isPending ? (
                <span className="inline-flex items-center gap-2">
                  <HugeIcon
                    icon={Loading03Icon}
                    aria-hidden="true"
                    className="size-3.5 animate-spin"
                  />
                  {t("confirmPending")}
                </span>
              ) : (
                t("confirmProceed")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
