"use client";

import dynamic from "next/dynamic";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import {
  Copy01Icon,
  LinkSquare02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import { routing } from "@/i18n/routing";
import { isCalendarDate } from "@shared/plan-calendar";
import { sanitizeCoachDsmlLeakForDisplay } from "@shared/coach-dsml-leak";
import {
  resolveActivityDetailSectionParam,
  type ActivityDetailSection,
} from "@/lib/activity-detail-policy";
import { CoachCourseDialogContext } from "@/components/coach-panel/CoachCourseChangeTarget";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";
import { hasReviewComparison } from "@/components/review-report-markdown";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import { Button } from "@/components/ui/button";
import { COACH_ASSISTANT_PROSE_CLASS } from "./coach-assistant-prose";
import { DesktopExternalLinkDialog } from "./desktop-external-link-dialog";
import {
  CoachActivityPreviewContext,
  CoachInternalLinkContext,
} from "./coach-preview-panel";
import type { CoachStreamdownRendererProps } from "./coach-markdown-streamdown";

import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type MouseEvent,
} from "react";

let cachedStreamdownRenderer: ComponentType<CoachStreamdownRendererProps> | null =
  null;
let streamdownLoaderPromise: Promise<
  ComponentType<CoachStreamdownRendererProps>
> | null = null;

function loadStreamdownRenderer(): Promise<
  ComponentType<CoachStreamdownRendererProps>
> {
  if (!streamdownLoaderPromise) {
    streamdownLoaderPromise = import("./coach-markdown-streamdown")
      .then((module) => {
        cachedStreamdownRenderer = module.CoachStreamdownRenderer;
        return module.CoachStreamdownRenderer;
      })
      .catch((error) => {
        streamdownLoaderPromise = null;
        throw error;
      });
  }
  return streamdownLoaderPromise;
}

const ReviewReportMarkdown = dynamic(
  () =>
    import("@/components/review-report-markdown").then(
      (module) => module.ReviewReportMarkdown,
    ),
  { ssr: false },
);

export const CoachMarkdownSessionIdContext = createContext<string | null>(null);

const UNSAFE_SCHEME_RE = /^(?:javascript|vbscript|data|blob|file):/i;
const LOCALE_LIST = [...routing.locales].sort((a, b) => b.length - a.length);
const FENCED_CODE_RE = /(^|\n)\s*(```|~~~)/;
const MATH_EXPRESSION_RE = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/;
const REMARK_PLUGINS = [remarkGfm];
const passthroughUrlTransform = (url: string) => url;

/**
 * Determines whether a markdown message requires the full Streamdown runtime
 * (streaming incomplete-markdown parsing, fenced code highlighting via Shiki,
 * Mermaid diagrams, or LaTeX math). Standard static prose, lists, links, and
 * GFM tables render synchronously with lightweight `react-markdown`.
 */
export function needsRichStreamdown(
  markdown: string,
  streaming: boolean,
): boolean {
  if (streaming) return true;
  return FENCED_CODE_RE.test(markdown) || MATH_EXPRESSION_RE.test(markdown);
}

export type ClassifiedCoachLink =
  | { kind: "incomplete" }
  | { kind: "unsafe" }
  | { kind: "hash"; href: string }
  | { kind: "internal"; appHref: string; rawHref: string }
  | { kind: "external"; url: string };

export type CoachMarkdownEntityTarget =
  | {
      kind: "workout";
      workoutId: string;
      date?: string;
      side: "before" | "after";
      appHref: string;
    }
  | {
      kind: "activity";
      hashId: string;
      section: ActivityDetailSection;
      appHref: string;
    };

export function parseCoachMarkdownEntityTarget(
  appHref: string,
): CoachMarkdownEntityTarget | null {
  try {
    const parsed = new URL(appHref, "http://localhost");
    const pathname = parsed.pathname.replace(/\/$/, "");
    if (pathname === "/calendar") {
      const workoutId = parsed.searchParams.get("workoutId")?.trim();
      if (!workoutId) return null;
      const rawDate = parsed.searchParams.get("date")?.trim().slice(0, 10);
      const date = rawDate && isCalendarDate(rawDate) ? rawDate : undefined;
      const rawSide = parsed.searchParams.get("side")?.trim().toLowerCase();
      return {
        kind: "workout",
        workoutId,
        date,
        side: rawSide === "before" ? "before" : "after",
        appHref,
      };
    }
    const activityMatch = pathname.match(/^\/activities\/([^/]+)$/);
    if (
      activityMatch &&
      activityMatch[1] !== "stats" &&
      activityMatch[1] !== "search"
    ) {
      const hashId = decodeURIComponent(activityMatch[1]);
      const section =
        resolveActivityDetailSectionParam(
          parsed.searchParams.get("section"),
        ) ?? "overview";
      return {
        kind: "activity",
        hashId,
        section,
        appHref,
      };
    }
  } catch {
    // Ignore malformed hrefs
  }
  return null;
}

type HastLikeNode = {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: unknown[];
};

function collectHastLinkHrefs(node: unknown, hrefs: string[]): void {
  if (!node || typeof node !== "object") return;
  const element = node as HastLikeNode;
  if (element.type === "element" && element.tagName === "a") {
    const href = element.properties?.href;
    if (typeof href === "string" && href.trim()) {
      hrefs.push(href);
    }
  }
  if (Array.isArray(element.children)) {
    for (const child of element.children) {
      collectHastLinkHrefs(child, hrefs);
    }
  }
}

export function extractRowEntityTarget(
  node: unknown,
): CoachMarkdownEntityTarget | null {
  if (!node || typeof node !== "object") return null;
  const row = node as HastLikeNode;
  if (!Array.isArray(row.children)) return null;
  // Never make table header rows clickable.
  if (
    row.children.some(
      (child) =>
        Boolean(child) &&
        typeof child === "object" &&
        (child as HastLikeNode).type === "element" &&
        (child as HastLikeNode).tagName === "th",
    )
  ) {
    return null;
  }
  const hrefs: string[] = [];
  collectHastLinkHrefs(row, hrefs);
  let activityFallback: CoachMarkdownEntityTarget | null = null;
  for (const href of hrefs) {
    const classified = classifyCoachMarkdownHref(href);
    if (classified.kind !== "internal") continue;
    const target = parseCoachMarkdownEntityTarget(classified.appHref);
    if (!target) continue;
    if (target.kind === "workout") return target;
    if (!activityFallback) activityFallback = target;
  }
  return activityFallback;
}

function stripLeadingLocalePrefix(pathname: string): string {
  for (const locale of LOCALE_LIST) {
    if (pathname === `/${locale}`) return "/";
    if (pathname.startsWith(`/${locale}/`)) {
      return pathname.slice(locale.length + 1);
    }
  }
  return pathname;
}

type OriginConstructorLike = {
  from: (candidate: string) => {
    isSameOrigin: (other: unknown) => boolean;
  };
};

function isSameOriginUrl(candidateUrl: string, baseOrigin: string): boolean {
  try {
    const OriginCtor = (
      globalThis as unknown as { Origin?: OriginConstructorLike }
    ).Origin;
    if (OriginCtor && typeof OriginCtor.from === "function") {
      return OriginCtor.from(candidateUrl).isSameOrigin(
        OriginCtor.from(baseOrigin),
      );
    }
    const candidate = new URL(candidateUrl);
    const trusted = new URL(baseOrigin);
    return (
      candidate.origin !== "null" &&
      trusted.origin !== "null" &&
      candidate.origin === trusted.origin
    );
  } catch {
    return false;
  }
}

export function classifyCoachMarkdownHref(
  rawHref: string | undefined,
  currentOrigin?: string,
): ClassifiedCoachLink {
  const trimmed = (rawHref ?? "").trim();
  if (!trimmed || trimmed === "streamdown:incomplete-link") {
    return { kind: "incomplete" };
  }
  if (UNSAFE_SCHEME_RE.test(trimmed)) {
    return { kind: "unsafe" };
  }
  if (trimmed.startsWith("#")) {
    return { kind: "hash", href: trimmed };
  }
  // Single-slash relative path (reject protocol-relative `//evil.com` and `/\evil.com`)
  if (/^\/(?![/\\])/.test(trimmed)) {
    try {
      const parsed = new URL(trimmed, "http://localhost");
      const normalizedPath = stripLeadingLocalePrefix(parsed.pathname);
      return {
        kind: "internal",
        appHref: `${normalizedPath}${parsed.search}${parsed.hash}`,
        rawHref: trimmed,
      };
    } catch {
      return { kind: "unsafe" };
    }
  }
  const baseOrigin =
    currentOrigin ??
    (typeof window !== "undefined" ? window.location.origin : undefined);
  if (baseOrigin && isSameOriginUrl(trimmed, baseOrigin)) {
    try {
      const parsed = new URL(trimmed);
      const normalizedPath = stripLeadingLocalePrefix(parsed.pathname);
      return {
        kind: "internal",
        appHref: `${normalizedPath}${parsed.search}${parsed.hash}`,
        rawHref: trimmed,
      };
    } catch {
      return { kind: "unsafe" };
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return { kind: "external", url: trimmed };
    }
  } catch {
    // Non-URL string
  }
  return { kind: "unsafe" };
}

function WebExternalLinkDialog({
  url,
  isOpen,
  onClose,
  onConfirm,
}: {
  url: string;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("AiCoachPage.externalLink");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [isOpen, url]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Ignore clipboard rejection in web modal.
    }
  };

  return (
    <AdaptiveDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AdaptiveDialogContent
        className="gap-4 bg-background"
        desktopClassName="sm:max-w-lg"
      >
        <AdaptiveDialogHeader className="pr-6 text-left">
          <AdaptiveDialogTitle className="text-base">
            {t("title")}
          </AdaptiveDialogTitle>
          <AdaptiveDialogDescription className="text-sm leading-6">
            {t("webDescription")}
          </AdaptiveDialogDescription>
        </AdaptiveDialogHeader>
        <p className="break-all rounded-control bg-surface px-3 py-3 text-sm leading-6 text-foreground">
          {url}
        </p>
        <AdaptiveDialogFooter className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr]">
          <Button variant="outline" onClick={() => void handleCopy()}>
            {copied ? (
              <HugeIcon icon={Tick02Icon} data-icon="inline-start" />
            ) : (
              <HugeIcon icon={Copy01Icon} data-icon="inline-start" />
            )}
            {t(copied ? "copied" : "copy")}
          </Button>
          <Button
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            <HugeIcon
              icon={LinkSquare02Icon}
              data-icon="inline-start"
              aria-hidden="true"
            />
            {t("open")}
          </Button>
        </AdaptiveDialogFooter>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}

type CoachMarkdownProps = {
  children: string;
  className?: string;
  streaming?: boolean;
};

export const CoachMarkdown = memo(function CoachMarkdown({
  children,
  className,
  streaming = false,
}: CoachMarkdownProps) {
  const t = useTranslations("AiCoachPage.externalLink");
  const sharedT = useTranslations("SharedUI");
  const turnErrorT = useTranslations("CoachTurnErrors");
  const safeChildren = useMemo(
    () =>
      sanitizeCoachDsmlLeakForDisplay(children, turnErrorT("unsafeOutput"), {
        stripTrailingIncompletePrefix: streaming,
      }),
    [children, streaming, turnErrorT],
  );
  const { isDesktopSelfHost, desktop } = useRuntimeEnvironment();
  const contextSid = useContext(CoachMarkdownSessionIdContext);
  const navigateInternal = useContext(CoachInternalLinkContext);
  const openActivity = useContext(CoachActivityPreviewContext);
  const openCourseDialog = useContext(CoachCourseDialogContext);
  const searchParams = useSearchParams();
  const effectiveSid = contextSid ?? searchParams?.get("sid") ?? "";
  const reviewSession = effectiveSid.startsWith("review-digest-");
  const proseClass = cn(COACH_ASSISTANT_PROSE_CLASS, className);
  const translations = useMemo(
    () => ({
      openExternalLink: t("title"),
      externalLinkWarning: t("webDescription"),
      copyLink: t("copy"),
      copied: t("copied"),
      openLink: t("open"),
      close: sharedT("close"),
    }),
    [sharedT, t],
  );
  const openExternalLink = desktop?.openExternalLink;

  const handleInternalLink = useCallback(
    (appHref: string) => {
      const entityTarget = parseCoachMarkdownEntityTarget(appHref);
      if (entityTarget?.kind === "workout" && openCourseDialog) {
        openCourseDialog({
          id: entityTarget.workoutId,
          date: entityTarget.date,
          side: entityTarget.side,
        });
        return true;
      }
      if (navigateInternal) {
        navigateInternal(appHref);
        return true;
      }
      if (entityTarget?.kind === "activity" && openActivity) {
        openActivity(
          {
            kind: "activity_detail",
            hashId: entityTarget.hashId,
            section: entityTarget.section,
          },
          entityTarget.hashId,
        );
        return true;
      }
      return false;
    },
    [navigateInternal, openActivity, openCourseDialog],
  );

  const components = useMemo<Components>(
    () => ({
      table: function CoachMarkdownTable({
        children: tableChildren,
        className: tableClassName,
        node: _node,
        ...rest
      }) {
        return (
          <div
            role="region"
            tabIndex={0}
            data-coach-markdown-table-wrapper=""
            className="not-prose my-3 w-full max-w-full overflow-x-auto rounded-card bg-card shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table
              {...rest}
              data-coach-markdown-table=""
              className={cn(
                "w-full border-collapse caption-bottom text-xs",
                tableClassName,
              )}
            >
              {tableChildren}
            </table>
          </div>
        );
      },
      thead: function CoachMarkdownThead({
        children: headChildren,
        className: headClassName,
        node: _node,
        ...rest
      }) {
        return (
          <thead
            {...rest}
            className={cn(
              "border-b border-divider bg-surface [&_tr]:hover:bg-transparent",
              headClassName,
            )}
          >
            {headChildren}
          </thead>
        );
      },
      tbody: function CoachMarkdownTbody({
        children: bodyChildren,
        className: bodyClassName,
        node: _node,
        ...rest
      }) {
        return (
          <tbody
            {...rest}
            className={cn("divide-y divide-divider", bodyClassName)}
          >
            {bodyChildren}
          </tbody>
        );
      },
      tr: function CoachMarkdownTr({
        children: rowChildren,
        className: rowClassName,
        node,
        onClick: rowOnClick,
        ...rest
      }) {
        const rowTarget = extractRowEntityTarget(node);
        return (
          <tr
            {...rest}
            data-coach-clickable-row={rowTarget?.kind}
            className={cn(
              "transition-colors",
              rowTarget
                ? "cursor-pointer hover:bg-muted/50"
                : "hover:bg-muted/60",
              rowClassName,
            )}
            onClick={(event) => {
              rowOnClick?.(event);
              if (
                !rowTarget ||
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
              ) {
                return;
              }
              const selection = window.getSelection?.();
              if (selection && !selection.isCollapsed) {
                return;
              }
              const clickedElement = event.target as HTMLElement | null;
              if (
                clickedElement?.closest(
                  'a, button, input, select, textarea, summary, [role="button"], [role="link"]',
                )
              ) {
                return;
              }
              if (handleInternalLink(rowTarget.appHref)) {
                event.preventDefault();
              }
            }}
          >
            {rowChildren}
          </tr>
        );
      },
      th: function CoachMarkdownTh({
        children: thChildren,
        className: thClassName,
        node: _node,
        ...rest
      }) {
        return (
          <th
            {...rest}
            scope="col"
            className={cn(
              "h-9 whitespace-nowrap px-3 py-2 text-left align-middle text-xs font-medium text-muted-foreground",
              thClassName,
            )}
          >
            {thChildren}
          </th>
        );
      },
      td: function CoachMarkdownTd({
        children: tdChildren,
        className: tdClassName,
        node: _node,
        ...rest
      }) {
        return (
          <td
            {...rest}
            className={cn(
              "whitespace-nowrap px-3 py-2 align-middle text-xs leading-5 tabular-nums text-foreground",
              tdClassName,
            )}
          >
            {tdChildren}
          </td>
        );
      },
      a: function CoachMarkdownLink({
        children: linkChildren,
        className: linkClassName,
        href,
        node: _node,
        ...rest
      }) {
        const [modalOpen, setModalOpen] = useState(false);
        const classified = classifyCoachMarkdownHref(href);
        const baseLinkClass = cn(
          "wrap-anywhere font-medium text-primary underline",
          linkClassName,
        );

        if (classified.kind === "incomplete") {
          return (
            <span
              className={baseLinkClass}
              data-incomplete="true"
              data-streamdown="link"
            >
              {linkChildren}
            </span>
          );
        }

        if (classified.kind === "unsafe") {
          return <span className="wrap-anywhere">{linkChildren}</span>;
        }

        if (classified.kind === "hash") {
          return (
            <a
              {...rest}
              href={classified.href}
              className={baseLinkClass}
              data-streamdown="link"
            >
              {linkChildren}
            </a>
          );
        }

        if (classified.kind === "internal") {
          const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey ||
              event.button !== 0
            ) {
              return;
            }
            if (handleInternalLink(classified.appHref)) {
              event.preventDefault();
            }
          };
          return (
            <a
              {...rest}
              href={classified.rawHref}
              className={baseLinkClass}
              data-coach-internal-link=""
              data-streamdown="link"
              onClick={onClick}
            >
              {linkChildren}
            </a>
          );
        }

        const externalUrl = classified.url;
        return (
          <>
            <button
              type="button"
              className={cn("appearance-none text-left", baseLinkClass)}
              data-streamdown="link"
              onClick={() => setModalOpen(true)}
            >
              {linkChildren}
            </button>
            {modalOpen ? (
              isDesktopSelfHost ? (
                <DesktopExternalLinkDialog
                  url={externalUrl}
                  isOpen={modalOpen}
                  onClose={() => setModalOpen(false)}
                  onConfirm={() => {
                    window.open(externalUrl, "_blank", "noopener,noreferrer");
                  }}
                  openExternalLink={openExternalLink}
                />
              ) : (
                <WebExternalLinkDialog
                  url={externalUrl}
                  isOpen={modalOpen}
                  onClose={() => setModalOpen(false)}
                  onConfirm={() => {
                    window.open(externalUrl, "_blank", "noopener,noreferrer");
                  }}
                />
              )
            ) : null}
          </>
        );
      },
    }),
    [handleInternalLink, isDesktopSelfHost, openExternalLink],
  );

  const wantsRichStreamdown = needsRichStreamdown(safeChildren, streaming);
  const [StreamdownRenderer, setStreamdownRenderer] = useState<
    ComponentType<CoachStreamdownRendererProps> | null
  >(() => cachedStreamdownRenderer);

  useEffect(() => {
    if (!wantsRichStreamdown || StreamdownRenderer) return;
    let active = true;
    void loadStreamdownRenderer()
      .then((renderer) => {
        if (active) setStreamdownRenderer(() => renderer);
      })
      .catch(() => {
        // Keep lightweight ReactMarkdown rendering on chunk load failure.
      });
    return () => {
      active = false;
    };
  }, [StreamdownRenderer, wantsRichStreamdown]);

  if (!streaming && reviewSession && hasReviewComparison(safeChildren)) {
    return (
      <ReviewReportMarkdown
        markdown={safeChildren}
        className={proseClass}
        internalLinksOnly
      />
    );
  }

  if (wantsRichStreamdown && StreamdownRenderer) {
    return (
      <StreamdownRenderer
        className={proseClass}
        streaming={streaming}
        translations={translations}
        isDesktopSelfHost={isDesktopSelfHost}
        openExternalLink={openExternalLink}
        components={components as CoachStreamdownRendererProps["components"]}
      >
        {safeChildren}
      </StreamdownRenderer>
    );
  }

  return (
    <div className={proseClass} data-coach-markdown-light="">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        components={components}
        urlTransform={passthroughUrlTransform}
      >
        {safeChildren}
      </ReactMarkdown>
    </div>
  );
});
