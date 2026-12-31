"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Key01Icon, LinkSquare02Icon, ShieldCheckIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { toast } from "sonner";
import {
  type ConnectIntervalsIcuInput,
  type IntervalsIcuConnectionStatus,
  useConnectIntervalsIcu,
  useDisconnectIntervalsIcu,
  useIntervalsIcuStatus,
  useStartIntervalsIcuOAuth,
  useSyncIntervalsIcuPlannedWorkouts,
  useUpdateIntervalsIcuSettings,
} from "@/api/intervals-icu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  adaptiveDialogFooterActionButtonClassName,
  adaptiveDialogFooterActionsClassName,
} from "@/components/ui/adaptive-dialog";
import { queryKeys } from "@/lib/query-keys";
import { clockIntlOptions } from "@/lib/time-format";
import { useStore, type TimeFormat } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  openCenteredOAuthPopup,
  shouldUseOAuthPopup,
  watchOAuthPopupClosed,
} from "@/lib/oauth-popup";
import {
  buildThirdPartyOAuthReturnUrl,
  clearThirdPartyOAuthResult,
} from "@/lib/third-party-oauth-result";
import { thirdPartySettingsFromStatus } from "@/api/third-party-connection";
import { ThirdPartyProviderLogo } from "@/components/icons/third-party-provider-logo";
import {
  buildWorkoutSyncGuideUrl,
  ThirdPartyRollingWindowNotice,
  ThirdPartySyncOptions,
} from "./third-party-connection-dialog-ui";
const intervalsIcuPlannedWorkoutSyncEnabled = true;
const intervalsIcuSettingsUrl = "https://intervals.icu/settings";

type IntervalsIcuAuthMode = "oauth" | "api_key";

type IntervalsIcuConnectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnUrl?: string;
  popupReturnUrl?: string;
  oauthPopupMode?: boolean;
  showDisconnect?: boolean;
  handleOAuthResult?: boolean;
  oauthEnabled?: boolean;
};

function formatDateTime(
  value: string | null | undefined,
  locale: string,
  timeFormat: TimeFormat,
) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...clockIntlOptions(timeFormat),
  }).format(date);
}

function currentAuthMode(status: IntervalsIcuConnectionStatus) {
  return status.authType === "api_key" ? "api_key" : "oauth";
}

export function IntervalsIcuConnectionDialog({
  open,
  onOpenChange,
  returnUrl,
  popupReturnUrl,
  oauthPopupMode = false,
  showDisconnect = true,
  handleOAuthResult = true,
  oauthEnabled = true,
}: IntervalsIcuConnectionDialogProps) {
  const t = useTranslations("ThirdPartyConnections");
  const queryClient = useQueryClient();
  const { locale } = useParams();
  const currentLocale = (Array.isArray(locale) ? locale[0] : locale) ?? "en";
  const { timeFormat } = useStore();
  const { data: status = { connected: false } } = useIntervalsIcuStatus(
    true,
    open,
  );
  const connectIntervalsIcu = useConnectIntervalsIcu();
  const startIntervalsIcuOAuth = useStartIntervalsIcuOAuth();
  const updateIntervalsIcuSettings = useUpdateIntervalsIcuSettings();
  const syncIntervalsIcuPlannedWorkouts = useSyncIntervalsIcuPlannedWorkouts();
  const disconnectIntervalsIcu = useDisconnectIntervalsIcu();

  const [authMode, setAuthMode] = useState<IntervalsIcuAuthMode>(
    oauthEnabled ? "oauth" : "api_key",
  );
  const [apiKey, setApiKey] = useState("");
  const [immediateSync, setImmediateSync] = useState(true);
  const [syncScheduledActivities, setSyncScheduledActivities] = useState(true);
  const [syncPlannedWorkouts, setSyncPlannedWorkouts] = useState(false);
  const [syncWellness, setSyncWellness] = useState(false);
  const [exportPlannedWorkouts, setExportPlannedWorkouts] = useState(false);
  const [syncSportSettings, setSyncSportSettings] = useState(false);
  const [pendingSave, setPendingSave] =
    useState<ConnectIntervalsIcuInput | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const stopPopupWatchRef = useRef<(() => void) | null>(null);

  const clearPopupWatch = useCallback(() => {
    stopPopupWatchRef.current?.();
    stopPopupWatchRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) {
      clearPopupWatch();
      setBusyAction((prev) => (prev === "oauth" ? null : prev));
    }
    return () => clearPopupWatch();
  }, [clearPopupWatch, open]);

  const connected = Boolean(status.connected);
  const activeAuthMode = currentAuthMode(status);
  const viewingCurrentAuthMode = connected && authMode === activeAuthMode;
  const replacingCurrentApiKey =
    viewingCurrentAuthMode && authMode === "api_key" && apiKey.trim() !== "";
  const showInitialSyncOption = !viewingCurrentAuthMode;
  const showSettingsAction = viewingCurrentAuthMode && !replacingCurrentApiKey;
  const showAuthAction = !viewingCurrentAuthMode || replacingCurrentApiKey;
  const busy = Boolean(busyAction);
  const lastSync = formatDateTime(
    status.discoveryCompletedAt ?? status.lastSyncCompletedAt,
    currentLocale,
    timeFormat,
  );

  useEffect(() => {
    if (!open) {
      setPendingSave(null);
      setConfirmDisconnectOpen(false);
      return;
    }

    setApiKey("");
    setAuthMode(
      !oauthEnabled || (connected && status.authType === "api_key")
        ? "api_key"
        : "oauth",
    );
    setImmediateSync(!connected);
    const settings = thirdPartySettingsFromStatus("intervals_icu", status);
    setSyncScheduledActivities(settings.importActivitiesAutomatically);
    setSyncPlannedWorkouts(
      intervalsIcuPlannedWorkoutSyncEnabled && settings.importPlannedWorkouts,
    );
    setSyncWellness(settings.importWellness);
    setExportPlannedWorkouts(
      intervalsIcuPlannedWorkoutSyncEnabled && settings.exportPlannedWorkouts,
    );
    setSyncSportSettings(settings.importAthleteProfile);
  }, [
    connected,
    oauthEnabled,
    open,
    status.settings,
    status.authType,
    status.syncPlannedWorkouts,
    status.exportPlannedWorkouts,
    status.syncScheduledActivities,
    status.syncSportSettings,
    status.syncWellness,
  ]);

  useEffect(() => {
    if (!handleOAuthResult || !oauthEnabled) return;
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const result = url.searchParams.get("intervals_icu_oauth");
    const reason = url.searchParams.get("reason");
    if (!result) return;

    if (result === "connected") {
      toast.success(t("intervalsIcu.oauthConnectSuccess"));
      queryClient.setQueryData<IntervalsIcuConnectionStatus>(
        queryKeys.account.intervalsIcu(),
        (current) => ({
          ...(current ?? { connected: false }),
          connected: true,
          authType: "oauth",
        }),
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.account.intervalsIcu(),
      });
    } else {
      toast.error(
        reason === "account_already_connected"
          ? t("intervalsIcu.accountAlreadyConnected")
          : t("intervalsIcu.oauthConnectFailed"),
      );
    }

    clearThirdPartyOAuthResult(url);
    window.history.replaceState(null, "", url.toString());
  }, [handleOAuthResult, oauthEnabled, queryClient, t]);

  const isConfiguringNewAuthMode = () =>
    !connected || authMode !== activeAuthMode;

  const buildSettingsPayload = () => ({
    syncScheduledActivities,
    syncPlannedWorkouts:
      intervalsIcuPlannedWorkoutSyncEnabled && syncPlannedWorkouts,
    syncWellness,
    exportActivities: false,
    syncSportSettings,
    exportSportSettings: false,
    exportPlannedWorkouts:
      intervalsIcuPlannedWorkoutSyncEnabled && exportPlannedWorkouts,
  });

  const buildConnectPayload = () => ({
    syncActivities: isConfiguringNewAuthMode() && immediateSync,
    ...buildSettingsPayload(),
  });

  const closeDialog = () => onOpenChange(false);

  const handleConnectWithApiKey = async () => {
    const trimmedApiKey = apiKey.trim();
    if (!trimmedApiKey && (!connected || status.authType !== "api_key")) {
      toast.error(t("intervalsIcu.apiKeyRequired"));
      return;
    }

    try {
      setBusyAction("connect");
      const payload = {
        apiKey: trimmedApiKey || undefined,
        ...buildConnectPayload(),
      };
      const result = await connectIntervalsIcu.mutateAsync(payload);
      if (result.keyChangeConfirmationRequired) {
        setPendingSave(payload);
        return;
      }
      setApiKey("");
      closeDialog();
      if (result.initialSync?.error) {
        toast.warning(t("intervalsIcu.initialSyncFailed"));
      } else if (result.initialSync) {
        toast.success(t("intervalsIcu.connectAndSyncStarted"));
      } else {
        toast.success(
          connected
            ? t("intervalsIcu.settingsSaved")
            : t("intervalsIcu.connectSuccess"),
        );
      }
    } catch (error) {
      console.error("连接 Intervals.icu 失败：", error);
      toast.error(error instanceof Error ? error.message : t("connectError"));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSettings = async () => {
    try {
      setBusyAction("settings");
      await updateIntervalsIcuSettings.mutateAsync(buildSettingsPayload());
      queryClient.invalidateQueries({ queryKey: ["scheduled-workouts"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.plans.active() });
      queryClient.invalidateQueries({ queryKey: queryKeys.root.planDetail });
      queryClient.invalidateQueries({ queryKey: queryKeys.root.home });
      closeDialog();
      toast.success(t("intervalsIcu.settingsSaved"));
    } catch (error) {
      console.error("保存 Intervals.icu 设置失败：", error);
      toast.error(error instanceof Error ? error.message : t("connectError"));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncPlannedWorkoutsNow = async () => {
    try {
      setBusyAction("plan-sync");
      const result = await syncIntervalsIcuPlannedWorkouts.mutateAsync({});
      const permissionMissing = Boolean(
        result.status?.plannedWorkoutSync?.inboundPermissionMissing ||
          result.plannedWorkouts?.import?.permissionMissing,
      );
      if (permissionMissing) {
        toast.warning(t("intervalsIcu.inboundPermissionMissingHint"));
        return;
      }
      const partialFailure =
        result.plannedWorkouts?.outcome === "PARTIAL_FAILURE" ||
        Number(result.plannedWorkouts?.import?.failed ?? 0) > 0 ||
        Number(result.plannedWorkouts?.export?.failed ?? 0) > 0 ||
        Boolean(result.plannedWorkouts?.error);
      if (partialFailure) {
        toast.warning(t("intervalsIcu.syncPlannedWorkoutsPartialFailure"));
        return;
      }
      toast.success(t("intervalsIcu.syncPlannedWorkoutsSuccess"));
    } catch (error) {
      console.error("Failed to sync Intervals.icu planned workouts:", error);
      toast.error(error instanceof Error ? error.message : t("syncError"));
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartOAuth = async () => {
    if (!oauthEnabled) return;
    const popup =
      oauthPopupMode && shouldUseOAuthPopup() ? openCenteredOAuthPopup() : null;
    try {
      setBusyAction("oauth");
      const fallbackReturnUrl =
        returnUrl ??
        (typeof window !== "undefined"
          ? buildThirdPartyOAuthReturnUrl(window.location.href, "intervals_icu")
          : undefined);
      const effectiveReturnUrl =
        popup && popupReturnUrl ? popupReturnUrl : fallbackReturnUrl;
      // 获取授权 URL 和 scopes
      const result = await startIntervalsIcuOAuth.mutateAsync({
        ...buildConnectPayload(),
        returnUrl: effectiveReturnUrl,
      });
      if (popup) {
        if (popup.closed) {
          clearPopupWatch();
          setBusyAction(null);
          return;
        }
        popup.location.href = result.authorizationUrl;
        clearPopupWatch();
        stopPopupWatchRef.current = watchOAuthPopupClosed(popup, () => {
          setBusyAction((prev) => (prev === "oauth" ? null : prev));
        });
      } else {
        // 跳转授权 URL
        window.location.assign(result.authorizationUrl);
      }
    } catch (error) {
      try {
        popup?.close();
      } catch {
        // Ignore popup close failure.
      }
      console.error("启动 Intervals.icu OAuth 失败：", error);
      toast.error(error instanceof Error ? error.message : t("connectError"));
      setBusyAction(null);
    }
  };

  const confirmApiKeyReplacement = async () => {
    if (!pendingSave) return;
    try {
      setBusyAction("connect");
      const result = await connectIntervalsIcu.mutateAsync({
        ...pendingSave,
        replaceCredentialConfirmed: true,
      });
      setPendingSave(null);
      setApiKey("");
      closeDialog();
      if (result.initialSync?.error) {
        toast.warning(t("intervalsIcu.initialSyncFailed"));
      } else if (result.initialSync) {
        toast.success(t("intervalsIcu.connectAndSyncStarted"));
      } else {
        toast.success(t("intervalsIcu.settingsSaved"));
      }
    } catch (error) {
      console.error("替换 Intervals.icu API 密钥失败：", error);
      toast.error(error instanceof Error ? error.message : t("connectError"));
    } finally {
      setBusyAction(null);
    }
  };

  const requestDisconnect = () => {
    setConfirmDisconnectOpen(true);
  };

  const confirmDisconnect = async () => {
    try {
      setBusyAction("disconnect");
      await disconnectIntervalsIcu.mutateAsync();
      setConfirmDisconnectOpen(false);
      closeDialog();
      toast.success(`Intervals.icu ${t("disconnectSuccess")}`);
    } catch (error) {
      console.error("断开 Intervals.icu 连接失败：", error);
      toast.error(
        error instanceof Error ? error.message : t("disconnectError"),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const apiKeyFields = (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder={t("intervalsIcu.apiKeyPlaceholder")}
          aria-label={t("intervalsIcu.apiKeyLabel")}
          className="min-w-0 flex-1"
          disabled={busy}
        />
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <a
            href={intervalsIcuSettingsUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("intervalsIcu.openApiKeySettings")}
            title={t("intervalsIcu.openApiKeySettings")}
          >
            {t("intervalsIcu.getApiKey")}
            <HugeIcon icon={LinkSquare02Icon} className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </Button>
      </div>
      <p className="break-words text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
        {connected && status.authType === "api_key"
          ? t("intervalsIcu.apiKeyHelpConnected")
          : connected
            ? t("intervalsIcu.apiKeyHelpOAuthConnected")
            : t("intervalsIcu.apiKeyHelp")}
      </p>
    </>
  );

  return (
    <>
      <AdaptiveDialog
        open={open && !confirmDisconnectOpen && !pendingSave}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && busy) return;
          onOpenChange(nextOpen);
        }}
      >
        <AdaptiveDialogContent
          desktopClassName="overflow-x-hidden sm:max-w-lg"
          mobileClassName="overflow-x-hidden"
        >
          <AdaptiveDialogHeader>
            <AdaptiveDialogTitle className="flex items-center gap-2">
              <ThirdPartyProviderLogo provider="intervals_icu" size="md" />
              <span>
                {connected
                  ? t("intervalsIcu.settingsTitle")
                  : t("connectProvider", { provider: "Intervals.icu" })}
              </span>
            </AdaptiveDialogTitle>
            <AdaptiveDialogDescription>
              {t(
                oauthEnabled
                  ? "intervalsIcu.settingsDescription"
                  : "intervalsIcu.apiKeySettingsDescription",
              )}
            </AdaptiveDialogDescription>
          </AdaptiveDialogHeader>
          <div className="min-w-0 space-y-4">
            {connected ? (
              <div className="min-w-0 overflow-hidden rounded-surface bg-surface p-4 text-body text-muted-foreground">
                <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 break-words">
                      {t("intervalsIcu.authTypeLabel")}
                    </span>
                    <Badge
                      variant="outline"
                      className="shrink-0 px-2 py-1 text-caption"
                    >
                      {status.authType === "oauth"
                        ? t("intervalsIcu.oauthAuthMode")
                        : t("intervalsIcu.apiKeyAuthMode")}
                    </Badge>
                  </div>
                  <div className="min-w-0 break-words">
                    {status.authType === "oauth"
                      ? t("intervalsIcu.oauthAthlete", {
                          name:
                            status.oauthAthleteName ??
                            status.externalAthleteId ??
                            "----",
                        })
                      : t("intervalsIcu.keyEnding", {
                          last4: status.credentialLast4 ?? "----",
                        })}
                  </div>
                  <div className="min-w-0 break-words">
                    {t("intervalsIcu.lastDiscovery")}:{" "}
                    {lastSync ?? t("intervalsIcu.neverSynced")}
                  </div>
                  <div className="flex min-w-0 items-center">
                    <Badge variant="secondary" className="shrink-0">
                      {t("connected")}
                    </Badge>
                  </div>
                </div>
                {status.activitySync ? (
                  <div className="mt-2 min-w-0 break-words">
                    {t("intervalsIcu.activityImport")}:{" "}
                    {t(
                      `intervalsIcu.importState.${status.activitySync.status}`,
                    )}
                    {" · "}
                    {t("intervalsIcu.importCounts", {
                      success: status.activitySync.successCount,
                      total: status.activitySync.totalCount,
                      failed: status.activitySync.failedCount,
                      skipped: status.activitySync.skippedCount,
                    })}
                  </div>
                ) : null}
                {status.plannedWorkoutSync?.inboundPermissionMissing &&
                syncPlannedWorkouts ? (
                  <div
                    role="note"
                    className="mt-2 break-words text-caption text-warning"
                  >
                    {t("intervalsIcu.inboundPermissionMissingHint")}
                  </div>
                ) : null}
                {status.lastError ? (
                  <div className="mt-2 break-words text-destructive">
                    {t("syncError")}
                  </div>
                ) : null}
              </div>
            ) : null}
            {oauthEnabled ? (
              <Tabs
                value={authMode}
                onValueChange={(value) => {
                  const nextAuthMode = value as IntervalsIcuAuthMode;
                  setAuthMode(nextAuthMode);
                  if (connected && nextAuthMode !== activeAuthMode) {
                    setImmediateSync(true);
                  }
                }}
                className="min-w-0 w-full"
              >
                <TabsList className="grid min-w-0 w-full grid-cols-2">
                  <TabsTrigger value="oauth" className="min-w-0 px-2 sm:px-3">
                    <HugeIcon icon={ShieldCheckIcon} className="mr-2 h-4 w-4" />
                    {t("intervalsIcu.oauthTab")}
                  </TabsTrigger>
                  <TabsTrigger value="api_key" className="min-w-0 px-2 sm:px-3">
                    <HugeIcon icon={Key01Icon} className="mr-2 h-4 w-4" />
                    {t("intervalsIcu.apiKeyTab")}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="oauth" className="space-y-2">
                  {!viewingCurrentAuthMode ? (
                    <div className="rounded-surface bg-surface p-4 text-body">
                      <div className="flex items-start gap-2">
                        <HugeIcon icon={ShieldCheckIcon} className="mt-1 h-4 w-4 shrink-0 text-success" />
                        <div className="min-w-0 space-y-1">
                          <div className="break-words font-medium">
                            {t("intervalsIcu.oauthTitle")}
                          </div>
                          <p className="break-words text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
                            {t("intervalsIcu.oauthHelp")}
                          </p>
                          {connected && status.authType === "api_key" ? (
                            <p className="break-words text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
                              {t("intervalsIcu.oauthReplaceApiKeyHint")}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </TabsContent>
                <TabsContent value="api_key" className="space-y-2">
                  {apiKeyFields}
                </TabsContent>
              </Tabs>
            ) : (
              <div className="space-y-2">{apiKeyFields}</div>
            )}
            <ThirdPartySyncOptions
              options={[
                ...(showInitialSyncOption
                  ? [
                      {
                        id: "import-recent-activities",
                        label: t("intervalsIcu.syncActivities"),
                        description: t("intervalsIcu.syncActivitiesHelp"),
                        checked: immediateSync,
                        onCheckedChange: setImmediateSync,
                        disabled: busy,
                      },
                    ]
                  : []),
                {
                  id: "import-activities",
                  label: t("intervalsIcu.syncScheduledActivities"),
                  description: t("intervalsIcu.syncScheduledActivitiesHelp"),
                  checked: syncScheduledActivities,
                  onCheckedChange: setSyncScheduledActivities,
                  disabled: busy,
                },
                {
                  id: "import-planned-workouts",
                  label: t("intervalsIcu.syncPlannedWorkouts"),
                  description: t("intervalsIcu.syncPlannedWorkoutsHelp"),
                  checked: syncPlannedWorkouts,
                  onCheckedChange: setSyncPlannedWorkouts,
                  disabled: !intervalsIcuPlannedWorkoutSyncEnabled || busy,
                },
                {
                  id: "export-planned-workouts",
                  label: t("intervalsIcu.exportPlannedWorkouts"),
                  description: t("intervalsIcu.exportPlannedWorkoutsHelp"),
                  checked: exportPlannedWorkouts,
                  onCheckedChange: setExportPlannedWorkouts,
                  disabled: !intervalsIcuPlannedWorkoutSyncEnabled || busy,
                },
                {
                  id: "import-wellness",
                  label: t("intervalsIcu.syncWellness"),
                  description: t("intervalsIcu.syncWellnessHelp"),
                  checked: syncWellness,
                  onCheckedChange: setSyncWellness,
                  disabled: busy,
                },
                {
                  id: "import-athlete-profile",
                  label: t("intervalsIcu.syncSportSettings"),
                  description: t("intervalsIcu.syncSportSettingsHelp"),
                  checked: syncSportSettings,
                  onCheckedChange: setSyncSportSettings,
                  disabled: busy,
                },
              ]}
            />
            {intervalsIcuPlannedWorkoutSyncEnabled ? (
              <ThirdPartyRollingWindowNotice
                notice={t("intervalsIcu.rollingWindowNotice")}
                guideLinkLabel={t("intervalsIcu.rollingWindowGuideLink")}
                guideUrl={buildWorkoutSyncGuideUrl(currentLocale)}
              />
            ) : null}
          </div>
          <AdaptiveDialogFooter
            className={cn(adaptiveDialogFooterActionsClassName, "flex-wrap")}
          >
            <Button
              type="button"
              variant="outline"
              size="dialog-action"
              className={cn(
                adaptiveDialogFooterActionButtonClassName,
                "whitespace-normal text-center leading-tight",
              )}
              onClick={closeDialog}
              disabled={busy}
            >
              {t("disconnectConfirmCancel")}
            </Button>
            {viewingCurrentAuthMode ? (
              <>
                {showSettingsAction &&
                (status.syncPlannedWorkouts || status.exportPlannedWorkouts) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="dialog-action"
                    className={cn(
                      adaptiveDialogFooterActionButtonClassName,
                      "whitespace-normal text-center leading-tight",
                    )}
                    onClick={handleSyncPlannedWorkoutsNow}
                    disabled={busy}
                  >
                    {busyAction === "plan-sync"
                      ? t("intervalsIcu.syncing")
                      : t("intervalsIcu.syncPlannedWorkoutsNow")}
                  </Button>
                ) : null}
                {showSettingsAction ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="dialog-action"
                    className={cn(
                      adaptiveDialogFooterActionButtonClassName,
                      "whitespace-normal text-center leading-tight",
                    )}
                    onClick={handleSaveSettings}
                    disabled={busy}
                  >
                    {busyAction === "settings"
                      ? t("intervalsIcu.savingSettings")
                      : t("intervalsIcu.saveSettings")}
                  </Button>
                ) : null}
                {showDisconnect ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="dialog-action"
                    className={cn(
                      adaptiveDialogFooterActionButtonClassName,
                      "whitespace-normal text-center leading-tight",
                    )}
                    onClick={requestDisconnect}
                    disabled={busy}
                  >
                    {activeAuthMode === "oauth"
                      ? t("intervalsIcu.disconnectOAuth")
                      : t("intervalsIcu.disconnectApiKey")}
                  </Button>
                ) : null}
              </>
            ) : null}
            {showAuthAction ? (
              <Button
                type="button"
                size="dialog-action"
                className={cn(
                  adaptiveDialogFooterActionButtonClassName,
                  "whitespace-normal text-center leading-tight",
                )}
                onClick={
                  authMode === "oauth"
                    ? handleStartOAuth
                    : handleConnectWithApiKey
                }
                disabled={busy}
              >
                {busy
                  ? t("connecting")
                  : authMode === "oauth"
                    ? t("connectProvider", { provider: "Intervals.icu" })
                    : t("intervalsIcu.connectWithApiKey")}
              </Button>
            ) : null}
          </AdaptiveDialogFooter>
        </AdaptiveDialogContent>
      </AdaptiveDialog>

      <AdaptiveDialog
        open={open && Boolean(pendingSave)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !busy) setPendingSave(null);
        }}
      >
        <AdaptiveDialogContent desktopClassName="sm:max-w-md">
          <AdaptiveDialogHeader>
            <AdaptiveDialogTitle>
              {t("intervalsIcu.replaceKeyConfirmTitle")}
            </AdaptiveDialogTitle>
            <AdaptiveDialogDescription>
              {t("intervalsIcu.replaceKeyConfirmDescription")}
            </AdaptiveDialogDescription>
          </AdaptiveDialogHeader>
          <AdaptiveDialogFooter
            className={adaptiveDialogFooterActionsClassName}
          >
            <Button
              type="button"
              variant="outline"
              size="dialog-action"
              className={adaptiveDialogFooterActionButtonClassName}
              onClick={() => setPendingSave(null)}
              disabled={busy}
              autoFocus
            >
              {t("intervalsIcu.replaceKeyCancel")}
            </Button>
            <Button
              type="button"
              size="dialog-action"
              className={adaptiveDialogFooterActionButtonClassName}
              onClick={confirmApiKeyReplacement}
              disabled={busy}
            >
              {busyAction === "connect"
                ? t("connecting")
                : t("intervalsIcu.replaceKeyConfirmAction")}
            </Button>
          </AdaptiveDialogFooter>
        </AdaptiveDialogContent>
      </AdaptiveDialog>

      <AdaptiveDialog
        open={open && confirmDisconnectOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !busy) setConfirmDisconnectOpen(false);
        }}
      >
        <AdaptiveDialogContent desktopClassName="sm:max-w-md">
          <AdaptiveDialogHeader>
            <AdaptiveDialogTitle>
              {t("disconnectConfirmTitle", { provider: "Intervals.icu" })}
            </AdaptiveDialogTitle>
            <AdaptiveDialogDescription>
              {t("disconnectConfirmDescription", {
                provider: "Intervals.icu",
              })}
            </AdaptiveDialogDescription>
          </AdaptiveDialogHeader>
          <AdaptiveDialogFooter
            className={adaptiveDialogFooterActionsClassName}
          >
            <Button
              type="button"
              variant="outline"
              size="dialog-action"
              className={adaptiveDialogFooterActionButtonClassName}
              onClick={() => setConfirmDisconnectOpen(false)}
              disabled={busy}
              autoFocus
            >
              {t("disconnectConfirmCancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="dialog-action"
              className={adaptiveDialogFooterActionButtonClassName}
              onClick={confirmDisconnect}
              disabled={busy}
            >
              {busyAction === "disconnect"
                ? t("disconnecting")
                : t("disconnectConfirmAction")}
            </Button>
          </AdaptiveDialogFooter>
        </AdaptiveDialogContent>
      </AdaptiveDialog>
    </>
  );
}
