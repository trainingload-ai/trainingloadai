"use client";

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
import { Add01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { MetricTileButton } from "./MetricTileButton";
import {
  normalizeLoadSources,
  orderLoadSourceOptions,
  type LoadSource,
} from "./user-profile-sport-fields-model";

export function UserProfileLoadSourcesField({
  cancelLabel,
  description,
  onSave,
  options,
  placeholder,
  saveLabel,
  title,
  value,
}: {
  cancelLabel: string;
  description: string;
  onSave: (value: LoadSource[]) => void;
  options: readonly { label: string; value: LoadSource }[];
  placeholder: string;
  saveLabel: string;
  title: string;
  value: LoadSource[] | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<LoadSource[]>(value ?? []);

  const current = useMemo(() => normalizeLoadSources(value ?? []), [value]);

  useEffect(() => {
    if (open) setDraft(current);
  }, [current, open]);

  const orderedOptions = useMemo(
    () => orderLoadSourceOptions(options, draft),
    [options, draft],
  );

  const selectedText =
    current.length === 0
      ? placeholder
      : current
          .map((selectedValue) => {
            return (
              options.find((option) => option.value === selectedValue)?.label ??
              selectedValue
            );
          })
          .join(" › ");

  return (
    <AdaptiveDialog open={open} onOpenChange={setOpen}>
      <AdaptiveDialogTrigger asChild>
        <MetricTileButton
          title={title}
          value={current.length === 0 ? "-" : selectedText}
          mutedValue={current.length === 0}
        />
      </AdaptiveDialogTrigger>
      <AdaptiveDialogContent desktopClassName={settingsDialogDesktopClassName}>
        <AdaptiveDialogHeader>
          <AdaptiveDialogTitle className="text-base font-medium">
            {title}
          </AdaptiveDialogTitle>
          <div className="text-sm text-muted-foreground">{description}</div>
        </AdaptiveDialogHeader>
        <div className="rounded-card bg-surface p-2">
          <ol role="list" className="flex flex-col gap-2">
            {orderedOptions.map((option) => {
              const orderIndex = draft.indexOf(option.value);
              const selected = orderIndex >= 0;
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    data-selected={selected ? "true" : "false"}
                    data-load-source={option.value}
                    className={cn(
                      "group flex h-11 w-full items-center justify-between gap-3 rounded-control px-3 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-card font-medium text-foreground shadow-card hover:bg-card/90"
                        : "bg-transparent text-muted-foreground hover:bg-card/50 hover:text-foreground",
                    )}
                    onClick={() => {
                      setDraft((previous) => {
                        const existingIndex = previous.indexOf(option.value);
                        if (existingIndex >= 0) {
                          return previous.filter(
                            (item) => item !== option.value,
                          );
                        }
                        return [...previous, option.value];
                      });
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-caption tabular-nums transition-colors",
                          selected
                            ? "bg-primary font-semibold text-primary-foreground"
                            : "bg-muted font-medium text-muted-foreground group-hover:bg-primary/15 group-hover:text-foreground",
                        )}
                      >
                        {selected ? (
                          orderIndex + 1
                        ) : (
                          <>
                            <span className="group-hover:hidden">—</span>
                            <HugeIcon
                              icon={Add01Icon}
                              className="hidden size-3.5 group-hover:block"
                              aria-hidden="true"
                            />
                          </>
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {option.label}
                      </span>
                    </span>
                    {selected ? (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition-colors group-hover:bg-secondary"
                      >
                        <HugeIcon icon={Tick02Icon} className="size-3.5" />
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-transparent text-muted-foreground opacity-0 transition-opacity group-hover:bg-muted group-hover:text-foreground group-hover:opacity-100 group-focus-visible:bg-muted group-focus-visible:text-foreground group-focus-visible:opacity-100"
                      >
                        <HugeIcon icon={Add01Icon} className="size-3.5" />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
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
              const next = normalizeLoadSources(draft);
              if (next.join(",") !== current.join(",")) onSave(next);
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
