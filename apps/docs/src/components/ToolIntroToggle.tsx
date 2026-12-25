"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./ToolIntroToggle.module.css";

export function ToolIntroToggle({
  children,
  className,
  align = "start",
  expandLabel = "Read more",
  collapseLabel = "Show less",
}: {
  children: ReactNode;
  className?: string;
  align?: "start" | "center";
  expandLabel?: string;
  collapseLabel?: string;
}) {
  const textId = useId();
  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(true);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;

    const measure = () => {
      if (expanded) {
        setHasOverflow(true);
        return;
      }
      // Only hide the toggle when the clamped paragraph fits without clipping.
      setHasOverflow(el.scrollHeight > el.clientHeight + 2);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, children]);

  return (
    <div className={cn(styles.wrap, align === "center" ? styles.alignCenter : styles.alignStart)}>
      <p
        id={textId}
        ref={textRef}
        className={cn(styles.text, !expanded && styles.clamped, className)}
      >
        {children}
      </p>
      <button
        type="button"
        className={styles.toggle}
        data-overflow={hasOverflow ? "true" : "false"}
        aria-expanded={expanded}
        aria-controls={textId}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span>{expanded ? collapseLabel : expandLabel}</span>
        {expanded ? (
          <ChevronUp className="size-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="size-3.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
