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

export function EpocInfo() {
  const t = useTranslations("HeartRatePage.epocInfo");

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
          </div>

          {/* 参考来源卡片 */}
          <div className="flex items-start gap-3 rounded-card bg-surface p-4">
            <div className="shrink-0 rounded-control bg-card p-2">
              <HugeIcon icon={LinkSquare02Icon} className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="text-mobile-caption pc:text-xs font-medium text-foreground">
                {t("source")}
              </p>
              <div className="flex flex-col gap-1">
                <a
                  href="https://assets.firstbeat.com/firstbeat/uploads/2015/10/rusko_et_al_acsm_2003_congress-1.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-mobile-caption pc:text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1 w-fit"
                >
                  {t("firstbeatSource")}
                  <HugeIcon icon={LinkSquare02Icon} className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
