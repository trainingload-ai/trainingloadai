"use client";

import { useMemo, type ComponentProps } from "react";
import { Streamdown } from "streamdown";
import { DesktopExternalLinkDialog } from "./desktop-external-link-dialog";

export type CoachStreamdownRendererProps = {
  children: string;
  className: string;
  streaming: boolean;
  translations: ComponentProps<typeof Streamdown>["translations"];
  isDesktopSelfHost: boolean;
  openExternalLink?: (url: string) => Promise<void>;
  components: ComponentProps<typeof Streamdown>["components"];
};

/**
 * Heavy markdown runtime (`streamdown`, `shiki`, `mermaid`, `marked`) loaded
 * only when a message is actively streaming or contains fenced code blocks,
 * Mermaid diagrams, or LaTeX math.
 */
export function CoachStreamdownRenderer({
  children,
  className,
  streaming,
  translations,
  isDesktopSelfHost,
  openExternalLink,
  components,
}: CoachStreamdownRendererProps) {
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

  return (
    <Streamdown
      className={className}
      controls={false}
      mode={streaming ? "streaming" : "static"}
      parseIncompleteMarkdown={streaming}
      translations={translations}
      linkSafety={linkSafety}
      components={components}
    >
      {children}
    </Streamdown>
  );
}
