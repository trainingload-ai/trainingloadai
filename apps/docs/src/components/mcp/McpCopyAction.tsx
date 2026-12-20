"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./mcp-landing.module.css";

type CopyStatus = "idle" | "copied" | "failed";

let lastAnnouncement = "";

function fallbackCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText =
    "position:fixed;inset-block-start:0;inset-inline-start:0;opacity:0;pointer-events:none;";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

export function McpCopyAction({
  value,
  copyLabel,
  copiedLabel,
  failedLabel,
  ariaLabel,
  variant = "secondary",
  className,
  testId,
  feedbackMs = 2000,
}: {
  value: string;
  copyLabel: string;
  copiedLabel: string;
  failedLabel: string;
  ariaLabel?: string;
  variant?: "primary" | "secondary" | "ghost";
  className?: string;
  testId?: string;
  feedbackMs?: number;
}) {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (!value) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    let succeeded = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        succeeded = true;
      } else {
        succeeded = fallbackCopy(value);
      }
    } catch {
      succeeded = fallbackCopy(value);
    }

    const nextStatus: CopyStatus = succeeded ? "copied" : "failed";
    setStatus(nextStatus);

    // Append a non-breaking space when repeating the exact same message so VoiceOver re-announces it.
    let message = succeeded ? copiedLabel : failedLabel;
    if (message === lastAnnouncement) {
      message = `${message}\u00A0`;
    }
    lastAnnouncement = message;
    setAnnouncement(message);

    timerRef.current = window.setTimeout(() => {
      setStatus("idle");
      setAnnouncement("");
      timerRef.current = null;
    }, feedbackMs);
  }

  const visibleLabel =
    status === "copied"
      ? copiedLabel
      : status === "failed"
        ? failedLabel
        : copyLabel;

  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={ariaLabel}
        data-copied={status === "copied" ? "" : undefined}
        data-failed={status === "failed" ? "" : undefined}
        data-testid={testId}
        className={cn(
          styles.copyButton,
          variant === "primary" && styles.copyButtonPrimary,
          variant === "ghost" && styles.copyButtonGhost,
          className,
        )}
      >
        {status === "copied" ? (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        ) : status === "failed" ? (
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{visibleLabel}</span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </span>
  );
}
