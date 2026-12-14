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

export function EfficiencyFactorInfo() {
  const t = useTranslations("ActivityPowerPage.efficiencyFactorInfo");

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={(e) => e.stopPropagation()}
          className="ml-1 text-muted-foreground transition-colors hover:text-foreground"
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
            <div className="leading-relaxed rounded-card bg-surface p-4">
              {t.rich("details", {
                br: () => <br />,
                b: (chunks) => (
                  <span className="font-bold text-foreground">{chunks}</span>
                ),
                highlight: (chunks) => (
                  <span className="text-foreground font-medium mx-1">
                    {chunks}
                  </span>
                ),
              })}
            </div>
          </div>

          <Separator />

          <div className="flex items-start gap-3 rounded-card bg-surface p-4">
            <div className="shrink-0 rounded-control bg-card p-2">
              <HugeIcon icon={LinkSquare02Icon} className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="text-mobile-caption pc:text-xs font-medium text-foreground">
                {t("source")}
              </p>
              <a
                href="https://www.trainingpeaks.com/learn/articles/efficiency-factor-and-decoupling/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-mobile-caption pc:text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
              >
                {t("sourceLink")}
                <HugeIcon icon={LinkSquare02Icon} className="h-2.5 w-2.5" />
              </a>
              <a
                href="https://cyklopedia.cc/cycling-tips/efficiency-factor/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-mobile-caption pc:text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
              >
                {t("sourceLink2")}
                <HugeIcon icon={LinkSquare02Icon} className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
