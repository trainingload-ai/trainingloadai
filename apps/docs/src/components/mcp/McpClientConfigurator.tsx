"use client";

import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { ArrowRight, MessageSquareText, Terminal } from "lucide-react";
import {
  isMcpClientId,
  MCP_CLIENTS,
  type McpClientId,
} from "@/lib/mcp-landing";
import { withLocalePath } from "@/lib/locale-url";
import { cn } from "@/lib/utils";
import { McpCopyAction } from "./McpCopyAction";
import styles from "./mcp-landing.module.css";

export type McpClientVariantCopy = {
  label: string;
  summary: string;
  steps: readonly string[];
  firstPrompt: string;
};

export type McpClientCopyItem = {
  summary: string;
  steps: readonly string[];
  firstPrompt: string;
  variants?: Record<string, McpClientVariantCopy>;
};

export type McpConfiguratorCopy = {
  tablistAriaLabel: string;
  variantGroupAriaLabel: string;
  stepsHeading: string;
  configHeading: string;
  firstPromptHeading: string;
  copyConfig: string;
  copyPrompt: string;
  copied: string;
  copyFailed: string;
  fullGuideLink: string;
  clients: Record<McpClientId, McpClientCopyItem>;
};

function subscribeToLocation(callback: () => void) {
  window.addEventListener("hashchange", callback);
  window.addEventListener("popstate", callback);
  return () => {
    window.removeEventListener("hashchange", callback);
    window.removeEventListener("popstate", callback);
  };
}

function readUrlClientSnapshot(): McpClientId | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const queryClient = params.get("client")?.toLowerCase();
  if (isMcpClientId(queryClient)) return queryClient;
  const hashMatch = window.location.hash.match(/client=([a-z0-9-]+)/i);
  const hashClient = hashMatch?.[1]?.toLowerCase();
  return isMcpClientId(hashClient) ? hashClient : null;
}

function getServerClientSnapshot(): McpClientId | null {
  return null;
}

export function McpClientConfigurator({
  lang,
  copy,
}: {
  lang: string;
  copy: McpConfiguratorCopy;
}) {
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<McpClientId, HTMLButtonElement | null>>>(
    {},
  );
  const urlClient = useSyncExternalStore(
    subscribeToLocation,
    readUrlClientSnapshot,
    getServerClientSnapshot,
  );
  const [manualClient, setManualClient] = useState<McpClientId | null>(null);
  const [selectedVariants, setSelectedVariants] = useState<
    Record<string, string>
  >({
    gemini: "app",
    claude: "desktop",
  });

  const selectedClient: McpClientId = manualClient ?? urlClient ?? "gemini";

  const activeConfig =
    MCP_CLIENTS.find((client) => client.id === selectedClient) ??
    MCP_CLIENTS[0];
  const activeCopy = copy.clients[activeConfig.id];

  const activeVariantId = activeConfig.variants
    ? (selectedVariants[activeConfig.id] ?? activeConfig.variants[0].id)
    : null;
  const activeVariantConfig = activeConfig.variants?.find(
    (variant) => variant.id === activeVariantId,
  );
  const activeVariantCopy =
    activeVariantId && activeCopy.variants
      ? activeCopy.variants[activeVariantId]
      : undefined;

  const summary = activeVariantCopy?.summary ?? activeCopy.summary;
  const steps = activeVariantCopy?.steps ?? activeCopy.steps;
  const firstPrompt = activeVariantCopy?.firstPrompt ?? activeCopy.firstPrompt;
  const snippets =
    activeVariantConfig?.snippets ?? activeConfig.snippets ?? [];
  const guideHref = withLocalePath(
    lang,
    activeVariantConfig?.guideHref ?? activeConfig.guideHref,
  );

  function selectClient(clientId: McpClientId, focusTab = false) {
    setManualClient(clientId);
    const node = tabRefs.current[clientId];
    if (node) {
      node.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focusTab) {
        node.focus();
      }
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % MCP_CLIENTS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + MCP_CLIENTS.length) % MCP_CLIENTS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = MCP_CLIENTS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectClient(MCP_CLIENTS[nextIndex].id, true);
    }
  }

  const activeTabId = `${baseId}-tab-${activeConfig.id}`;

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label={copy.tablistAriaLabel}
        className={styles.tabList}
        data-testid="mcp-client-tablist"
      >
        {MCP_CLIENTS.map((client, index) => {
          const isSelected = client.id === activeConfig.id;
          return (
            <button
              key={client.id}
              ref={(node) => {
                tabRefs.current[client.id] = node;
              }}
              id={`${baseId}-tab-${client.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectClient(client.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              data-testid={`mcp-client-tab-${client.id}`}
              className={styles.tabButton}
            >
              <span>{client.name}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={activeTabId}
        data-testid={`mcp-client-panel-${activeConfig.id}`}
      >
        <div className={cn(styles.bentoSurface, "p-5 sm:p-6")}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  {activeConfig.name}
                </h3>
                {activeConfig.badge ? (
                  <span className="rounded-control bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    {activeConfig.badge}
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-[15px]">
                {summary}
              </p>
            </div>

            {activeConfig.variants && activeCopy.variants ? (
              <div
                role="group"
                aria-label={copy.variantGroupAriaLabel}
                className={styles.subToggleGroup}
                data-testid={`mcp-client-variants-${activeConfig.id}`}
              >
                {activeConfig.variants.map((variant) => {
                  const variantLabel =
                    activeCopy.variants?.[variant.id]?.label ?? variant.id;
                  const pressed = variant.id === activeVariantId;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() =>
                        setSelectedVariants((prev) => ({
                          ...prev,
                          [activeConfig.id]: variant.id,
                        }))
                      }
                      data-testid={`mcp-variant-${activeConfig.id}-${variant.id}`}
                      className={styles.subToggleButton}
                    >
                      {variantLabel}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
            <div className={cn(styles.bentoInner, "p-4 sm:p-5")}>
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                {copy.stepsHeading}
              </div>
              <ol className="mt-3.5 space-y-3">
                {steps.map((step, index) => (
                  <li
                    key={`${activeConfig.id}-${activeVariantId ?? "default"}-${index}`}
                    className="flex items-start gap-3 text-sm leading-6 text-foreground"
                  >
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-control bg-muted font-mono text-xs font-bold text-foreground tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0">{step}</span>
                  </li>
                ))}
              </ol>

              <div className="mt-5 pt-4 border-t border-border/50">
                <Link
                  href={guideHref}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span>{copy.fullGuideLink}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              <div className={cn(styles.bentoInner, "p-4 sm:p-5")}>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.configHeading}</span>
                </div>

                <div className="mt-3 space-y-3">
                  {snippets.map((snippet) => (
                    <div key={snippet.id} className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {snippet.fileLabel ? (
                          <span className="font-mono text-xs font-medium text-muted-foreground">
                            {snippet.fileLabel}
                          </span>
                        ) : (
                          <span />
                        )}
                        <McpCopyAction
                          value={snippet.code}
                          copyLabel={copy.copyConfig}
                          copiedLabel={copy.copied}
                          failedLabel={copy.copyFailed}
                          testId={`mcp-copy-snippet-${snippet.id}`}
                        />
                      </div>
                      <pre className={styles.codeBlock} tabIndex={0}>
                        <code>{snippet.code}</code>
                      </pre>
                    </div>
                  ))}
                </div>
              </div>

              <div className={cn(styles.bentoInner, "p-4 sm:p-5")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <MessageSquareText
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{copy.firstPromptHeading}</span>
                  </div>
                  <McpCopyAction
                    value={firstPrompt}
                    copyLabel={copy.copyPrompt}
                    copiedLabel={copy.copied}
                    failedLabel={copy.copyFailed}
                    testId={`mcp-copy-first-prompt-${activeConfig.id}`}
                  />
                </div>
                <p className="mt-2.5 rounded-control bg-muted/70 p-3 text-sm leading-6 text-foreground">
                  {firstPrompt}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
