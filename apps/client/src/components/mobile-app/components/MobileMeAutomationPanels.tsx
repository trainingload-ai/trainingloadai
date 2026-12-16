"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";

import { useId, useMemo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getAutoUpdateConfigs,
  updateAutoUpdateConfig,
  type AutoUpdateConfig,
} from "@/api/settings";
import { Switch } from "@/components/ui/switch";
import { queryKeys } from "@/lib/query-keys";
import { MobileGroupedList } from "./MobileGroupedList";

const AUTO_UPDATE_SECTIONS: Array<{
  key: "power" | "pace" | "heartRate";
  metrics: Array<{
    metric: AutoUpdateConfig["metric"];
    label: string;
    translationKey:
      | "ftp"
      | "cp"
      | "wPrime"
      | "pMax"
      | "tp"
      | "cs"
      | "lthr"
      | "maxHr";
  }>;
}> = [
  {
    key: "power",
    metrics: [
      { metric: "FTP", label: "FTP", translationKey: "ftp" },
      { metric: "CP", label: "CP", translationKey: "cp" },
      { metric: "W_PRIME", label: "W′", translationKey: "wPrime" },
      { metric: "P_MAX", label: "Pmax", translationKey: "pMax" },
    ],
  },
  {
    key: "pace",
    metrics: [
      { metric: "TP", label: "TP", translationKey: "tp" },
      { metric: "CS", label: "CS", translationKey: "cs" },
    ],
  },
  {
    key: "heartRate",
    metrics: [
      { metric: "LTHR", label: "LTHR", translationKey: "lthr" },
      { metric: "MAX_HR", label: "Max HR", translationKey: "maxHr" },
    ],
  },
];

function MobileToggle({
  checked,
  disabled,
  label,
  detail,
  onCheckedChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: ReactNode;
  detail: ReactNode;
  onCheckedChange: (checked: boolean) => void;
}) {
  const switchId = useId();
  const labelId = useId();
  const detailId = useId();
  return (
    <label
      htmlFor={switchId}
      className="flex min-h-[58px] w-full cursor-pointer items-center gap-3 bg-card px-4 py-3 active:bg-muted/65 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
    >
      <div className="min-w-0 flex-1">
        <div id={labelId} className="truncate text-mobile-headline leading-5 text-foreground">
          {label}
        </div>
        <div id={detailId} className="mt-1 truncate text-mobile-caption leading-4 text-muted-foreground">
          {detail}
        </div>
      </div>
      <Switch
        id={switchId}
        aria-labelledby={labelId}
        aria-describedby={detailId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className="h-[31px] w-[51px] shrink-0 [&_[data-slot=switch-thumb]]:size-[27px] [&_[data-slot=switch-thumb]]:data-[state=checked]:translate-x-5"
      />
    </label>
  );
}

function MobileSettingsSection({
  children,
  footer,
  title,
}: {
  children: ReactNode;
  footer?: ReactNode;
  title: ReactNode;
}) {
  return (
    <section>
      <header className={`${sectionHeaderClassName} px-1`}>
        <h2 className="text-mobile-caption font-medium text-muted-foreground">{title}</h2>
      </header>
      <MobileGroupedList>{children}</MobileGroupedList>
      {footer ? (
        <p className="mt-2 px-1 text-mobile-caption leading-5 text-muted-foreground">{footer}</p>
      ) : null}
    </section>
  );
}

export function MobileAutoUpdatePanel() {
  const t = useTranslations("AccountPage.autoUpdate");
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.user.autoUpdateConfig(),
    queryFn: getAutoUpdateConfigs,
  });
  const enabledMap = useMemo(
    () => new Map((data ?? []).map((item) => [item.metric, item.enabled])),
    [data],
  );
  const updateMutation = useMutation({
    mutationFn: ({
      metric,
      enabled,
    }: {
      metric: AutoUpdateConfig["metric"];
      enabled: boolean;
    }) => updateAutoUpdateConfig(metric, enabled),
    onSuccess: (_saved, variables) => {
      toast.success(
        variables.enabled
          ? t("toast.enabledSuccess")
          : t("toast.disabledSuccess"),
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.user.autoUpdateConfig(),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.root.userProfile,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.root.fitnessStatusMetricPair,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.root.userFitnessMetricPairs,
      });
    },
    onError: () => toast.error(t("toast.updateFailed")),
  });

  if (isLoading) {
    return (
      <MobileGroupedList>
        <div className="flex min-h-[174px] items-center justify-center text-mobile-control text-muted-foreground">
          {t("mobileLoading")}
        </div>
      </MobileGroupedList>
    );
  }

  if (isError) {
    return (
      <MobileGroupedList>
        <button
          type="button"
          onClick={() => void refetch()}
          className="min-h-24 w-full px-5 text-mobile-body text-destructive"
        >
          {t("toast.updateFailed")}
        </button>
      </MobileGroupedList>
    );
  }

  return (
    <div><div className="space-y-4">
      <p className="px-1 text-mobile-caption leading-5 text-muted-foreground">
        {t("mobileHint")}
      </p>
      </div>
      {AUTO_UPDATE_SECTIONS.map((section) => (
        <MobileSettingsSection
          key={section.key}
          title={t(`sections.${section.key}.title`)}
          footer={
            section.key === "power" || section.key === "pace"
              ? t(`sections.${section.key}.footer`)
              : undefined
          }
        >
          {section.metrics.map((item) => {
            const pending =
              updateMutation.isPending &&
              updateMutation.variables?.metric === item.metric;
            return (
              <MobileToggle
                key={item.metric}
                label={
                  item.metric === "MAX_HR"
                    ? t("sections.heartRate.maxHrLabel")
                    : item.label
                }
                detail={t(`mobileMetrics.${item.translationKey}`)}
                checked={enabledMap.get(item.metric) ?? false}
                disabled={pending}
                onCheckedChange={(enabled) =>
                  updateMutation.mutate({ metric: item.metric, enabled })
                }
              />
            );
          })}
        </MobileSettingsSection>
      ))}
    </div>
  );
}
