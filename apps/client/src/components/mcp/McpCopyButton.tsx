"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

let lastLiveAnnouncement = "";

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText =
    "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export type McpCopyButtonProps = {
  value: string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
  ariaLabel?: string;
  size?: "xs" | "sm" | "default" | "control";
  variant?: "brand" | "outline" | "secondary" | "ghost" | "default";
  className?: string;
  iconOnly?: boolean;
  onCopyResult?: (ok: boolean) => void;
  testId?: string;
  disabled?: boolean;
};

/**
 * Accessible clipboard copy button:
 * - Sibling `role="status"` live region outside `<button>` (kept in DOM via opacity).
 * - Never disables while showing feedback; clears prior timeout on repeated clicks.
 * - Appends `\u00A0` on repeated identical announcements so screen readers announce repeats.
 * - Falls back from Async Clipboard API to focus-preserving `execCommand('copy')`.
 */
export function McpCopyButton({
  value,
  label,
  copiedLabel,
  failedLabel,
  ariaLabel,
  size = "sm",
  variant = "outline",
  className,
  iconOnly = false,
  onCopyResult,
  testId,
  disabled,
}: McpCopyButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const report = useCallback(
    (ok: boolean) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setStatus(ok ? "copied" : "failed");
      let message = ok ? copiedLabel : failedLabel;
      if (message === lastLiveAnnouncement) {
        message += "\u00A0";
      }
      lastLiveAnnouncement = message;
      setAnnouncement(message);
      onCopyResult?.(ok);
      timerRef.current = setTimeout(() => {
        setStatus("idle");
        setAnnouncement("");
      }, 2000);
    },
    [copiedLabel, failedLabel, onCopyResult],
  );

  const handleCopy = useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(trimmed);
        report(true);
        return;
      }
      report(legacyCopyText(trimmed));
    } catch {
      report(legacyCopyText(trimmed));
    }
  }, [value, report]);

  return (
    <span className="relative inline-flex items-center gap-2">
      <Button
        type="button"
        disabled={disabled}
        variant={variant}
        size={size}
        onClick={() => void handleCopy()}
        aria-label={iconOnly ? ariaLabel || label : undefined}
        data-copied={status === "copied" ? "" : undefined}
        data-failed={status === "failed" ? "" : undefined}
        data-testid={testId}
        className={cn("min-h-6 min-w-6 shrink-0 gap-2", className)}
      >
        {status === "copied" ? (
          <HugeIcon
            icon={Tick02Icon}
            className="h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
        ) : (
          <HugeIcon
            icon={Copy01Icon}
            className="h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
        )}
        {!iconOnly ? (
          <span>
            {status === "copied"
              ? copiedLabel
              : status === "failed"
                ? failedLabel
                : label}
          </span>
        ) : null}
      </Button>
      <span
        role="status"
        className={cn(
          "sr-only transition-opacity",
          announcement ? "opacity-100" : "opacity-0",
        )}
      >
        {announcement}
      </span>
    </span>
  );
}
