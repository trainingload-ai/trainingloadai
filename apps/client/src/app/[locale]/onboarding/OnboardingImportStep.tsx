"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { FileUploadIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { normalizeOnboardingAnalyticsProvider } from "@shared/onboarding-contract";
import { useIntervalsIcuStatus } from "@/api/intervals-icu";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { usePersonalConnection } from "@/api/personal-integrations";
import { track } from "@/lib/analytics";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import {
  buildOAuthPopupReturnUrl,
  subscribeOAuthPopupCompletion,
} from "@/lib/oauth-popup";
import { OnboardingProviderList } from "@/app/[locale]/onboarding/onboarding-provider-list";
import { getOnboardingOAuthReturnUrl } from "@/app/[locale]/onboarding/onboarding-oauth-return";
import type { ThirdPartyConnectionItem } from "@/components/third-party/third-party-connection-card";
import { IntervalsIcuBrandIcon } from "@/components/icons/intervals-icu";
import { GarminBrandIcon } from "@/components/icons/garmin";
import { LazyFileUploadDialog } from "@/components/activities/LazyFileUploadDialog";

const IntervalsIcuConnectionDialog = dynamic(
  () =>
    import("@/components/third-party/intervals-icu-connection-dialog").then(
      (module) => module.IntervalsIcuConnectionDialog,
    ),
  { ssr: false },
);

const PersonalConnectionDialog = dynamic(
  () =>
    import("@/components/third-party/personal-connection-dialog").then(
      (module) => module.PersonalConnectionDialog,
    ),
  { ssr: false },
);

const EMPTY_CONNECTED_STATUS = { connected: false } as const;

function StepShell({
  children,
  onSkipDataSource,
}: {
  children: React.ReactNode;
  onSkipDataSource?: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("OnboardingPage");

  return (
    <section className="text-card-foreground sm:rounded-surface sm:bg-card sm:p-8 sm:shadow-card">
      <div>
        <h1
          tabIndex={-1}
          data-onboarding-step-heading
          className="text-display font-semibold tracking-tight text-foreground outline-none"
        >
          {t("v2.step1.title")}
        </h1>
        <p className="mt-2 text-body text-muted-foreground">
          {t("v2.step1.subtitle")}
        </p>
      </div>
      <div className="mt-8 space-y-4">{children}</div>
      {onSkipDataSource ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-muted-foreground">
            {t("v2.step1.noDeviceHint")}
          </p>
          <button
            type="button"
            onClick={onSkipDataSource}
            className="text-body text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("v2.step1.noDeviceAction")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Self-host / Core Step 1 data source import step.
 * Restores FIT/TCX/GPX upload on mobile browsers alongside platform links.
 */
export function OnboardingImportStep({
  onConnectionStatusChange,
  onUploaded,
  onSkipDataSource,
}: {
  onConnectionStatusChange: (
    connected: boolean,
    connectedProviders?: string[],
  ) => void;
  onUploaded: () => void;
  onSkipDataSource?: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("OnboardingPage");
  const thirdPartyT = useTranslations("ThirdPartyConnections");
  const personalT = useTranslations("PersonalIntegrations");
  const publicDemo = usePublicDemo();
  const runtimeCapabilities = useRuntimeCapabilities();
  const intervalsIcuAvailable = runtimeCapabilityAvailable(
    runtimeCapabilities.data?.capabilities["intervals-icu-api-key"],
  );
  const selfHost = runtimeCapabilities.data?.deployment === "self-host";
  const garminAvailable =
    selfHost &&
    runtimeCapabilities.data?.capabilities["garmin-personal-api-key"]?.state ===
      "enabled";
  const platformsAvailable = intervalsIcuAvailable || garminAvailable;

  const { data: status = EMPTY_CONNECTED_STATUS } = useIntervalsIcuStatus(
    intervalsIcuAvailable,
  );
  const garmin = usePersonalConnection("garmin", garminAvailable);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [garminOpen, setGarminOpen] = useState(false);

  useEffect(() => {
    return subscribeOAuthPopupCompletion(
      (message) => {
        if (message.provider === "intervals_icu") {
          setDialogOpen(false);
        } else if (message.provider === "garmin") {
          setGarminOpen(false);
        }
      },
      { expectedSource: ["onboarding", "account-fallback"] },
    );
  }, []);

  const connectedProviders = useMemo(() => {
    const list: string[] = [];
    if (status.connected) list.push("intervals_icu");
    if (garmin.data?.connected) list.push("garmin");
    return list;
  }, [garmin.data?.connected, status.connected]);

  useEffect(() => {
    onConnectionStatusChange(connectedProviders.length > 0, connectedProviders);
  }, [connectedProviders, onConnectionStatusChange]);

  const intervalsItem: ThirdPartyConnectionItem | null = intervalsIcuAvailable
    ? {
        provider: "intervals_icu",
        name: thirdPartyT("providers.intervalsIcu.name"),
        description: t("step5.providers.intervals_icu.apiKeyDescription"),
        icon: IntervalsIcuBrandIcon,
        connected: Boolean(status.connected),
        connectedLabel: t("step5.connected"),
        showName: true,
        actionLabel: status.connected
          ? t("step5.connected")
          : t("v2.step1.connect"),
        disabled: Boolean(status.connected),
        onAction: () => {
          track("onboarding_provider_connection_started", {
            provider: normalizeOnboardingAnalyticsProvider("intervals_icu"),
          });
          setDialogOpen(true);
        },
      }
    : null;

  const garminConnected = Boolean(garmin.data?.connected);
  const garminItem: ThirdPartyConnectionItem | null = garminAvailable
    ? {
        provider: "garmin",
        name: "Garmin",
        description: personalT("garmin.description"),
        icon: GarminBrandIcon,
        connected: garminConnected,
        connectedLabel: t("step5.connected"),
        showName: true,
        actionLabel: garminConnected
          ? t("step5.connected")
          : t("v2.step1.connect"),
        disabled: garminConnected,
        onAction: () => {
          track("onboarding_provider_connection_started", {
            provider: normalizeOnboardingAnalyticsProvider("garmin"),
          });
          setGarminOpen(true);
        },
      }
    : null;

  const items = [
    ...(intervalsItem ? [intervalsItem] : []),
    ...(garminItem ? [garminItem] : []),
  ];

  return (
    <StepShell onSkipDataSource={onSkipDataSource}>
      {platformsAvailable ? (
        <div className="space-y-3 sm:rounded-card sm:bg-muted/45 sm:p-5">
          <h2 className="text-subheading font-semibold text-foreground">
            {t("step5.platforms.title")}
          </h2>
          <OnboardingProviderList items={items} />
        </div>
      ) : null}

      <div
        data-testid="onboarding-upload-card"
        className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-card p-4 shadow-card transition-colors sm:bg-muted/45 sm:p-5 sm:shadow-none sm:hover:bg-muted/70"
      >
        <div className="flex min-w-0 items-center gap-3">
          <HugeIcon
            icon={FileUploadIcon}
            className="size-5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-body font-medium text-foreground">
              {t("step5.upload.title")}
            </div>
            <p className="text-caption text-muted-foreground">
              {t("step5.upload.description")}
            </p>
          </div>
        </div>
        <LazyFileUploadDialog
          disabled={publicDemo.active}
          maxFiles={10}
          onUploaded={onUploaded}
          skipProgressAfterUpload
          trigger={
            <button
              type="button"
              disabled={publicDemo.active}
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-control bg-secondary px-3 text-caption font-medium text-secondary-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t("step5.upload.button")}
            </button>
          }
        />
      </div>

      {dialogOpen ? (
        <IntervalsIcuConnectionDialog
          open
          onOpenChange={setDialogOpen}
          returnUrl={getOnboardingOAuthReturnUrl("intervals_icu")}
          popupReturnUrl={buildOAuthPopupReturnUrl(locale, "intervals_icu", {
            source: "onboarding",
          })}
          oauthPopupMode
          showDisconnect={false}
          handleOAuthResult={false}
          oauthEnabled={false}
        />
      ) : null}
      {garminOpen && garminAvailable ? (
        <PersonalConnectionDialog
          provider="garmin"
          open
          returnUrl={getOnboardingOAuthReturnUrl("garmin")}
          onOpenChange={setGarminOpen}
        />
      ) : null}
    </StepShell>
  );
}
