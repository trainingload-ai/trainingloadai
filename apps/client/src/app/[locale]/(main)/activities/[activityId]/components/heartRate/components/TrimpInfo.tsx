import { sectionHeaderInsetClassName } from "@/components/ui/section-header";
import React from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { HelpCircleIcon, LinkSquare02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

export function TrimpInfo() {
  const t = useTranslations("HeartRatePage.trimpInfo");

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={(e) => e.stopPropagation()}
          className="text-muted-foreground transition-colors hover:text-foreground"
        >
          <HugeIcon icon={HelpCircleIcon} className="h-3.5 w-3.5" />
          <span className="sr-only">{t("title")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent desktopLayout="workspace" className="flex max-h-[90dvh] max-w-md flex-col gap-0 overflow-hidden pc:max-h-[min(85dvh,720px)]">
        <DialogHeader className="shrink-0 pr-12">
          <DialogTitle className="flex items-center gap-2 text-lg">
            {t("title")}
          </DialogTitle>
        </DialogHeader>

        <div className="mt-6 pc:mt-0 pc:p-4 min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain pr-2 text-sm text-muted-foreground [scrollbar-gutter:stable] [-webkit-overflow-scrolling:touch]">
          {/* 核心定义 */}
          <div className="space-y-3">
            <p className="leading-relaxed">
              {t.rich("description", {
                highlight: (chunks) => (
                  <span className="text-foreground font-medium mx-1">
                    {chunks}
                  </span>
                ),
              })}
            </p>
            <p className="leading-relaxed">
              {t.rich("details", {
                highlight: (chunks) => (
                  <span className="text-foreground">{chunks}</span>
                ),
              })}
            </p>
          </div>

          {/* 参考来源卡片 */}
          <div className="flex items-start gap-3 rounded-card bg-surface p-4">
            <div className="shrink-0 rounded-control bg-card p-2">
              <HugeIcon icon={LinkSquare02Icon} className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="text-mobile-caption pc:text-caption font-medium text-foreground">
                {t("source")}
              </p>
              <a
                href="https://fellrnr.com/wiki/TRIMP#TRIMPexp_Exponential_Heart_Rate_Scaling"
                target="_blank"
                rel="noopener noreferrer"
                className="text-mobile-caption pc:text-caption text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
              >
                {t("sourceLink")}
                <HugeIcon icon={LinkSquare02Icon} className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>

          <Separator />

          {/* 参考范围 */}
          <div>
            <div className={`${sectionHeaderInsetClassName}`}>
              <h4 className="font-medium text-foreground text-body">
                {t("rangeTitle")}
              </h4>
              <a
                href="https://www.firstbeat.com/en/blog/what-is-trimp/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-mobile-unit pc:text-caption text-muted-foreground hover:text-primary hover:underline transition-colors flex items-center gap-1"
              >
                {t("rangeSource")}
                <HugeIcon icon={LinkSquare02Icon} className="h-2 w-2" />
              </a>
            </div>
            <div className="grid grid-cols-3 gap-3 text-mobile-caption tabular-nums pc:text-caption">
              <div className="space-y-1 rounded-control bg-success-soft p-3">
                <div className="font-semibold text-success">
                  {"< 70"}
                </div>
                <div className="text-muted-foreground">{t("ranges.easy")}</div>
              </div>
              <div className="space-y-1 rounded-control bg-info-soft p-3">
                <div className="font-semibold text-info">
                  70 - 140
                </div>
                <div className="text-muted-foreground">
                  {t("ranges.moderate")}
                </div>
              </div>
              <div className="space-y-1 rounded-control bg-warning-soft p-3">
                <div className="font-semibold text-warning">
                  {"> 140"}
                </div>
                <div className="text-muted-foreground">{t("ranges.hard")}</div>
              </div>
            </div>
          </div>

          {/* 底部注解 */}
          <div className="rounded-control bg-warning-soft p-3 text-mobile-caption pc:text-caption text-warning">
            {t("note")}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
