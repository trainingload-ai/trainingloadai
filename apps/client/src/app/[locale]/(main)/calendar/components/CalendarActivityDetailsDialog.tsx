"use client";

import type { ReactElement } from "react";
import dynamic from "next/dynamic";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { ActivityDetailIdContext } from "@/hooks/useActivityId";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const CommonActivityDetail = dynamic(
  () =>
    import("@/app/[locale]/(main)/activities/[activityId]/components/common-activity"),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[45vh] items-center justify-center">
        <HugeIcon icon={Loading03Icon} className="size-6 animate-spin text-muted-foreground" />
      </div>
    ),
  },
);

const SwimActivityDetail = dynamic(
  () =>
    import("@/app/[locale]/(main)/activities/[activityId]/components/swim-activity"),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[45vh] items-center justify-center">
        <HugeIcon icon={Loading03Icon} className="size-6 animate-spin text-muted-foreground" />
      </div>
    ),
  },
);

export function CalendarActivityDetailsDialog({
  activityId,
  sportType,
  open,
  onOpenChange,
  trigger,
}: {
  activityId: string;
  sportType?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement;
}) {
  const tDetail = useTranslations("ActivityDetail");
  const detailOpen = open;
  const isSwim = String(sportType).toUpperCase() === "SWIM";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        desktopLayout="workspace"
        showFallbackTitle={false}
        aria-describedby={undefined}
        className="flex h-[96dvh] max-h-[96dvh] w-full max-w-none flex-col gap-0 overflow-hidden p-0 pc:h-[calc(100dvh-4rem)] pc:max-h-[calc(100dvh-4rem)] pc:w-[calc(100%-4rem)] pc:max-w-7xl pc:p-0"
      >
        <DialogHeader className="shrink-0 px-4 py-4 pr-16 text-left">
          <DialogTitle>{tDetail("title")}</DialogTitle>
        </DialogHeader>
        {detailOpen && activityId ? (
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-gutter:stable] pc:px-6 pc:py-5">
            <ActivityDetailIdContext.Provider value={activityId}>
              {isSwim ? <SwimActivityDetail /> : <CommonActivityDetail />}
            </ActivityDetailIdContext.Provider>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
