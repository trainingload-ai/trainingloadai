"use client";

import { Streamdown } from "streamdown";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";
import {
  hasReviewComparison,
  ReviewReportMarkdown,
} from "@/components/review-report-markdown";
import { COACH_ASSISTANT_PROSE_CLASS } from "./coach-assistant-prose";
import { DesktopExternalLinkDialog } from "./desktop-external-link-dialog";

import {
  createContext,
  memo,
  useContext,
  useMemo,
  type ComponentProps,
} from "react";

export const CoachMarkdownSessionIdContext = createContext<string | null>(null);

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
  const { isDesktopSelfHost, desktop } = useRuntimeEnvironment();
  const contextSid = useContext(CoachMarkdownSessionIdContext);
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
  const linkSafety = useMemo(
    () => ({
      enabled: true,
      renderModal: isDesktopSelfHost
        ? (
            props: Parameters<
              NonNullable<
                NonNullable<
                  ComponentProps<typeof Streamdown>["linkSafety"]
                >["renderModal"]
              >
            >[0],
          ) => (
            <DesktopExternalLinkDialog
              {...props}
              openExternalLink={openExternalLink}
            />
          )
        : undefined,
    }),
    [isDesktopSelfHost, openExternalLink],
  );
  if (!streaming && reviewSession && hasReviewComparison(children)) {
    return (
      <ReviewReportMarkdown
        markdown={children}
        className={proseClass}
        internalLinksOnly
      />
    );
  }
  return (
    <Streamdown
      className={proseClass}
      controls={false}
      mode={streaming ? "streaming" : "static"}
      parseIncompleteMarkdown={streaming}
      translations={translations}
      linkSafety={linkSafety}
    >
      {children}
    </Streamdown>
  );
});
