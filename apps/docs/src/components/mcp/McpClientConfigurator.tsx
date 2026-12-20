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
import Image from "next/image";
import { MCP_DIAGRAM_SUBPAGE_HREFS } from "@/lib/mcp-client-pages";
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
  MCP_ENDPOINT_URL,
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
  const [showPrompt, setShowPrompt] = useState(false);
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<
    Partial<Record<McpClientId, HTMLButtonElement | null>>
  >({});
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
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(syncEdges)
        : null;
    ro?.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", syncEdges);
      ro?.disconnect();
    };
  }, []);

  // The flow diagram can switch clients without reloading the page.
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
  const snippets = activeVariantConfig?.snippets ?? activeConfig.snippets ?? [];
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

  const dedicatedHref =
    lang === "en" &&
    (selectedClient === "gemini" ||
      selectedClient === "codex" ||
      selectedClient === "claude")
      ? MCP_DIAGRAM_SUBPAGE_HREFS[selectedClient]
      : undefined;

  return (
    <div className="space-y-6">
      <div
        data-testid="mcp-one-click-setup"
        className={cn(styles.bentoSurface, styles.quickSetup)}
      >
        <div className="min-w-0">
          <div className="mb-4 flex items-center gap-2 text-muted-foreground sm:gap-3">
            <Image
              src="/LOGO.png"
              alt=""
              height={28}
              width={28}
              className="rounded-lg"
            />
            <ArrowRight className="size-3.5" aria-hidden="true" />
            <a
              href={MCP_SETUP_GUIDE_URL}
              translate="no"
              className="font-mono text-[13px] font-medium text-foreground hover:underline"
            >
              setup.md
            </a>
            <ArrowRight className="size-3.5" aria-hidden="true" />
            {(["gemini", "codex", "claude", "chatgpt"] as const).map((id) => (
              <McpClientBrandGlyph
                key={id}
                id={id}
                className="size-5 text-foreground"
              />
            ))}
          </div>
          <h3 className={styles.cardTitle}>{copy.oneClick.title}</h3>
          <p className={styles.cardText}>{copy.oneClick.subtitle}</p>
        </div>
        <div className="flex flex-col items-center gap-2">
          <McpCopyAction
            value={copy.oneClick.prompt}
            copyLabel={copy.oneClick.copyAction}
            copiedLabel={copy.oneClick.copiedAction}
            failedLabel={copy.copyFailed}
            variant="primary"
            testId="mcp-one-click-copy-button"
          />
          <button
            type="button"
            onClick={() => setShowPrompt(!showPrompt)}
            aria-expanded={showPrompt}
            aria-controls={`${baseId}-setup`}
            className="flex min-h-7 items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            {copy.oneClick.viewPrompt}
            <ChevronDown
              className={cn("size-3.5", showPrompt && "rotate-180")}
              aria-hidden="true"
            />
          </button>
        </div>
        <p
          id={`${baseId}-setup`}
          hidden={!showPrompt}
          className="col-span-full w-full border-t border-divider pt-5 text-sm leading-relaxed whitespace-pre-line"
        >
          {copy.oneClick.prompt}
        </p>
      </div>
      <div className={styles.bentoSurface}>
        <div className="space-y-2 border-b border-divider px-4 py-4 sm:px-6">
          <div className="text-[13px] font-medium text-muted-foreground">
            {copy.oneClick.manualHeading}
          </div>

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
                  aria-controls={`${baseId}-panel`}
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
        <div
          id={`${baseId}-panel`}
          className={styles.manualPanel}
          role="tabpanel"
          aria-labelledby={activeTabId}
          data-testid={`mcp-client-panel-${activeConfig.id}`}
        >
          <div data-testid="mcp-configurator-left">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={cn(styles.cardTitle, "flex items-center gap-2.5")}>
                <McpClientBrandGlyph id={activeConfig.id} className="size-5" />
                {activeConfig.name}
                {activeConfig.badge ? (
                  <span className="text-xs font-medium text-muted-foreground">
                    {activeConfig.badge}
                  </span>
                ) : null}
              </h3>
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

            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              {summary}
            </p>
            <ol
              className="mt-5 list-decimal space-y-3 pl-5 text-sm leading-relaxed marker:font-semibold marker:text-muted-foreground"
              aria-label={copy.stepsHeading}
            >
              {steps.map((step) => (
                <li key={step} className="pl-1">
                  {step}
                </li>
              ))}
            </ol>
            <div className={cn(styles.actions, "mt-6")}>
              {dedicatedHref && (
                <Link href={dedicatedHref}>
                  Dedicated {activeConfig.name} guide{" "}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              )}
              <Link href={guideHref}>
                {copy.fullGuideLink}{" "}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
          <div
            data-testid="mcp-configurator-right"
            className="flex flex-col gap-5"
          >
            <div
              translate="no"
              className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground"
            >
              <span>{MCP_ENDPOINT_URL}</span>
              <span>· trainingloadai</span>
            </div>
            {snippets.length === 1 && activeSnippet ? (
              <CodeBlock
                title={activeSnippet.fileLabel ?? copy.configHeading}
                icon={<SnippetLanguageIcon language={activeSnippet.language} />}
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

            <div className="border-t border-divider pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
                  <MessageSquareText
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  {copy.firstPromptHeading}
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
                className="mt-2 text-sm leading-relaxed"
              >
                {firstPrompt}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
