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
import { Tick02Icon } from "@hugeicons/core-free-icons";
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
        <div className="rounded-surface bg-surface p-2">
          <ol role="list" className="space-y-1">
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
                      "flex min-h-10 w-full items-center rounded-sm bg-transparent px-2 py-2 text-left text-sm transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      selected ? "text-foreground" : "text-muted-foreground",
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
                    <span
                      aria-hidden={!selected}
                      className={cn(
                        "mr-2 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-control bg-muted text-caption font-medium text-foreground tabular-nums",
                        selected ? "opacity-100" : "opacity-0",
                      )}
                    >
                      {selected ? orderIndex + 1 : ""}
                    </span>
                    <span className="flex-1 truncate">{option.label}</span>
                    <HugeIcon
                      icon={Tick02Icon}
                      aria-hidden="true"
                      className={cn(
                        "ml-2 h-4 w-4 shrink-0 text-foreground",
                        selected ? "opacity-100" : "opacity-0",
                      )}
                    />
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
