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

export function DecouplingInfo() {
  const t = useTranslations("HeartRatePage.decouplingInfo");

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
      <DialogContent className="max-w-md gap-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            {t("title")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6 text-sm text-muted-foreground">
          {/* 核心定义 */}
          <div className="space-y-3">
            <p className="leading-relaxed">{t("description")}</p>
            <p className="leading-relaxed">
              {t.rich("details", {
                highlight: (chunks) => (
                  <span className="text-foreground font-medium mx-1">
                    {chunks}
                  </span>
                ),
              })}
            </p>
            <p className="leading-relaxed">
              {t.rich("interpretation", {
                highlight: (chunks) => (
                  <span className="text-foreground font-medium mx-1">
                    {chunks}
                  </span>
                ),
              })}
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-card bg-surface p-4">
            <div className="space-y-1">
              <div className="text-mobile-caption pc:text-caption font-medium text-foreground">
                {t("pwHr")}
              </div>
              <div className="text-mobile-caption pc:text-caption font-mono text-muted-foreground">
                {t("pwHrFormula")}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-mobile-caption pc:text-caption font-medium text-foreground">
                {t("paHr")}
              </div>
              <div className="text-mobile-caption pc:text-caption font-mono text-muted-foreground">
                {t("paHrFormula")}
              </div>
            </div>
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
                href="https://tailwind-coaching.com/2017/03/30/what-is-aerobic-decoupling/"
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

          <div className="rounded-control bg-warning-soft p-3 text-mobile-caption pc:text-caption text-warning">
            {t("note")}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
