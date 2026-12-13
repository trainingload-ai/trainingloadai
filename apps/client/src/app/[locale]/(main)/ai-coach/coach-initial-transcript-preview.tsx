"use client";

import { Fragment, type ReactNode } from "react";
import type { CoachMessageRow } from "@/api/ai-coach";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { COACH_ASSISTANT_PROSE_CLASS } from "./coach-assistant-prose";
import { coachRowsToUiMessages } from "./coach-rows-to-ui-messages";

type PreviewMessage = {
  id: string;
  role: "user" | "assistant";
  textBlocks: string[];
  hasRichCards: boolean;
};

function stripInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe =
    /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[2] !== undefined) {
      nodes.push(<strong key={key++}>{match[2]}</strong>);
    } else if (match[3] !== undefined) {
      nodes.push(<code key={key++}>{match[3]}</code>);
    } else if (match[4] !== undefined) {
      nodes.push(
        <span key={key++} className="font-medium underline">
          {match[4]}
        </span>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderLightweightMarkdown(markdown: string): ReactNode {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let blockKey = 0;

  while (index < lines.length) {
    const rawLine = lines[index] ?? "";
    const trimmed = rawLine.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    // Skip fenced code blocks gracefully without pulling Shiki into SSR.
    if (/^(```|~~~)/.test(trimmed)) {
      const fence = trimmed.slice(0, 3);
      const codeLines: string[] = [];
      index += 1;
      while (
        index < lines.length &&
        !(lines[index] ?? "").trim().startsWith(fence)
      ) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(
        <pre key={blockKey++}>
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Markdown table block -> render lightweight semantic table.
    if (
      trimmed.includes("|") &&
      index + 1 < lines.length &&
      /^\s*\|?\s*[-:]+[-|\s:]*$/.test((lines[index + 1] ?? "").trim())
    ) {
      const splitCells = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());
      const headers = splitCells(trimmed);
      index += 2;
      const bodyRows: string[][] = [];
      while (index < lines.length) {
        const candidate = (lines[index] ?? "").trim();
        if (!candidate || !candidate.includes("|")) break;
        bodyRows.push(splitCells(candidate));
        index += 1;
      }
      blocks.push(
        <div
          key={blockKey++}
          className="not-prose my-3 w-full max-w-full overflow-x-auto rounded-card bg-card shadow-card"
        >
          <table className="w-full border-collapse caption-bottom text-xs">
            <thead className="border-b border-divider bg-surface">
              <tr>
                {headers.map((cell, cellIdx) => (
                  <th
                    key={cellIdx}
                    scope="col"
                    className="h-9 whitespace-nowrap px-3 py-2 text-left align-middle text-xs font-medium text-muted-foreground"
                  >
                    {stripInlineMarkdown(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {bodyRows.map((cells, rowIdx) => (
                <tr key={rowIdx}>
                  {cells.map((cell, cellIdx) => (
                    <td
                      key={cellIdx}
                      className="whitespace-nowrap px-3 py-2 align-middle text-xs leading-5 tabular-nums text-foreground"
                    >
                      {stripInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 3;
      const content = stripInlineMarkdown(headingMatch[2] ?? "");
      if (level === 1) {
        blocks.push(<h2 key={blockKey++}>{content}</h2>);
      } else if (level === 2) {
        blocks.push(<h3 key={blockKey++}>{content}</h3>);
      } else {
        blocks.push(<h4 key={blockKey++}>{content}</h4>);
      }
      index += 1;
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: ReactNode[] = [];
      while (index < lines.length) {
        const line = (lines[index] ?? "").trim();
        const itemMatch = line.match(/^[-*+]\s+(.+)$/);
        if (!itemMatch) break;
        items.push(
          <li key={items.length}>{stripInlineMarkdown(itemMatch[1] ?? "")}</li>,
        );
        index += 1;
      }
      blocks.push(<ul key={blockKey++}>{items}</ul>);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: ReactNode[] = [];
      while (index < lines.length) {
        const line = (lines[index] ?? "").trim();
        const itemMatch = line.match(/^\d+\.\s+(.+)$/);
        if (!itemMatch) break;
        items.push(
          <li key={items.length}>{stripInlineMarkdown(itemMatch[1] ?? "")}</li>,
        );
        index += 1;
      }
      blocks.push(<ol key={blockKey++}>{items}</ol>);
      continue;
    }

    // Standard paragraph
    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const line = (lines[index] ?? "").trim();
      if (
        !line ||
        /^(#{1,3}\s+|[-*+]\s+|\d+\.\s+|```|~~~)/.test(line) ||
        (line.includes("|") &&
          index + 1 < lines.length &&
          /^\s*\|?\s*[-:]+[-|\s:]*$/.test((lines[index + 1] ?? "").trim()))
      ) {
        break;
      }
      paragraphLines.push(line);
      index += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push(
        <p key={blockKey++}>
          {paragraphLines.map((line, lineIdx) => (
            <Fragment key={lineIdx}>
              {lineIdx > 0 ? <br /> : null}
              {stripInlineMarkdown(line)}
            </Fragment>
          ))}
        </p>,
      );
    }
  }

  return blocks;
}

export function extractPreviewMessages(
  rows: CoachMessageRow[],
): PreviewMessage[] {
  const uiMessages = coachRowsToUiMessages(rows);
  const preview: PreviewMessage[] = [];

  for (const message of uiMessages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const activityTextOrdinals = new Set<number>();
    for (const part of message.parts) {
      if (
        part.type === "data-coach-text-segment" &&
        part.data &&
        typeof part.data === "object" &&
        "placement" in part.data &&
        part.data.placement !== "answer" &&
        "textOrdinal" in part.data &&
        typeof part.data.textOrdinal === "number"
      ) {
        activityTextOrdinals.add(part.data.textOrdinal);
      }
    }

    const textBlocks: string[] = [];
    let textOrdinal = 0;
    let hasRichCards = false;
    for (const part of message.parts) {
      if (part.type === "text") {
        const ordinal = textOrdinal++;
        if (message.role === "assistant" && activityTextOrdinals.has(ordinal)) {
          continue;
        }
        const trimmed = part.text.trim();
        if (trimmed) {
          textBlocks.push(trimmed);
        }
      } else if (part.type === "data-coach-tool") {
        hasRichCards = true;
      }
    }

    if (textBlocks.length > 0 || hasRichCards) {
      preview.push({
        id: message.id,
        role: message.role,
        textBlocks,
        hasRichCards,
      });
    }
  }

  return preview;
}

/**
 * Lightweight SSR transcript preview rendered before the dynamic `coach-client`
 * bundle finishes hydrating. Mirrors the exact viewport/container metrics of
 * `CoachConversationLayout` + `CoachThread` so real coach prose paints on FCP
 * with zero hydration divergence and minimal CLS when interactive hydration
 * takes over.
 */
export function CoachInitialTranscriptPreview({
  rows,
}: {
  rows: CoachMessageRow[];
}) {
  const messages = extractPreviewMessages(rows);
  if (messages.length === 0) return null;

  return (
    <div
      data-coach-ssr-preview=""
      className={cn(
        "flex h-full min-h-0 flex-1 overflow-hidden bg-background text-foreground",
        "pc:pt-0",
      )}
    >
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <div
          aria-hidden="true"
          className="hidden h-10 shrink-0 items-center justify-end px-3 pt-2 pc:flex sm:px-5"
        />
        <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
          <div className="desktop-coach-conversation relative flex min-h-0 flex-1 flex-col overflow-clip bg-transparent">
            <div className="desktop-coach-message-viewport min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain px-3 pb-4 pt-0 sm:px-5 sm:pb-6">
              <div className="desktop-coach-message-content mx-auto flex w-full min-w-0 max-w-lg flex-col gap-4 p-0 pb-5 sm:max-w-[920px] sm:gap-6">
                {messages.map((message) =>
                  message.role === "user" ? (
                    <div
                      key={message.id}
                      className="group flex justify-end gap-3"
                    >
                      <div className="ml-auto max-w-[82%] space-y-2">
                        <div className="ml-auto inline-flex max-w-full flex-wrap gap-1 rounded-surface rounded-tr-xs bg-muted px-4 py-3 text-body font-normal leading-6 tracking-normal text-foreground">
                          <div className="whitespace-pre-wrap break-words leading-6">
                            {message.textBlocks.join("\n")}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={message.id}
                      className="group flex justify-start gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-3 text-foreground">
                        {message.textBlocks.map((text, blockIdx) => (
                          <div
                            key={`${message.id}:text:${blockIdx}`}
                            className={COACH_ASSISTANT_PROSE_CLASS}
                            data-coach-markdown-light=""
                          >
                            {renderLightweightMarkdown(text)}
                          </div>
                        ))}
                        {message.hasRichCards ? (
                          <div
                            aria-hidden="true"
                            className="rounded-card bg-card p-4 shadow-card"
                          >
                            <div className="space-y-3">
                              <Skeleton className="h-4 w-40" />
                              <Skeleton className="h-44 w-full rounded-control" />
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ),
                )}
              </div>
            </div>
          </div>
          <div className="shrink-0 bg-background/95 px-2 pb-safe-or-1 pt-2 sm:px-3">
            <div className="mx-auto h-12 w-full max-w-lg rounded-overlay bg-surface sm:h-[74px] sm:max-w-[920px]" />
          </div>
        </div>
      </div>
    </div>
  );
}
