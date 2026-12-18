"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  FileCode2,
  FileJson,
  Link2,
  MessageSquareText,
  Terminal,
} from "lucide-react";
import {
  CodeBlock,
  CodeBlockTab,
  CodeBlockTabs,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
  Pre,
} from "fumadocs-ui/components/codeblock";
import {
  isMcpClientId,
  MCP_CLIENTS,
  MCP_SELECT_CLIENT_EVENT,
  MCP_SETUP_GUIDE_URL,
  type McpClientId,
  type McpClientSnippet,
} from "@/lib/mcp-landing";
import { withLocalePath } from "@/lib/locale-url";
import { cn } from "@/lib/utils";
import { McpClientBrandGlyph } from "./McpBrandIcons";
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

export type McpOneClickSetupCopy = {
  badge: string;
  title: string;
  subtitle: string;
  prompt: string;
  viewPrompt: string;
  copyAction: string;
  copiedAction: string;
  manualHeading: string;
};

export type McpConfiguratorCopy = {
  oneClick: McpOneClickSetupCopy;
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

function SnippetLanguageIcon({
  language,
}: {
  language: McpClientSnippet["language"];
}) {
  switch (language) {
    case "bash":
      return <Terminal className="size-3.5 shrink-0" aria-hidden="true" />;
    case "json":
      return <FileJson className="size-3.5 shrink-0" aria-hidden="true" />;
    case "url":
      return <Link2 className="size-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <FileCode2 className="size-3.5 shrink-0" aria-hidden="true" />;
  }
}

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
  highlightedSnippets = {},
}: {
  lang: string;
  copy: McpConfiguratorCopy;
  highlightedSnippets?: Record<string, ReactNode>;
}) {
  const baseId = useId();
  const tabListRef = useRef<HTMLDivElement>(null);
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
  const [selectedSnippetTabs, setSelectedSnippetTabs] = useState<
    Record<string, string>
  >({});
  const [moreEdges, setMoreEdges] = useState({ start: false, end: false });

  // Track whether tabs overflow on either side so edge fades appear only when scrolling is possible.
  useEffect(() => {
    const scroller = tabListRef.current;
    if (!scroller) return;

    const syncEdges = () => {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      const nextStart = maxScroll > 2 && scroller.scrollLeft > 2;
      const nextEnd = maxScroll > 2 && scroller.scrollLeft < maxScroll - 2;
      setMoreEdges((prev) =>
        prev.start === nextStart && prev.end === nextEnd
          ? prev
          : { start: nextStart, end: nextEnd },
      );
    };

    syncEdges();
    scroller.addEventListener("scroll", syncEdges, { passive: true });
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncEdges) : null;
    ro?.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", syncEdges);
      ro?.disconnect();
    };
  }, []);

  // Allow external page controls (such as the Hub-and-Spoke diagram pills) to activate a client tab immediately.
  useEffect(() => {
    const handleExternalSelect = (event: Event) => {
      const clientId = (event as CustomEvent<{ clientId?: string }>).detail
        ?.clientId;
      if (!isMcpClientId(clientId)) return;
      setManualClient(clientId);
      tabRefs.current[clientId]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    };
    window.addEventListener(MCP_SELECT_CLIENT_EVENT, handleExternalSelect);
    return () =>
      window.removeEventListener(MCP_SELECT_CLIENT_EVENT, handleExternalSelect);
  }, []);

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
  const snippetGroupKey = `${activeConfig.id}-${activeVariantId ?? "default"}`;
  const activeSnippet =
    snippets.find((s) => s.id === selectedSnippetTabs[snippetGroupKey]) ??
    snippets[0];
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

  function renderSnippetBody(snippet: McpClientSnippet): ReactNode {
    return (
      highlightedSnippets[snippet.id] ?? (
        <Pre className="px-4 py-0.5">
          <code className="font-mono text-[13px] text-foreground">
            {snippet.code}
          </code>
        </Pre>
      )
    );
  }

  const activeTabId = `${baseId}-tab-${activeConfig.id}`;

  return (
    <div className="space-y-11">
      {/* Featured Fast-Track: Built-in One-Click AI Setup Instruction (api.trainingload.ai/mcp/setup.md) */}
      <div
        data-testid="mcp-one-click-setup"
        className={cn(styles.oneClickCard, "p-6 sm:p-7")}
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-brand-text">
                {copy.oneClick.badge}
              </span>
              <span className="text-border" aria-hidden="true">
                ·
              </span>
              <code
                translate="no"
                className="font-mono text-xs font-medium text-muted-foreground break-all"
              >
                {MCP_SETUP_GUIDE_URL}
              </code>
            </div>
            <h3 className="font-display text-base font-bold tracking-tight text-foreground sm:text-lg">
              {copy.oneClick.title}
            </h3>
            <p className="max-w-2xl text-sm leading-[1.7] text-pretty text-muted-foreground">
              {copy.oneClick.subtitle}
            </p>
          </div>

          <McpCopyAction
            value={copy.oneClick.prompt}
            copyLabel={copy.oneClick.copyAction}
            copiedLabel={copy.oneClick.copiedAction}
            failedLabel={copy.copyFailed}
            variant="primary"
            testId="mcp-one-click-copy-button"
            className="w-full shrink-0 sm:w-auto"
          />
        </div>

        <details className={cn(styles.oneClickDetails, "mt-4")}>
          <summary>
            <span>{copy.oneClick.viewPrompt}</span>
            <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          </summary>
          <div className={cn(styles.oneClickPromptBox, "mt-4 py-0.5")}>
            <p className="whitespace-pre-line text-xs leading-[1.7] text-foreground [overflow-wrap:anywhere] sm:text-[13px]">
              {copy.oneClick.prompt}
            </p>
          </div>
        </details>
      </div>

      {/* Manual 10-Client Switcher */}
      <div className="space-y-10">
        <div className="space-y-4">
          <div className="text-xs font-medium text-muted-foreground">
            {copy.oneClick.manualHeading}
          </div>

          <div className={styles.tabListWrap}>
            <div
              ref={tabListRef}
              role="tablist"
              aria-label={copy.tablistAriaLabel}
              className={styles.tabList}
              data-more-start={moreEdges.start ? "true" : undefined}
              data-more-end={moreEdges.end ? "true" : undefined}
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
                    <McpClientBrandGlyph
                      id={client.id}
                      className="size-3.5 shrink-0"
                    />
                    <span>{client.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby={activeTabId}
          data-testid={`mcp-client-panel-${activeConfig.id}`}
        >
          {/* Two-column layout: left steps directly on page canvas, right single-layer CodeBlock + First Prompt card */}
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:items-start lg:gap-14">
            <div
              data-testid="mcp-configurator-left"
              className={cn(
                styles.configuratorLeft,
                "flex flex-col justify-between py-1",
              )}
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                        {activeConfig.name}
                      </h3>
                      {activeConfig.badge ? (
                        <span className="rounded-badge bg-surface px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                          {activeConfig.badge}
                        </span>
                      ) : null}
                    </div>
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

                <p className="mt-3 text-sm leading-[1.7] text-muted-foreground">
                  {summary}
                </p>

                <div className="mt-7">
                  <div className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {copy.stepsHeading}
                  </div>
                  <ol className="mt-4 space-y-4">
                    {steps.map((step, index) => (
                      <li
                        key={`${snippetGroupKey}-${index}`}
                        className="flex items-start gap-3 text-sm leading-[1.7] text-foreground"
                      >
                        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-control bg-surface font-mono text-xs font-bold text-foreground tabular-nums">
                          {index + 1}
                        </span>
                        <span className="min-w-0">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              <div className="mt-7">
                <Link
                  href={guideHref}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span>{copy.fullGuideLink}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Right Column: Native Fumadocs / shadcn CodeBlock(s) + matching First Test Prompt card (single-layer, zero nested gray boxes) */}
            <div
              data-testid="mcp-configurator-right"
              className="flex min-w-0 flex-col gap-5"
            >
              {snippets.length === 1 && activeSnippet ? (
                <CodeBlock
                  title={activeSnippet.fileLabel ?? copy.configHeading}
                  icon={
                    <SnippetLanguageIcon language={activeSnippet.language} />
                  }
                  allowCopy={false}
                  className={cn(
                    styles.nativeCodeBlock,
                    "my-0 border-0 shadow-none",
                  )}
                  viewportProps={{
                    className: "py-3.5 text-[13px] leading-6",
                  }}
                  Actions={({ className }) => (
                    <div className={cn("flex items-center", className)}>
                      <McpCopyAction
                        value={activeSnippet.code}
                        copyLabel={copy.copyConfig}
                        copiedLabel={copy.copied}
                        failedLabel={copy.copyFailed}
                        variant="ghost"
                        testId={`mcp-copy-snippet-${activeSnippet.id}`}
                      />
                    </div>
                  )}
                >
                  {renderSnippetBody(activeSnippet)}
                </CodeBlock>
              ) : snippets.length > 1 && activeSnippet ? (
                <CodeBlockTabs
                  key={snippetGroupKey}
                  value={activeSnippet.id}
                  onValueChange={(value) =>
                    setSelectedSnippetTabs((prev) => ({
                      ...prev,
                      [snippetGroupKey]: value,
                    }))
                  }
                  className={cn(
                    styles.nativeCodeBlock,
                    "my-0 overflow-hidden border-0 shadow-none",
                  )}
                >
                  <CodeBlockTabsList className="items-center justify-between gap-2 border-b px-2.5 py-1">
                    <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                      {snippets.map((snippet) => (
                        <CodeBlockTabsTrigger
                          key={snippet.id}
                          value={snippet.id}
                          data-testid={`mcp-snippet-tab-${snippet.id}`}
                          className="h-8 gap-1.5 rounded-md px-2.5 text-xs font-medium"
                        >
                          <SnippetLanguageIcon language={snippet.language} />
                          <span className="font-mono">
                            {snippet.fileLabel ?? snippet.language}
                          </span>
                        </CodeBlockTabsTrigger>
                      ))}
                    </div>
                    <McpCopyAction
                      value={activeSnippet.code}
                      copyLabel={copy.copyConfig}
                      copiedLabel={copy.copied}
                      failedLabel={copy.copyFailed}
                      variant="ghost"
                      testId={`mcp-copy-snippet-${activeSnippet.id}`}
                      className="shrink-0"
                    />
                  </CodeBlockTabsList>
                  {snippets.map((snippet) => (
                    <CodeBlockTab key={snippet.id} value={snippet.id}>
                      <CodeBlock
                        allowCopy={false}
                        className="mx-0 my-0 mb-0 rounded-none border-0 bg-transparent shadow-none"
                        viewportProps={{
                          className: "py-3.5 text-[13px] leading-6",
                        }}
                      >
                        {renderSnippetBody(snippet)}
                      </CodeBlock>
                    </CodeBlockTab>
                  ))}
                </CodeBlockTabs>
              ) : null}

              {/* First Test Prompt Card: matches CodeBlock single-layer surface grammar */}
              <div className={styles.promptBlockCard}>
                <div
                  className={cn(
                    styles.promptBlockHeader,
                    "flex h-10 items-center justify-between gap-2 px-3.5",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
                    <MessageSquareText
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">{copy.firstPromptHeading}</span>
                  </div>
                  <McpCopyAction
                    value={firstPrompt}
                    copyLabel={copy.copyPrompt}
                    copiedLabel={copy.copied}
                    failedLabel={copy.copyFailed}
                    variant="ghost"
                    testId={`mcp-copy-first-prompt-${activeConfig.id}`}
                  />
                </div>
                <p
                  data-testid="mcp-config-first-prompt"
                  className="px-4 py-3.5 text-[13px] leading-6 text-foreground"
                >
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
