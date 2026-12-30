"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { trackMcpEvent } from "@/lib/analytics";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import { useTranslations } from "next-intl";
import {
  ArrowRight01Icon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { MainScrollPageShell } from "@/components/layout/MainScrollPageShell";
import { sectionTitleSpacingClassName } from "@/components/ui/section-header";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { useMcpAccessTokens, useMcpAuditLogs } from "@/api/mcp-tokens";
import type { DesktopMcpPortInfo } from "@/lib/runtime-environment";
import { McpAuditLogsSection } from "./McpAuditLogsSection";
import { McpCopyButton } from "./McpCopyButton";
import { McpDesktopPortCard } from "./McpDesktopPortCard";
import { McpPatSection } from "./McpPatSection";
import { McpHubSkeleton } from "./McpSkeletons";
import type { McpScopeNamespace } from "./McpPermissions";
import {
  buildLocalClientSnippet,
  isLanInsecureHttpUrl,
  isLoopbackOriginUrl,
  LOCAL_CLIENT_TABS,
  resolveMcpEndpoints,
  type LocalClientTabId,
  type ResolvedMcpEndpoints,
} from "./mcp-setup-prompt";

export type McpHubCloudExtension = {
  heroSection: ReactNode;
  oauthAppsSection: ReactNode;
  manualConnectSection: ReactNode;
  scopeNamespace?: McpScopeNamespace;
  resolveOAuthClientLabel?: (label: string | null) => string | null;
};

export type McpHubClientProps = {
  endpoints?: ResolvedMcpEndpoints;
  deploymentMode?: "local" | "cloud";
  cloudExtension?: McpHubCloudExtension;
};

const subscribeNoop = () => () => {};
const getClientHydratedSnapshot = () => true;
const getServerHydratedSnapshot = () => false;

export function McpHubClient({
  endpoints,
  deploymentMode = "local",
  cloudExtension,
}: McpHubClientProps = {}) {
  const t = useTranslations("McpHub");
  useSetPageTitle(t("pageTitle"));

  // Streaming SSR shell components can populate the shared QueryClient
  // runtime-capabilities cache before settings' async RouteIntlProvider subtree
  // hydrates. Keep SSR and the initial hydration pass deterministic so React
  // hydration never diverges (#418).
  const isClientHydrated = useSyncExternalStore(
    subscribeNoop,
    getClientHydratedSnapshot,
    getServerHydratedSnapshot,
  );
  const capabilitiesQuery = useRuntimeCapabilities();
  const capability = capabilitiesQuery.data?.capabilities["agent-api"];
  const isSelfHostMode = isSelfHostModeEnabled(
    process.env.NEXT_PUBLIC_SELF_HOST_MODE,
  );
  const capabilitiesPending =
    isSelfHostMode &&
    (!isClientHydrated ||
      (capabilitiesQuery.isPending && !capabilitiesQuery.isError));
  const effectiveCapability = isClientHydrated ? capability : undefined;
  const enabled = runtimeCapabilityAvailable(effectiveCapability);
  const hubViewedRef = useRef(false);

  useEffect(() => {
    if (!isClientHydrated || !enabled || hubViewedRef.current) return;
    hubViewedRef.current = true;
    trackMcpEvent("mcp_hub_viewed", { deployment_mode: deploymentMode });
  }, [isClientHydrated, enabled, deploymentMode]);

  const tokensQuery = useMcpAccessTokens(enabled);
  const auditLogsQuery = useMcpAuditLogs(20, enabled);

  const tokens = useMemo(
    () => tokensQuery.data?.tokens ?? [],
    [tokensQuery.data],
  );
  const auditLogs = useMemo(
    () => auditLogsQuery.data?.items ?? [],
    [auditLogsQuery.data],
  );
  const activeTokenCount = useMemo(
    () => tokens.filter((item) => item.status === "active").length,
    [tokens],
  );

  // Desktop runtime reports its authoritative active 127.0.0.1:<port>/mcp URL.
  const [desktopPortInfo, setDesktopPortInfo] =
    useState<DesktopMcpPortInfo | null>(null);

  const baseEndpoints = useMemo(
    () => endpoints ?? resolveMcpEndpoints(),
    [endpoints],
  );

  const effectiveEndpoints = useMemo(() => {
    if (deploymentMode === "local" && desktopPortInfo?.mcpUrl) {
      const origin = desktopPortInfo.mcpUrl.replace(/\/mcp$/, "");
      return {
        ...baseEndpoints,
        apiOrigin: origin,
        mcpUrl: desktopPortInfo.mcpUrl,
        setupGuideUrl: `${origin}/mcp/setup.md`,
      };
    }
    return baseEndpoints;
  }, [deploymentMode, desktopPortInfo, baseEndpoints]);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedId = useId();
  const [showManualPrompt, setShowManualPrompt] = useState(false);
  const [activeLocalTab, setActiveLocalTab] =
    useState<LocalClientTabId>("claudeCode");
  const localTabRefs = useRef<
    Partial<Record<LocalClientTabId, HTMLButtonElement | null>>
  >({});
  const localTablistId = useId();

  const localSetupPrompt = useMemo(
    () =>
      t("local.setupPromptTemplate", {
        mcpUrl: effectiveEndpoints.mcpUrl,
        guideUrl: effectiveEndpoints.setupGuideUrl,
      }),
    [t, effectiveEndpoints.mcpUrl, effectiveEndpoints.setupGuideUrl],
  );

  const selectLocalTab = (tabId: LocalClientTabId, shouldFocus = false) => {
    setActiveLocalTab(tabId);
    const node = localTabRefs.current[tabId];
    if (shouldFocus) node?.focus();
    node?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  };

  const handleLocalTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = index;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % LOCAL_CLIENT_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (index - 1 + LOCAL_CLIENT_TABS.length) % LOCAL_CLIENT_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = LOCAL_CLIENT_TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    selectLocalTab(LOCAL_CLIENT_TABS[nextIndex], true);
  };

  if (capabilitiesPending) {
    return (
      <McpHubSkeleton
        deploymentMode={deploymentMode}
        label={t("loading")}
      />
    );
  }

  if (!enabled) {
    return (
      <MainScrollPageShell maxWidthClass="max-w-3xl" className="pb-20 pt-2">
        <div className="rounded-surface bg-neutral-100 p-6 dark:bg-muted/45">
          <h1 className="text-lg font-semibold text-foreground">
            {t("unavailable.title")}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {t("unavailable.description")}
          </p>
        </div>
      </MainScrollPageShell>
    );
  }

  if (deploymentMode === "cloud" && cloudExtension) {
    return (
      <MainScrollPageShell
        maxWidthClass="max-w-4xl"
        className="flex flex-col gap-5 pb-12 [overflow-wrap:anywhere]"
      >
        {cloudExtension.heroSection}
        {cloudExtension.oauthAppsSection}
        <McpAuditLogsSection
          items={auditLogs}
          isLoading={auditLogsQuery.isLoading}
          isError={auditLogsQuery.isError}
          resolveOAuthClientLabel={cloudExtension.resolveOAuthClientLabel}
        />
        <section className="min-w-0 border-t border-divider">
          <h2>
            <button
              className="flex min-h-14 w-full items-center gap-3 rounded-control px-1 py-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
              type="button"
              aria-expanded={advancedOpen}
              aria-controls={advancedId}
              onClick={() => setAdvancedOpen(!advancedOpen)}
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-base font-semibold">
                  {t("advanced.title")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("connect.title")} · {t("tokens.title")}
                  {tokensQuery.data && (
                    <> · {t("status.tokensPill", { count: activeTokenCount })}</>
                  )}
                </span>
              </span>
              <HugeIcon
                icon={ArrowRight01Icon}
                aria-hidden
                className={cn(
                  "size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                  advancedOpen && "rotate-90",
                )}
              />
            </button>
          </h2>
          <div id={advancedId} hidden={!advancedOpen} className="space-y-6 pt-3">
            {cloudExtension.manualConnectSection}
            <McpPatSection
              mode="cloud"
              tokens={tokens}
              isLoading={tokensQuery.isLoading}
              isError={tokensQuery.isError}
              allowNeverExpire={tokensQuery.data?.allowNeverExpire}
              scopeNamespace={cloudExtension.scopeNamespace ?? "OAuthConsent"}
            />
          </div>
        </section>
      </MainScrollPageShell>
    );
  }

  const isLoopback = isLoopbackOriginUrl(effectiveEndpoints.mcpUrl);
  const isLanHttp = isLanInsecureHttpUrl(effectiveEndpoints.mcpUrl);

  return (
    <MainScrollPageShell
      maxWidthClass="max-w-4xl"
      className="flex flex-col gap-5 pb-12 [overflow-wrap:anywhere]"
    >
      {/* Block 1: Service Status, Local URL & Desktop Fixed Port */}
      <section className="min-w-0">
        <header className={cn("px-1 py-1", sectionTitleSpacingClassName)}>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-foreground md:text-2xl">
              {t("heading")}
            </h1>
            <Badge variant="success">{t("local.statusReady")}</Badge>
          </div>
          <p className="mt-1 text-pretty text-sm leading-5 text-muted-foreground">
            {t("local.subheading")}
          </p>
        </header>

        <div className="space-y-4 rounded-control bg-card p-4 shadow-card sm:p-5">
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">
              {t("local.urlLabel")}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center rounded-control bg-muted px-4 py-3">
                <code
                  className="block min-w-0 flex-1 whitespace-pre-wrap font-mono text-xs text-foreground sm:text-sm"
                  data-testid="mcp-endpoint-url"
                >
                  {effectiveEndpoints.mcpUrl}
                </code>
              </div>
              <McpCopyButton
                value={effectiveEndpoints.mcpUrl}
                label={t("actions.copyUrl")}
                copiedLabel={t("actions.copied")}
                failedLabel={t("actions.copyFailed")}
                variant="secondary"
                size="control"
                onCopyResult={(ok) => {
                  if (ok) {
                    trackMcpEvent("mcp_setup_copied", {
                      client_tab: "endpoint_url",
                      deployment_mode: deploymentMode,
                    });
                  }
                }}
                className="w-full sm:w-auto"
              />
            </div>
          </div>

          <McpDesktopPortCard onPortInfoLoaded={setDesktopPortInfo} />

          {isLoopback ? (
            <p
              data-testid="mcp-local-loopback-hint"
              className="flex items-start gap-2 text-xs leading-5 text-muted-foreground"
            >
              <HugeIcon
                icon={InformationCircleIcon}
                className="mt-1 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{t("local.loopbackHint")}</span>
            </p>
          ) : isLanHttp ? (
            <p
              data-testid="mcp-local-lan-http-hint"
              className="flex items-start gap-2 text-xs leading-5 text-muted-foreground"
            >
              <HugeIcon
                icon={InformationCircleIcon}
                className="mt-1 size-4 shrink-0 text-warning"
                aria-hidden="true"
              />
              <span>{t("local.lanHttpHint")}</span>
            </p>
          ) : null}
        </div>
      </section>

      {/* Block 2: Personal Access Tokens */}
      <McpPatSection
        mode="local"
        tokens={tokens}
        isLoading={tokensQuery.isLoading}
        isError={tokensQuery.isError}
        allowNeverExpire={true}
        scopeNamespace="McpHub"
        localSetupPrompt={localSetupPrompt}
      />

      {/* Block 3: ReadMe-style Connect Your AI Client */}
      <section className="min-w-0 space-y-3">
        <div className="px-1">
          <h2 className="text-base font-semibold text-foreground">
            {t("local.connectTitle")}
          </h2>
          <p className="mt-1 text-mobile-caption leading-5 text-muted-foreground pc:text-xs">
            {t("local.connectDescription")}
          </p>
        </div>

        {/* Primary: One-Click Copy AI Setup Instruction */}
        <div className="space-y-3 rounded-control bg-card p-4 shadow-card sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <h3 className="text-sm font-semibold text-foreground">
                {t("local.autoSetupTitle")}
              </h3>
              <p className="text-xs leading-5 text-muted-foreground">
                {t("local.autoSetupDescription")}
              </p>
            </div>
            <McpCopyButton
              value={localSetupPrompt}
              label={t("local.copySetupInstruction")}
              copiedLabel={t("local.copiedSetupInstruction")}
              failedLabel={t("actions.copyFailed")}
              variant="brand"
              size="control"
              testId="copy-local-setup-prompt-button"
              onCopyResult={(ok) => {
                setShowManualPrompt(!ok);
                if (ok) {
                  trackMcpEvent("mcp_setup_copied", {
                    client_tab: "setup_prompt",
                    deployment_mode: deploymentMode,
                  });
                }
              }}
              className="min-h-11 w-full shrink-0 sm:w-auto pc:min-h-9"
            />
          </div>

          {showManualPrompt ? (
            <div className="space-y-2 rounded-control bg-muted/50 p-4 dark:bg-background/50">
              <p role="alert" className="text-xs font-medium text-warning">
                {t("local.manualFallbackHint")}
              </p>
              <textarea
                readOnly
                rows={5}
                value={localSetupPrompt}
                aria-label={t("local.setupPromptLabel")}
                data-testid="local-setup-prompt-fallback"
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.currentTarget.select()}
                className="w-full resize-none rounded-compact bg-neutral-100 p-3 text-xs leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-muted/60"
              />
            </div>
          ) : (
            <details className="group">
              <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-compact py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <HugeIcon
                  icon={ArrowRight01Icon}
                  className="h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-90"
                  aria-hidden="true"
                />
                <span>{t("local.previewPromptToggle")}</span>
              </summary>
              <div className="mt-2 rounded-control bg-neutral-100 p-4 dark:bg-muted/45">
                <p className="select-all whitespace-pre-wrap [overflow-wrap:anywhere] text-xs leading-5 text-foreground/90">
                  {localSetupPrompt}
                </p>
              </div>
            </details>
          )}
        </div>

        {/* Secondary: Manual Client Configuration Tabs (Single-Row Scrollable) */}
        <div className="space-y-3 rounded-control bg-neutral-100 p-4 dark:bg-muted/45 sm:p-5">
          <div className="text-xs font-medium text-muted-foreground">
            {t("local.manualConfigTitle")}
          </div>
          <div
            role="tablist"
            aria-label={t("local.tablistLabel")}
            className="flex flex-nowrap items-center gap-1 overflow-x-auto rounded-control bg-muted/90 p-1 dark:bg-background/40"
          >
            {LOCAL_CLIENT_TABS.map((tabId, index) => {
              const selected = activeLocalTab === tabId;
              return (
                <button
                  key={tabId}
                  ref={(node) => {
                    localTabRefs.current[tabId] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`${localTablistId}-tab-${tabId}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectLocalTab(tabId)}
                  onKeyDown={(event) => handleLocalTabKeyDown(event, index)}
                  className={cn(
                    "relative shrink-0 min-h-11 pc:min-h-8 rounded-compact px-3 py-2 text-xs transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                    "text-muted-foreground hover:text-foreground",
                    "aria-selected:bg-card aria-selected:font-medium aria-selected:text-foreground aria-selected:shadow-card",
                    "aria-selected:after:absolute aria-selected:after:inset-x-3 aria-selected:after:bottom-1 aria-selected:after:h-0.5 aria-selected:after:rounded-full aria-selected:after:bg-foreground aria-selected:after:content-['']",
                    "forced-colors:aria-selected:outline forced-colors:aria-selected:outline-2",
                  )}
                >
                  {t(`local.clients.${tabId}.label`)}
                </button>
              );
            })}
          </div>

          <div>
            {LOCAL_CLIENT_TABS.map((tabId) => {
              const selected = activeLocalTab === tabId;
              const snippet = buildLocalClientSnippet(
                tabId,
                effectiveEndpoints.mcpUrl,
              );
              return (
                <div
                  key={tabId}
                  role="tabpanel"
                  aria-labelledby={`${localTablistId}-tab-${tabId}`}
                  hidden={!selected}
                >
                  {selected ? (
                    <div className="space-y-3">
                      <p className="text-xs leading-5 text-muted-foreground">
                        {t(`local.clients.${tabId}.hint`)}
                      </p>
                      <div className="rounded-control bg-background/90 p-4 dark:bg-background/50">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground">
                            {t("local.configSnippetLabel")}
                          </span>
                          <McpCopyButton
                            key={snippet}
                            value={snippet}
                            label={t("actions.copyConfig")}
                            copiedLabel={t("actions.copied")}
                            failedLabel={t("actions.copyFailed")}
                            size="xs"
                            variant="ghost"
                            onCopyResult={(ok) => {
                              if (ok) {
                                trackMcpEvent("mcp_setup_copied", {
                                  client_tab: tabId,
                                  deployment_mode: deploymentMode,
                                });
                              }
                            }}
                          />
                        </div>
                        <pre
                          data-testid="local-client-config-snippet"
                          className="whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-xs leading-relaxed text-foreground/90"
                        >
                          <code>{snippet}</code>
                        </pre>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Block 4: Collapsible Recent Audit Log */}
      <McpAuditLogsSection
        items={auditLogs}
        isLoading={auditLogsQuery.isLoading}
        isError={auditLogsQuery.isError}
        collapsible
      />
    </MainScrollPageShell>
  );
}
