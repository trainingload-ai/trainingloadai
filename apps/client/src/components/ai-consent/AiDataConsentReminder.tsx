"use client";

import { ArrowRight01Icon, ShieldCheckIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { useAiDataConsent } from "@/api/ai-data-consent";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

import { AiDataConsentDialog } from "./AiDataConsentDialog";

export function AiDataConsentReminder({
  className,
}: {
  className?: string;
} = {}) {
  const t = useTranslations("AiDataConsent");
  const publicDemo = usePublicDemo();
  const consentRequired = useIsAiDataConsentRequired();
  const consent = useAiDataConsent({
    enabled: consentRequired && !publicDemo.active,
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const viewedStateRef = useRef<string | null>(null);
  const state = consent.data?.state;
  const visible =
    consentRequired &&
    !publicDemo.active &&
    (state === "UNDECIDED" ||
      state === "DECLINED" ||
      state === "RECONSENT_REQUIRED");

  useEffect(() => {
    if (!visible || !state || viewedStateRef.current === state) return;
    viewedStateRef.current = state;
    track("ai_consent_reminder_viewed", { state });
  }, [state, visible]);

  // Demo 数据由发布流程统一管理，访客既不拥有数据账号，也不能替它
  // 作出隐私授权决定。即使数据集审计暂时漏掉同意记录，也不能展示
  // 一个必然会被只读 Guard 拒绝的操作入口。
  if (!visible) return null;

  return (
    <>
      <button
        type="button"
        className={cn(
          "flex min-h-9 w-full items-center gap-2 rounded-card bg-info-soft px-4 py-2 text-left transition-colors hover:bg-info-soft/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          className,
        )}
        onClick={() => {
          track("ai_consent_reminder_opened", { state });
          setDialogOpen(true);
        }}
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-card text-info">
          <HugeIcon icon={ShieldCheckIcon} className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate text-body font-semibold text-foreground">
          {t("title")}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-caption font-medium text-info">
          <span className="hidden sm:inline">{t("reviewAction")}</span>
          <HugeIcon icon={ArrowRight01Icon} className="size-3.5" aria-hidden="true" />
        </span>
      </button>

      <AiDataConsentDialog
        open={dialogOpen}
        source="HOME_REMINDER"
        onOpenChange={setDialogOpen}
      />
    </>
  );
}
