"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { trackMcpEvent } from "@/lib/analytics";
import {
  Add01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  allowedTokenScopes,
  canApproveMcp,
  defaultTokenScopes,
  requiresMemoryRead,
} from "@shared/mcp-permissions";
import {
  useCreateMcpAccessToken,
  useRevokeMcpAccessToken,
  type McpAccessTokenSummary,
} from "@/api/mcp-tokens";
import { McpConnectionDetails } from "./McpConnectionDetails";
import { McpCopyButton } from "./McpCopyButton";
import { McpTokenListSkeleton } from "./McpSkeletons";
import {
  McpPermissions,
  ScopeGroups,
  ScopeRisks,
  permissionPreset,
  useScopeName,
  type McpScopeNamespace,
} from "./McpPermissions";
import {
  formatMcpShortDate,
  formatMcpShortDateTime,
} from "./McpAuditLogsSection";

type CloudScopePreset = "readonly" | "coach" | "custom";
const EXPIRY_OPTIONS = [30, 90, 180, 365] as const;

export function McpPatSection({
  mode,
  tokens,
  isLoading,
  isError,
  allowNeverExpire,
  scopeNamespace,
  localSetupPrompt,
}: {
  mode: "local" | "cloud";
  tokens: McpAccessTokenSummary[];
  isLoading: boolean;
  isError: boolean;
  allowNeverExpire?: boolean;
  scopeNamespace: McpScopeNamespace;
  localSetupPrompt?: string;
}) {
  const t = useTranslations("McpHub");
  const formatScopeLabel = useScopeName(scopeNamespace);
  const nameErrorId = useId();
  const tokenButton = useRef<HTMLButtonElement>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [tokenName, setTokenName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [cloudPreset, setCloudPreset] = useState<CloudScopePreset>("readonly");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    ...defaultTokenScopes,
  ]);
  const [expiresInDays, setExpiresInDays] = useState<number | null>(90);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<{
    name: string;
    token: string;
    expiresAt: string | null;
  } | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<{
    id: string;
    label: string;
    scopes: string[];
  } | null>(null);

  const createTokenMutation = useCreateMcpAccessToken();
  const revokeTokenMutation = useRevokeMcpAccessToken();

  const canSelectNeverExpire = mode === "local" || allowNeverExpire === true;

  const effectiveScopes = useMemo(() => {
    if (mode === "cloud") {
      if (cloudPreset === "readonly") return [...defaultTokenScopes];
      if (cloudPreset === "coach") return [...allowedTokenScopes];
      return selectedScopes;
    }
    return selectedScopes;
  }, [mode, cloudPreset, selectedScopes]);

  const handleOpenCreateDialog = () => {
    setFormError(null);
    setCreatedToken(null);
    setTokenName("");
    setNameTouched(false);
    setCloudPreset("readonly");
    setSelectedScopes([...defaultTokenScopes]);
    setExpiresInDays(90);
    setCreateOpen(true);
  };

  const handleCreateDialogChange = (open: boolean) => {
    if (createTokenMutation.isPending) return;
    setCreateOpen(open);
    if (!open) {
      setCreatedToken(null);
      createTokenMutation.reset();
      setFormError(null);
      setNameTouched(false);
    }
  };

  const handleCreateToken = async () => {
    setNameTouched(true);
    const trimmed = tokenName.trim();
    if (!trimmed) {
      setFormError(t("tokens.errors.nameRequired"));
      return;
    }
    if (effectiveScopes.length === 0) {
      setFormError(t("tokens.errors.scopeRequired"));
      return;
    }
    if (!canApproveMcp(effectiveScopes)) {
      setFormError(
        t(
          requiresMemoryRead(effectiveScopes)
            ? "permissions.write"
            : "permissions.planWrite",
        ),
      );
      return;
    }
    setFormError(null);
    try {
      const result = await createTokenMutation.mutateAsync({
        name: trimmed,
        scopes: effectiveScopes,
        expiresInDays,
      });
      setCreatedToken({
        name: result.accessToken.name,
        token: result.token,
        expiresAt: result.accessToken.expiresAt,
      });
      trackMcpEvent("mcp_token_created", {
        permission_preset:
          mode === "cloud"
            ? cloudPreset
            : (permissionPreset(effectiveScopes) ?? "custom"),
        expires_in_days: expiresInDays ?? 0,
        never_expires: expiresInDays === null,
        deployment_mode: mode,
      });
      toast.success(t("tokens.createdToast"));
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : t("tokens.errors.createFailed");
      setFormError(message);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await revokeTokenMutation.mutateAsync(revokeTarget.id);
      trackMcpEvent("mcp_token_revoked", {
        permission_preset: permissionPreset(revokeTarget.scopes) ?? "custom",
        deployment_mode: mode,
      });
      toast.success(t("tokens.revokedToast"));
      setRevokeTarget(null);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("tokens.errors.revokeFailed"),
      );
    }
  };

  const renderTokenStatusBadge = (status: McpAccessTokenSummary["status"]) => {
    if (status === "active") {
      return <Badge variant="success">{t("tokens.status.active")}</Badge>;
    }
    if (status === "expired") {
      return <Badge variant="warning">{t("tokens.status.expired")}</Badge>;
    }
    return <Badge variant="secondary">{t("tokens.status.revoked")}</Badge>;
  };

  const summarizeLocalScopes = (scopes: string[]) => {
    const presetKey = permissionPreset(scopes, { patOnly: true });
    if (presetKey === "basic") {
      return `${t("permissions.basic")} · ${t("permissions.read")}`;
    }
    if (presetKey) {
      return t(`permissions.${presetKey}`);
    }
    return scopes.map(formatScopeLabel).join(" · ");
  };

  const nameInlineError =
    nameTouched && !tokenName.trim() ? t("tokens.errors.nameRequired") : null;
  const expirySelectValue =
    expiresInDays === null ? "never" : String(expiresInDays);
  const HeadingTag = mode === "local" ? "h2" : "h3";

  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <HeadingTag className="text-base font-semibold text-foreground">
            {t("tokens.title")}
          </HeadingTag>
          <p className="mt-1 text-mobile-caption leading-5 text-muted-foreground pc:text-xs">
            {mode === "local"
              ? t("local.tokensDescription")
              : t("tokens.description")}
          </p>
        </div>
        <Button
          type="button"
          variant={mode === "local" ? "brand" : "secondary"}
          size="sm"
          className="w-fit shrink-0 gap-2"
          ref={tokenButton}
          data-testid="mcp-create-token-button"
          onClick={handleOpenCreateDialog}
        >
          <HugeIcon
            icon={Add01Icon}
            className="h-3.5 w-3.5"
            aria-hidden="true"
          />
          <span>{t("tokens.createAction")}</span>
        </Button>
      </div>

      <div className="rounded-control bg-neutral-100 dark:bg-muted/45">
        {isError ? (
          <p role="alert" className="p-4 text-sm">
            {t("loadFailed")}
          </p>
        ) : isLoading ? (
          <McpTokenListSkeleton label={t("loading")} />
        ) : tokens.length === 0 ? (
          <div className="px-5 py-6 text-sm text-muted-foreground">
            {t("tokens.empty")}
          </div>
        ) : (
          <div className="divide-y divide-divider">
            {tokens.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="[overflow-wrap:anywhere] text-sm font-medium text-foreground">
                      {item.name}
                    </span>
                    {mode === "cloud" ? (
                      <span className="text-xs">{t("connection.site")}</span>
                    ) : null}
                    {renderTokenStatusBadge(item.status)}
                    <code className="rounded-compact bg-background/80 px-2 py-1 font-mono text-caption text-muted-foreground dark:bg-background/40">
                      {item.tokenPrefix}…
                    </code>
                  </div>
                  {mode === "local" ? (
                    <>
                      <p className="text-xs leading-5 text-foreground/90">
                        {summarizeLocalScopes(item.scopes)}
                      </p>
                      <p className="text-xs tabular-nums text-muted-foreground">
                        {t("local.tokenAuthorizedMeta", {
                          created: formatMcpShortDateTime(item.createdAt),
                          expires: item.expiresAt
                            ? formatMcpShortDate(item.expiresAt)
                            : t("tokens.neverExpiresShort"),
                        })}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground">
                        {t("tokens.meta", {
                          lastUsed: formatMcpShortDate(item.lastUsedAt),
                          expires: item.expiresAt
                            ? formatMcpShortDate(item.expiresAt)
                            : t("tokens.neverExpiresShort"),
                        })}
                      </p>
                      <p className="text-xs leading-5">
                        {item.scopes.map(formatScopeLabel).join(" · ")}
                      </p>
                      <McpConnectionDetails
                        connection={item}
                        formatDate={formatMcpShortDateTime}
                      />
                    </>
                  )}
                </div>
                {item.status === "active" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-fit shrink-0 text-destructive hover:bg-destructive-soft hover:text-destructive"
                    onClick={() =>
                      setRevokeTarget({
                        id: item.id,
                        label: item.name,
                        scopes: item.scopes,
                      })
                    }
                  >
                    <HugeIcon
                      icon={Delete02Icon}
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                    <span>{t("actions.revoke")}</span>
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create PAT & One-Time Token Reveal Dialog */}
      <Dialog open={createOpen} onOpenChange={handleCreateDialogChange}>
        <DialogContent
          showFallbackTitle={false}
          showCloseButton={!createTokenMutation.isPending}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            tokenButton.current?.focus();
          }}
          className={cn(
            "flex flex-col overflow-hidden pb-[max(1rem,env(safe-area-inset-bottom))] [overflow-wrap:anywhere] [&_[data-slot=dialog-header]]:shrink-0 [&_[data-slot=dialog-header]]:pr-12 [&_[data-slot=dialog-header]]:text-left [&_[data-slot=dialog-footer]]:shrink-0 [&_[data-slot=dialog-footer]]:flex-row [&_[data-slot=dialog-footer]]:flex-wrap [&_[data-slot=dialog-footer]]:justify-end",
            !createdToken &&
              (mode === "local" || cloudPreset === "custom") &&
              "pc:max-w-3xl",
          )}
        >
          {createdToken ? (
            <>
              <DialogHeader>
                <div className="mb-1 flex items-center gap-2 text-brand-text">
                  <HugeIcon
                    icon={CheckmarkCircle02Icon}
                    className="h-5 w-5 shrink-0"
                    aria-hidden="true"
                  />
                  <DialogTitle>{t("tokens.revealTitle")}</DialogTitle>
                </div>
                <DialogDescription>
                  {t("tokens.revealWarning")}
                </DialogDescription>
              </DialogHeader>

              <div className="min-h-0 space-y-3 overflow-y-auto py-1">
                <div className="rounded-control bg-neutral-100 p-3 dark:bg-muted/60">
                  <div className="mb-2 text-xs font-medium text-muted-foreground">
                    {createdToken.name}
                  </div>
                  <code
                    className="block select-all break-all font-mono text-xs leading-relaxed text-foreground"
                    data-testid="mcp-created-token-value"
                  >
                    {createdToken.token}
                  </code>
                </div>
                {mode === "local" ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("local.revealEnvHint")}
                  </p>
                ) : null}
              </div>

              <DialogFooter className="gap-2 sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <McpCopyButton
                    value={createdToken.token}
                    label={t("actions.copyToken")}
                    copiedLabel={t("actions.copied")}
                    failedLabel={t("actions.copyFailed")}
                    variant="brand"
                    size="sm"
                    testId="mcp-copy-created-token"
                  />
                  {mode === "local" && localSetupPrompt ? (
                    <McpCopyButton
                      value={localSetupPrompt}
                      label={t("local.copySetupInstruction")}
                      copiedLabel={t("actions.copied")}
                      failedLabel={t("actions.copyFailed")}
                      variant="secondary"
                      size="sm"
                      testId="mcp-copy-safe-prompt-from-reveal"
                    />
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleCreateDialogChange(false)}
                >
                  {t("actions.dismiss")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{t("tokens.createDialog.title")}</DialogTitle>
                <DialogDescription>
                  {t("tokens.createDialog.description")}
                </DialogDescription>
              </DialogHeader>

              <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-1">
                <div className="space-y-2">
                  <Label htmlFor="mcp-token-name">
                    {t("tokens.createDialog.nameLabel")}
                  </Label>
                  <Input
                    id="mcp-token-name"
                    autoFocus
                    value={tokenName}
                    aria-invalid={nameInlineError ? "true" : "false"}
                    aria-describedby={nameInlineError ? nameErrorId : undefined}
                    onBlur={() => setNameTouched(true)}
                    onChange={(event) => {
                      setTokenName(event.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder={t("tokens.createDialog.namePlaceholder")}
                    maxLength={80}
                  />
                  {nameInlineError ? (
                    <p
                      id={nameErrorId}
                      className="text-xs text-destructive"
                    >
                      {nameInlineError}
                    </p>
                  ) : null}
                </div>

                {mode === "local" ? (
                  <div className="space-y-2">
                    <Label>{t("tokens.createDialog.presetLabel")}</Label>
                    <McpPermissions
                      patOnly
                      scopeNamespace={scopeNamespace}
                      value={selectedScopes}
                      onChange={setSelectedScopes}
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label>{t("tokens.createDialog.presetLabel")}</Label>
                    <div className="grid grid-cols-1 gap-1 rounded-control bg-muted p-1">
                      {(["readonly", "coach", "custom"] as const).map(
                        (option) => {
                          const active = cloudPreset === option;
                          return (
                            <button
                              key={option}
                              aria-pressed={active}
                              type="button"
                              onClick={() => {
                                setCloudPreset(option);
                                if (option === "readonly") {
                                  setSelectedScopes([...defaultTokenScopes]);
                                } else if (option === "coach") {
                                  setSelectedScopes([...allowedTokenScopes]);
                                }
                              }}
                              className={cn(
                                "rounded-control px-4 py-3 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                  ? "bg-card font-medium text-foreground shadow-card"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {t(`tokens.presets.${option}`)}
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="mcp-token-expiry">
                    {t("tokens.createDialog.expiryLabel")}
                  </Label>
                  <Select
                    value={expirySelectValue}
                    onValueChange={(value) =>
                      setExpiresInDays(value === "never" ? null : Number(value))
                    }
                  >
                    <SelectTrigger id="mcp-token-expiry" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EXPIRY_OPTIONS.map((days) => (
                        <SelectItem key={days} value={String(days)}>
                          {t("tokens.expiryDays", { days })}
                        </SelectItem>
                      ))}
                      {canSelectNeverExpire ? (
                        <SelectItem value="never">
                          {t("tokens.neverExpires")}
                        </SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </div>

                {mode === "cloud" ? (
                  <>
                    <ScopeRisks value={effectiveScopes} />
                    {cloudPreset === "custom" && (
                      <ScopeGroups
                        scopes={allowedTokenScopes}
                        value={effectiveScopes}
                        scopeNamespace={scopeNamespace}
                        onChange={setSelectedScopes}
                      />
                    )}
                  </>
                ) : null}
              </div>

              {formError ? (
                <p role="alert" className="text-xs text-destructive">
                  {formError}
                </p>
              ) : null}

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCreateDialogChange(false)}
                >
                  {t("actions.cancel")}
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  className="gap-2"
                  disabled={createTokenMutation.isPending}
                  onClick={() => void handleCreateToken()}
                >
                  {createTokenMutation.isPending ? (
                    <HugeIcon
                      icon={Loading03Icon}
                      className="size-3.5 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>
                    {createTokenMutation.isPending
                      ? t("tokens.createDialog.creating")
                      : t("tokens.createDialog.submit")}
                  </span>
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke Confirmation Dialog */}
      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open && !revokeTokenMutation.isPending) setRevokeTarget(null);
        }}
      >
        <DialogContent
          showFallbackTitle={false}
          className="pc:max-w-sm [overflow-wrap:anywhere]"
        >
          <DialogHeader>
            <DialogTitle>{t("revokeDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("revokeDialog.description", {
                name: revokeTarget?.label ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              autoFocus
              onClick={() => setRevokeTarget(null)}
            >
              {t("actions.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="gap-2"
              disabled={revokeTokenMutation.isPending}
              onClick={() => void handleConfirmRevoke()}
            >
              {revokeTokenMutation.isPending ? (
                <HugeIcon
                  icon={Loading03Icon}
                  className="size-3.5 motion-safe:animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              <span>{t("actions.confirmRevoke")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
