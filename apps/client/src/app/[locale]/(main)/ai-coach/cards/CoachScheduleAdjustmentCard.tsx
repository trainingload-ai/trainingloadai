"use client";

import { useState, type ReactNode, type Ref } from "react";
import {
  AlertCircleIcon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Clock04Icon,
  RefreshIcon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { CalendarAdjustmentState } from "@shared/plan-proposal";
import { cn } from "@/lib/utils";
import { CoachCard } from "./CoachCard";

const stateIcons = {
  [CalendarAdjustmentState.Ready]: Task01Icon,
  [CalendarAdjustmentState.Stale]: RefreshIcon,
  [CalendarAdjustmentState.Expired]: Clock01Icon,
  [CalendarAdjustmentState.Invalidated]: AlertCircleIcon,
  [CalendarAdjustmentState.Superseded]: Clock04Icon,
  [CalendarAdjustmentState.Discarded]: CancelCircleIcon,
  [CalendarAdjustmentState.Applied]: CheckmarkCircle02Icon,
};

export function CoachScheduleAdjustmentCard({
  state,
  planTitle,
  toggleRef,
  statusLabel,
  children,
  footer,
  dense,
}: {
  state: CalendarAdjustmentState;
  planTitle: string;
  toggleRef?: Ref<HTMLButtonElement>;
  statusLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  dense?: boolean;
}) {
  const t = useTranslations("CalendarMove");
  const icon = stateIcons[state];
  const ready = state === CalendarAdjustmentState.Ready;
  const applied = state === CalendarAdjustmentState.Applied;
  const needsRefresh =
    state === CalendarAdjustmentState.Expired ||
    state === CalendarAdjustmentState.Stale ||
    state === CalendarAdjustmentState.Invalidated;
  const [disclosure, setDisclosure] = useState({ state, open: ready });
  if (disclosure.state !== state) {
    // Keep recovery controls open if a conflict is reported during confirmation.
    setDisclosure({ state, open: ready || (needsRefresh && disclosure.open) });
  }
  const statusColor = cn(
    ready && "text-info",
    applied && "text-success",
    needsRefresh && "text-warning",
  );
  const status = statusLabel ?? t(`adjustmentStates.${state}`);
  const previewTitle = t("recovery.previewTitle");

  return (
    <CoachCard
      icon={<HugeIcon icon={icon} className={statusColor} />}
      title={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span role="status" className={cn("font-semibold", statusColor)}>
            {status}
          </span>
          <span className="text-xs font-normal text-muted-foreground">
            {previewTitle}
          </span>
        </span>
      }
      subtitle={planTitle}
      footer={footer}
      dense={dense}
      collapsible
      open={disclosure.open}
      onOpenChange={(open) => setDisclosure({ state, open })}
      toggleAriaLabel={[status, previewTitle, planTitle].join(" ")}
      toggleRef={toggleRef}
      toggleClassName={cn(
        "w-full max-w-none items-start rounded-card py-3 hover:bg-foreground/5 focus-visible:ring-inset [&>svg:last-child]:ms-auto [&>svg:last-child]:mt-1",
        dense ? "px-3" : "px-4",
      )}
      className={cn(
        "overflow-hidden rounded-card",
        ready && "bg-info-soft",
        applied && "bg-success-soft",
        !ready && !applied && "bg-surface",
      )}
      contentClassName={cn(
        "mx-0 mt-0 rounded-none bg-transparent pt-0 dark:bg-transparent",
        dense && "p-3 pt-0",
      )}
    >
      {children}
    </CoachCard>
  );
}
