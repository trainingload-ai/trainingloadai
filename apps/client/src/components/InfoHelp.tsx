"use client";
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  AdaptiveDialogTrigger,
} from "@/components/ui/adaptive-dialog";
import { sanitizeHtmlForBrowser } from "@/lib/browser-sanitize-html";
import { marked } from "marked";

interface InfoHelpProps {
  slug: string;
  title?: string;
  size?: "sm" | "md";
}

export const InfoHelp: React.FC<InfoHelpProps> = ({
  slug,
  title,
  size = "sm",
}) => {
  const t = useTranslations("SharedUI");
  const [open, setOpen] = React.useState(false);

  const helpQuery = useQuery<string>({
    queryKey: ["metric-help-md", slug],
    enabled: open,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/metrics/${slug}.md`, { signal });
      if (!res.ok) throw new Error(`Failed to load ${slug}.md`);
      const md = await res.text();
      const parsed = marked.parse(md, { async: false }) as string;
      return sanitizeHtmlForBrowser(parsed);
    },
  });

  const loading = helpQuery.isLoading;
  const error =
    helpQuery.error instanceof Error
      ? helpQuery.error.message
      : helpQuery.isError
        ? "Load failed"
        : null;
  const html = helpQuery.data ?? "";

  const iconClass =
    size === "sm"
      ? "size-3.5 text-muted-foreground hover:text-foreground cursor-pointer"
      : "size-4 text-muted-foreground hover:text-foreground cursor-pointer";

  return (
    <AdaptiveDialog open={open} onOpenChange={setOpen}>
      <AdaptiveDialogTrigger asChild>
        <button
          aria-label={t("help")}
          className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors p-1 rounded-full hover:bg-muted cursor-pointer"
        >
          <HugeIcon icon={HelpCircleIcon} className={iconClass} />
        </button>
      </AdaptiveDialogTrigger>
      <AdaptiveDialogContent desktopClassName="max-w-lg">
        <AdaptiveDialogHeader>
          <AdaptiveDialogTitle>{title ?? slug}</AdaptiveDialogTitle>
        </AdaptiveDialogHeader>
        <div
          className="prose dark:prose-invert max-w-none prose-sm"
          data-testid={`help-${slug}`}
        >
          {loading ? (
            <div className="text-muted-foreground">{t("loadingEllipsis")}</div>
          ) : null}
          {error ? <div className="text-destructive">{error}</div> : null}
          {!loading && !error ? (
            <div dangerouslySetInnerHTML={{ __html: html }} />
          ) : null}
        </div>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
};

export default InfoHelp;
