import type { ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";
import styles from "./tool-scorecard.module.css";

export interface ToolScorecardShellProps {
  id?: string;
  as?: "section" | "article";
  cardRef?: Ref<HTMLElement>;
  tabIndex?: number;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  title: ReactNode;
  titleId?: string;
  titleAs?: "h2" | "span";
  brand?: ReactNode;
  className?: string;
  headerClassName?: string;
  titleClassName?: string;
  brandClassName?: string;
  empty?: boolean;
  emptyMessage?: ReactNode;
  emptySubtext?: ReactNode;
  children?: ReactNode;
}

export function ToolScorecardShell({
  id,
  as = "section",
  cardRef,
  tabIndex,
  ariaLabel,
  ariaLabelledBy,
  title,
  titleId,
  titleAs = "h2",
  brand = "Trainingload.ai",
  className,
  headerClassName,
  titleClassName,
  brandClassName,
  empty = false,
  emptyMessage,
  emptySubtext,
  children,
}: ToolScorecardShellProps) {
  const Tag = as;
  const TitleTag = titleAs;

  return (
    <Tag
      id={id}
      ref={cardRef as Ref<never>}
      tabIndex={tabIndex}
      aria-live="polite"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      data-slot="tool-scorecard"
      data-empty={empty ? "true" : "false"}
      className={cn(styles.surface, className)}
    >
      <div className={cn(styles.header, headerClassName)}>
        <TitleTag id={titleId} className={cn(styles.title, titleClassName)}>
          {title}
        </TitleTag>
        {brand ? (
          <p className={cn(styles.brandMark, brandClassName)}>{brand}</p>
        ) : null}
      </div>
      {empty ? (
        <div className={styles.emptyState}>
          {emptyMessage ? (
            <p className={styles.emptyText}>{emptyMessage}</p>
          ) : null}
          {emptySubtext ? (
            <p className={styles.emptySubtext}>{emptySubtext}</p>
          ) : null}
        </div>
      ) : (
        children
      )}
    </Tag>
  );
}
