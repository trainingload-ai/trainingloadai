"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  InformationCircleIcon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getDesktopRuntime,
  type DesktopMcpPortInfo,
} from "@/lib/runtime-environment";

const MIN_PORT = 1024;
const MAX_PORT = 65535;

export function McpDesktopPortCard({
  onPortInfoLoaded,
}: {
  onPortInfoLoaded?: (info: DesktopMcpPortInfo | null) => void;
}) {
  const t = useTranslations("McpHub.local.desktopPort");
  const [portInfo, setPortInfo] = useState<DesktopMcpPortInfo | null>(null);
  const [fallbackFromPort, setFallbackFromPort] = useState<number | null>(null);
  const [portLoading, setPortLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [portInput, setPortInput] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const hintId = useId();
  const errorId = useId();

  useEffect(() => {
    const desktop = getDesktopRuntime();
    if (!desktop?.mcpPort) {
      onPortInfoLoaded?.(null);
      return;
    }
    let active = true;
    setPortLoading(true);
    void desktop.mcpPort
      .get()
      .then((info) => {
        if (!active) return;
        setPortInfo(info);
        setFallbackFromPort(info?.isFallback ? info.configuredPort : null);
        setPortLoading(false);
        onPortInfoLoaded?.(info);
      })
      .catch(() => {
        if (!active) return;
        setPortLoading(false);
        onPortInfoLoaded?.(null);
      });
    return () => {
      active = false;
    };
  }, [onPortInfoLoaded]);

  if (!portInfo) {
    if (!portLoading) return null;
    return (
      <div
        role="status"
        aria-busy="true"
        className="flex items-center justify-between gap-2 border-t border-divider pt-3"
      >
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-14" />
          <Skeleton className="h-6 w-14 rounded-compact" />
        </div>
        <Skeleton className="h-7 w-16 rounded-control" />
      </div>
    );
  }

  const requiresRestart = portInfo.configuredPort !== portInfo.activePort;

  const mapDesktopPortError = (error: unknown): string => {
    const raw = error instanceof Error ? error.message : String(error ?? "");
    if (
      raw.includes("INVALID_DESKTOP_LOCAL_PORT") ||
      (/1024|65535|invalid|range|port/i.test(raw) &&
        !/ipc|invoke|remote/i.test(raw))
    ) {
      return t("invalidRange");
    }
    return t("saveFailed");
  };

  const trimmed = portInput.trim();
  const parsed = Number(trimmed);
  const isPortValid =
    trimmed !== "" &&
    /^\d+$/.test(trimmed) &&
    Number.isInteger(parsed) &&
    parsed >= MIN_PORT &&
    parsed <= MAX_PORT;
  const validationError =
    submitError ?? (touched && !isPortValid ? t("invalidRange") : null);

  const handleOpen = () => {
    setPortInput(String(portInfo.configuredPort));
    setTouched(false);
    setSubmitError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const desktop = getDesktopRuntime();
    if (!desktop?.mcpPort) return;
    setTouched(true);
    if (!isPortValid) return;

    setSaving(true);
    setSubmitError(null);
    try {
      const result = await desktop.mcpPort.set(parsed);
      setPortInfo((prev) =>
        prev ? { ...prev, configuredPort: result.configuredPort } : prev,
      );
      setDialogOpen(false);
      toast.success(
        result.requiresRestart
          ? t("savedRestartToast", { port: result.configuredPort })
          : t("savedToast", { port: result.configuredPort }),
      );
    } catch (error) {
      setSubmitError(mapDesktopPortError(error));
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    const desktop = getDesktopRuntime();
    if (!desktop?.mcpPort) return;
    setSaving(true);
    setSubmitError(null);
    try {
      const result = await desktop.mcpPort.set(null);
      setPortInfo((prev) =>
        prev ? { ...prev, configuredPort: result.configuredPort } : prev,
      );
      setDialogOpen(false);
      toast.success(
        result.requiresRestart
          ? t("savedRestartToast", { port: result.configuredPort })
          : t("savedToast", { port: result.configuredPort }),
      );
    } catch (error) {
      setSubmitError(mapDesktopPortError(error));
    } finally {
      setSaving(false);
    }
  };

  const handleRestart = async () => {
    const desktop = getDesktopRuntime();
    if (!desktop?.mcpPort || restarting) return;
    setRestarting(true);
    try {
      await desktop.mcpPort.relaunch();
    } catch {
      setRestarting(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-divider pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">{t("label")}</span>
          <code
            data-testid="desktop-mcp-active-port"
            className="rounded-compact bg-muted px-2 py-1 font-mono text-xs font-medium text-foreground"
          >
            {portInfo.activePort}
          </code>
          {portInfo.isFallback ? (
            <Badge variant="warning">{t("fallbackBadge")}</Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {requiresRestart ? (
            <Button
              type="button"
              variant="brand"
              size="xs"
              className="gap-1"
              disabled={restarting}
              data-testid="desktop-mcp-restart-button"
              onClick={() => void handleRestart()}
            >
              {restarting ? (
                <HugeIcon
                  icon={Loading03Icon}
                  className="size-3 motion-safe:animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              <span>{t("restartNow")}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-testid="desktop-mcp-edit-port-button"
            onClick={handleOpen}
          >
            {t("changeAction")}
          </Button>
        </div>
      </div>

      {portInfo.isFallback ? (
        <p
          role="status"
          data-testid="desktop-mcp-fallback-warning"
          className="flex items-start gap-2 rounded-control bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground"
        >
          <HugeIcon
            icon={InformationCircleIcon}
            className="mt-1 size-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          <span>
            {t("fallbackWarning", {
              configuredPort: fallbackFromPort ?? portInfo.configuredPort,
              activePort: portInfo.activePort,
            })}
          </span>
        </p>
      ) : null}

      {requiresRestart ? (
        <p
          role="status"
          data-testid="desktop-mcp-restart-hint"
          className="text-xs leading-5 text-muted-foreground"
        >
          {t("restartPendingHint", { port: portInfo.configuredPort })}
        </p>
      ) : null}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!saving) setDialogOpen(open);
        }}
      >
        <DialogContent
          showFallbackTitle={false}
          className="pc:max-w-sm [overflow-wrap:anywhere]"
        >
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
            <DialogDescription>{t("dialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <Label htmlFor="desktop-mcp-port-input">{t("inputLabel")}</Label>
            <p id={hintId} className="text-xs text-muted-foreground">
              {t("inputHint", { defaultPort: portInfo.defaultPort })}
            </p>
            <Input
              id="desktop-mcp-port-input"
              type="text"
              inputMode="numeric"
              autoFocus
              value={portInput}
              aria-invalid={validationError ? "true" : "false"}
              aria-describedby={
                validationError ? `${hintId} ${errorId}` : hintId
              }
              onBlur={() => setTouched(true)}
              onChange={(event) => {
                setPortInput(event.target.value);
                setSubmitError(null);
              }}
            />
            {validationError ? (
              <p
                id={errorId}
                role="alert"
                className="text-xs text-destructive"
              >
                {validationError}
              </p>
            ) : null}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => void handleResetDefault()}
            >
              {t("resetDefault", { defaultPort: portInfo.defaultPort })}
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => setDialogOpen(false)}
              >
                {t("cancel")}
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                className="gap-2"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <HugeIcon
                    icon={Loading03Icon}
                    className="size-3.5 motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                <span>{saving ? t("saving") : t("save")}</span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
