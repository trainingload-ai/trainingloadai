"use client";

import { ArrowLeft01Icon, Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";

type OnboardingAiConsentActionsProps = {
  acceptDisabled: boolean;
  backLabel: string;
  busy: boolean;
  onAccept: () => void;
  onBack: () => void;
  onDecline: () => void;
};

export function OnboardingAiConsentActions({
  acceptDisabled,
  backLabel,
  busy,
  onAccept,
  onBack,
  onDecline,
}: OnboardingAiConsentActionsProps) {
  const t = useTranslations("AiDataConsent");
  const isMobile = useIsMobile();
  const size = isMobile ? "touch" : "sm";
  const backButton = (
    <Button
      type="button"
      variant="outline"
      size={size}
      disabled={busy}
      onClick={onBack}
    >
      <HugeIcon icon={ArrowLeft01Icon} data-icon="inline-start" aria-hidden="true" />
      {backLabel}
    </Button>
  );
  const declineButton = (
    <Button
      type="button"
      variant={isMobile ? "ghost" : "outline"}
      size={size}
      className={
        isMobile
          ? "self-center text-destructive hover:bg-transparent hover:text-destructive"
          : undefined
      }
      disabled={busy}
      onClick={onDecline}
    >
      {t("decline")}
    </Button>
  );
  const acceptButton = (
    <Button
      type="button"
      size={size}
      disabled={busy || acceptDisabled}
      onClick={onAccept}
    >
      {busy ? (
        <HugeIcon icon={Loading03Icon} data-icon="inline-start" className="animate-spin" />
      ) : null}
      {t.has("acceptShort") ? t("acceptShort") : t("accept")}
    </Button>
  );

  return isMobile ? (
    <div className="mt-auto flex flex-col gap-2 pt-4">
      {declineButton}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
        {backButton}
        {acceptButton}
      </div>
    </div>
  ) : (
    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
      {backButton}
      <div className="flex items-center gap-2">
        {declineButton}
        {acceptButton}
      </div>
    </div>
  );
}
