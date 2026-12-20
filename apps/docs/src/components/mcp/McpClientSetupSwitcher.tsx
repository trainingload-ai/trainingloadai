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
  FileCode2,
  FileJson,
  Link2,
  ShieldCheck,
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
import type { McpClientSetupModeConfig } from "@/lib/mcp-client-pages";
import { cn } from "@/lib/utils";
import { McpCopyAction } from "./McpCopyAction";
import styles from "./mcp-client-page.module.css";

export type McpClientSetupModeCopy = {
  label: string;
  steps: readonly string[];
};

export type McpClientSetupSwitcherCopy = {
  modesAriaLabel: string;
  stepsHeading: string;
  oauthNote: string;
  setupMarkdownLabel: string;
  fullGuideLink: string;
  copyConfig: string;
  copied: string;
  copyFailed: string;
  modes: Record<string, McpClientSetupModeCopy>;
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

function renderInlineCodeText(text: string): ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={index}
          translate="no"
          className="rounded-[5px] bg-surface px-1.5 py-0.5 font-mono text-[12.5px] font-medium text-foreground break-words [overflow-wrap:anywhere]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export function McpClientSetupSwitcher({
  modes,
  copy,
  docsGuideHref,
  setupGuideUrl,
  highlightedSnippets = {},
}: {
  modes: readonly McpClientSetupModeConfig[];
  copy: McpClientSetupSwitcherCopy;
  docsGuideHref: string;
  setupGuideUrl: string;
  highlightedSnippets?: Record<string, ReactNode>;
}) {
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<string, HTMLButtonElement | null>>>({});
  const [activeModeId, setActiveModeId] = useState<string>(modes[0].id);
  const [selectedSnippetByMode, setSelectedSnippetByMode] = useState<
    Record<string, string>
  >({});

  const activeMode =
    modes.find((mode) => mode.id === activeModeId) ?? modes[0];
  const activeModeCopy = copy.modes[activeMode.id];
  const snippets = activeMode.snippets;
  const activeSnippet =
    snippets.find((s) => s.id === selectedSnippetByMode[activeMode.id]) ??
    snippets[0];

  function selectMode(modeId: string, focusTab = false) {
    setActiveModeId(modeId);
    if (focusTab) {
      tabRefs.current[modeId]?.focus();
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % modes.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + modes.length) % modes.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = modes.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectMode(modes[nextIndex].id, true);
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
    <div className="space-y-8" data-testid="mcp-client-setup-switcher">
      {/* Single-row accessible setup mode tablist */}
      <div
        role="tablist"
        aria-label={copy.modesAriaLabel}
        className={styles.modeTabList}
      >
        {modes.map((mode, index) => {
          const isSelected = mode.id === activeMode.id;
          const label = copy.modes[mode.id]?.label ?? mode.id;
          return (
            <button
              key={mode.id}
              ref={(node) => {
                tabRefs.current[mode.id] = node;
              }}
              id={`${baseId}-mode-tab-${mode.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectMode(mode.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              data-testid={`mcp-setup-mode-tab-${mode.id}`}
              className={styles.modeTabButton}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Active setup mode panel */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-mode-tab-${activeMode.id}`}
        data-testid={`mcp-setup-mode-panel-${activeMode.id}`}
        className="grid gap-10 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-start lg:gap-12"
      >
        {/* Left: 3 numbered steps directly on page canvas (no nested grey box) */}
        <div className="min-w-0 space-y-6">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {copy.stepsHeading}
            </div>
            <ol className="mt-4 space-y-4">
              {activeModeCopy.steps.map((step, index) => (
                <li
                  key={`${activeMode.id}-step-${index}`}
                  className="flex items-start gap-3 text-sm leading-[1.7] text-foreground"
                >
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-control bg-surface font-mono text-xs font-bold text-foreground tabular-nums">
                    {index + 1}
                  </span>
                  <span className="min-w-0">{renderInlineCodeText(step)}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex items-start gap-2.5 text-xs leading-6 text-muted-foreground">
            <ShieldCheck
              className="mt-1 size-4 shrink-0 text-brand-text"
              aria-hidden="true"
            />
            <span className="min-w-0">{copy.oauthNote}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-1 text-xs">
            <Link
              href={docsGuideHref}
              className="inline-flex items-center gap-1.5 font-semibold text-foreground transition-opacity hover:opacity-75 focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <span>{copy.fullGuideLink}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
            <a
              href={setupGuideUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-muted-foreground transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <span>{copy.setupMarkdownLabel}:</span>
              <span className="underline underline-offset-4 break-all">
                {setupGuideUrl}
              </span>
            </a>
          </div>
        </div>

        {/* Right: Native Fumadocs CodeBlock or CodeBlockTabs with server-rendered Shiki highlighting */}
        <div className="min-w-0">
          {snippets.length === 1 && activeSnippet ? (
            <CodeBlock
              title={activeSnippet.fileLabel ?? activeSnippet.language}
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
                    testId={`mcp-setup-copy-${activeSnippet.id}`}
                  />
                </div>
              )}
            >
              {renderSnippetBody(activeSnippet)}
            </CodeBlock>
          ) : snippets.length > 1 && activeSnippet ? (
            <CodeBlockTabs
              key={activeMode.id}
              value={activeSnippet.id}
              onValueChange={(value) =>
                setSelectedSnippetByMode((prev) => ({
                  ...prev,
                  [activeMode.id]: value,
                }))
              }
              className={cn(
                styles.nativeCodeBlock,
                "my-0 overflow-hidden border-0 shadow-none",
              )}
            >
              <CodeBlockTabsList className="items-center justify-between gap-2 border-b border-divider bg-transparent px-2.5 py-1">
                <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                  {snippets.map((snippet) => (
                    <CodeBlockTabsTrigger
                      key={snippet.id}
                      value={snippet.id}
                      data-testid={`mcp-setup-snippet-tab-${snippet.id}`}
                      className="h-8 gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground data-[state=active]:text-foreground"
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
                  testId={`mcp-setup-copy-${activeSnippet.id}`}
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
        </div>
      </div>
    </div>
  );
}
