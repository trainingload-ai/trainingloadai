"use client";

import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { settingsDialogDesktopClassName } from "@/components/ui/dialog-sizes";
import {
  AdaptiveDialog,
  AdaptiveDialogClose,
  AdaptiveDialogContent,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  AdaptiveDialogTrigger,
  adaptiveDialogFooterActionButtonClassName,
  adaptiveDialogFooterActionsClassName,
} from "@/components/ui/adaptive-dialog";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { MetricTileButton } from "./MetricTileButton";

export function UserProfileSelectTileField<T extends string>({
  currentValue,
  description,
  headerAccessory,
  content,
  onSave,
  options,
  saveLabel,
  cancelLabel,
  title,
}: {
  cancelLabel: string;
  currentValue: T;
  description?: string;
  headerAccessory?: ReactNode | ((draftValue: T) => ReactNode);
  content?: ReactNode | ((draftValue: T) => ReactNode);
  onSave: (value: T) => void;
  options: readonly { label: string; value: T }[];
  saveLabel: string;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<T>(currentValue);

  useEffect(() => {
    if (open) setDraft(currentValue);
  }, [currentValue, open]);

  const valueLabel = useMemo(() => {
    return (
      options.find((option) => option.value === currentValue)?.label ??
      currentValue
    );
  }, [currentValue, options]);

  return (
    <AdaptiveDialog open={open} onOpenChange={setOpen}>
      <AdaptiveDialogTrigger asChild>
        <MetricTileButton title={title} value={valueLabel} />
      </AdaptiveDialogTrigger>
      <AdaptiveDialogContent desktopClassName={settingsDialogDesktopClassName}>
        <AdaptiveDialogHeader>
          <div className="flex items-center gap-2">
            <AdaptiveDialogTitle className="text-base font-medium">
              {title}
            </AdaptiveDialogTitle>
            {typeof headerAccessory === "function"
              ? headerAccessory(draft)
              : headerAccessory}
          </div>
          {description ? (
            <div className="text-sm text-muted-foreground">{description}</div>
          ) : null}
        </AdaptiveDialogHeader>
        <div className="space-y-4 px-4 md:px-0">
          <div
            role="radiogroup"
            aria-label={title}
            className="flex flex-col gap-1 rounded-card bg-surface p-1"
          >
            {options.map((option, index) => {
              const selected = draft === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-selected={selected ? "true" : "false"}
                  data-option-value={option.value}
                  onClick={() => setDraft(option.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key !== "ArrowDown" &&
                      event.key !== "ArrowUp" &&
                      event.key !== "Home" &&
                      event.key !== "End"
                    ) {
                      return;
                    }
                    event.preventDefault();
                    const nextIndex =
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? options.length - 1
                          : event.key === "ArrowDown"
                            ? (index + 1) % options.length
                            : (index - 1 + options.length) % options.length;
                    const nextOption = options[nextIndex];
                    if (nextOption) {
                      setDraft(nextOption.value);
                      const group = event.currentTarget.parentElement;
                      const radios = group?.querySelectorAll<HTMLButtonElement>(
                        '[role="radio"]',
                      );
                      radios?.[nextIndex]?.focus();
                    }
                  }}
                  className={cn(
                    "flex h-10 w-full items-center justify-between gap-3 rounded-control px-3 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-card font-medium text-foreground shadow-card"
                      : "bg-transparent text-muted-foreground hover:bg-card/50 hover:text-foreground",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {option.label}
                  </span>
                  {selected ? (
                    <HugeIcon
                      icon={Tick02Icon}
                      aria-hidden="true"
                      className="size-4 shrink-0 text-foreground"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          {open
            ? typeof content === "function"
              ? content(draft)
              : content
            : null}
        </div>
        <AdaptiveDialogFooter
          className={cn("mt-4", adaptiveDialogFooterActionsClassName)}
        >
          <AdaptiveDialogClose asChild>
            <Button
              variant="outline"
              size="dialog-action"
              className={adaptiveDialogFooterActionButtonClassName}
            >
              {cancelLabel}
            </Button>
          </AdaptiveDialogClose>
          <Button
            type="button"
            size="dialog-action"
            className={adaptiveDialogFooterActionButtonClassName}
            onClick={() => {
              if (draft !== currentValue) onSave(draft);
              setOpen(false);
            }}
          >
            {saveLabel}
          </Button>
        </AdaptiveDialogFooter>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
