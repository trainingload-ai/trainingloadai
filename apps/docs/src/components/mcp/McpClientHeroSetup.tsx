"use client";

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ArrowRight,
  ExternalLink,
  FileCode2,
  FileJson,
  Link2,
  ShieldCheck,
  Sparkles,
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
import type { McpClientSnippet } from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";
import { McpCopyAction } from "./McpCopyAction";
import styles from "./mcp-client-page.module.css";

export type McpClientHeroSetupCopy = {
  tabsAriaLabel: string;
  oneClickTabLabel: string;
  manualTabLabel: string;
  oneClickBadge: string;
  oneClickHeading: string;
  oneClickPrompt: string;
  oneClickCopyButton: string;
  oneClickCopiedButton: string;
  setupDocLabel: string;
  oauthReassurance: string;
  manualSteps: readonly string[];
  manualCopyCode: string;
  manualCopied: string;
  manualCopyFailed: string;
  manualFullGuideLink: string;
  manualEndpointCaption: string;
};

type SetupTabId = "oneClick" | "manual";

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

function renderInlineCodeText(text: string): ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={index}
          translate="no"
          className="rounded-[5px] bg-background px-1.5 py-0.5 font-mono text-[12px] font-medium text-foreground [overflow-wrap:anywhere] dark:bg-card"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export function McpClientHeroSetup({
  copy,
  snippets,
  setupGuideUrl,
  docsGuideHref,
  highlightedSnippets = {},
}: {
  copy: McpClientHeroSetupCopy;
  snippets: readonly McpClientSnippet[];
  setupGuideUrl: string;
  docsGuideHref: string;
  highlightedSnippets?: Record<string, ReactNode>;
}) {
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<SetupTabId>("oneClick");
  const [selectedSnippetId, setSelectedSnippetId] = useState<string>(
    snippets[0]?.id ?? "",
  );
  const tabRefs = useRef<Partial<Record<SetupTabId, HTMLButtonElement | null>>>(
    {},
  );

  const tabs: readonly { id: SetupTabId; label: string }[] = [
    { id: "oneClick", label: copy.oneClickTabLabel },
    { id: "manual", label: copy.manualTabLabel },
  ];

  const activeSnippet =
    snippets.find((snippet) => snippet.id === selectedSnippetId) ?? snippets[0];

  function selectTab(nextTab: SetupTabId, focus = false) {
    setActiveTab(nextTab);
    if (focus) {
      tabRefs.current[nextTab]?.focus();
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectTab(tabs[nextIndex].id, true);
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

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="mcp-hero-setup">
      {/* Single-row accessible switcher: One-Click Setup Prompt (default) vs Manual CLI & Config */}
      <div
        role="tablist"
        aria-label={copy.tabsAriaLabel}
        className={styles.modeTabList}
      >
        {tabs.map((tab, index) => {
          const isSelected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              id={`${baseId}-setup-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              data-testid={`mcp-hero-setup-tab-${tab.id}`}
              className={styles.modeTabButton}
            >
              {tab.id === "oneClick" ? (
                <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1 (Default): One-Click AI Setup Prompt */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-setup-tab-oneClick`}
        hidden={activeTab !== "oneClick"}
        data-testid="mcp-hero-setup-panel-oneClick"
        className={cn(styles.bentoSurface, "p-5 sm:p-6")}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-brand-text">
            {copy.oneClickBadge}
          </span>
          <a
            href={setupGuideUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>{copy.setupDocLabel}</span>
            <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
          </a>
        </div>

        <h2 className="mt-2 font-display text-lg font-bold tracking-tight text-foreground sm:text-xl">
          {copy.oneClickHeading}
        </h2>

        <div
          data-testid="mcp-one-click-prompt-box"
          className="mt-4 rounded-control bg-background/80 p-4 dark:bg-card/80"
        >
          <p className="whitespace-pre-line font-mono text-xs leading-6 text-foreground [overflow-wrap:anywhere] sm:text-[12.5px]">
            {copy.oneClickPrompt}
          </p>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <McpCopyAction
            value={copy.oneClickPrompt}
            copyLabel={copy.oneClickCopyButton}
            copiedLabel={copy.oneClickCopiedButton}
            failedLabel={copy.manualCopyFailed}
            variant="primary"
            className="w-full shrink-0 sm:w-auto"
            testId="mcp-one-click-copy-button"
          />

          <div className="flex items-start gap-1.5 text-[11.5px] leading-5 text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 size-3.5 shrink-0 text-brand-text"
              aria-hidden="true"
            />
            <span>{copy.oauthReassurance}</span>
          </div>
        </div>
      </div>

      {/* Tab 2: Manual CLI & Config (Fumadocs CodeBlockTabs + Server Shiki) */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-setup-tab-manual`}
        hidden={activeTab !== "manual"}
        data-testid="mcp-hero-setup-panel-manual"
        className="min-w-0 space-y-4"
      >
        {snippets.length > 0 && activeSnippet ? (
          <CodeBlockTabs
            value={activeSnippet.id}
            onValueChange={setSelectedSnippetId}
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
                    data-testid={`mcp-manual-snippet-tab-${snippet.id}`}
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
                copyLabel={copy.manualCopyCode}
                copiedLabel={copy.manualCopied}
                failedLabel={copy.manualCopyFailed}
                variant="ghost"
                testId={`mcp-manual-copy-${activeSnippet.id}`}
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

        <div className={cn(styles.bentoSurface, "p-5")}>
          <ol className="space-y-2.5">
            {copy.manualSteps.map((step, index) => (
              <li
                key={`manual-step-${index}`}
                className="flex items-start gap-2.5 text-xs leading-relaxed text-foreground sm:text-[13px]"
              >
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-control bg-background font-mono text-[11px] font-bold text-foreground tabular-nums dark:bg-card">
                  {index + 1}
                </span>
                <span className="min-w-0">{renderInlineCodeText(step)}</span>
              </li>
            ))}
          </ol>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-muted-foreground">
              {copy.manualEndpointCaption}
            </span>
            <Link
              href={docsGuideHref}
              className="inline-flex items-center gap-1 font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>{copy.manualFullGuideLink}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
