"use client";

import { useEffect, useState } from "react";
import {
  AlertCircleIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  parseThirdPartyOAuthResult,
  resolveEffectiveThirdPartyOAuthProvider,
} from "@/lib/third-party-oauth-result";
import { notifyOAuthPopupCompletion } from "@/lib/oauth-popup";

export function OAuthPopupCompleteClient() {
  const t = useTranslations("OnboardingPage");
  const [status, setStatus] = useState<"connected" | "error">("error");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const parsed = parseThirdPartyOAuthResult(window.location.search);
    const provider =
      resolveEffectiveThirdPartyOAuthProvider(
        parsed?.provider,
        params.get("provider"),
      ) || "third-party";
    const explicitStatus = params.get("status")?.trim();
    const resolvedStatus: "connected" | "error" =
      parsed?.status === "connected" ||
      (!parsed && explicitStatus === "connected" && !params.get("error"))
        ? "connected"
        : "error";
    const reason = parsed?.reason ?? params.get("reason") ?? params.get("error");
    const description =
      parsed?.description ?? params.get("error_description") ?? null;
    const source = params.get("source") ?? "onboarding";

    setStatus(resolvedStatus);
    notifyOAuthPopupCompletion({
      provider,
      status: resolvedStatus,
      reason,
      description,
      source,
    });

    try {
      window.close();
    } catch {
      // Fallback UI below lets the user close manually if the browser blocks script close.
    }
  }, []);

  const isError = status === "error";

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-sm rounded-surface bg-card p-6 text-center shadow-card">
        <div
          className={
            isError
              ? "mx-auto flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive"
              : "mx-auto flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-text"
          }
        >
          <HugeIcon
            icon={isError ? AlertCircleIcon : Tick02Icon}
            className="size-5"
            aria-hidden="true"
          />
        </div>
        <h1 className="mt-4 text-subheading font-semibold text-foreground">
          {isError
            ? t("v2.oauthPopup.errorTitle")
            : t("v2.oauthPopup.successTitle")}
        </h1>
        <p className="mt-2 text-body text-muted-foreground">
          {isError
            ? t("v2.oauthPopup.errorDescription")
            : t("v2.oauthPopup.successDescription")}
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-5 h-9 rounded-control px-4 text-body"
          onClick={() => window.close()}
        >
          {t("v2.oauthPopup.closeWindow")}
        </Button>
      </div>
    </main>
  );
}
