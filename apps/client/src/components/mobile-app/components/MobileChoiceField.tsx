"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight01Icon, Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import {
  MobileTopBar,
  MobileTopBarAction,
  mobileSheetCloseActionClassName,
} from "./MobileTopBar";

export function MobileChoiceField<T extends string>({
  label,
  value,
  options,
  onChange,
  confirmLabel,
  disabled = false,
}: {
  confirmLabel: string;
  disabled?: boolean;
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const shared = useTranslations("SharedUI");
  const name = useId();
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(value);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-h-12 w-full justify-between gap-3 px-0"
          disabled={disabled}
          aria-label={label}
          aria-describedby={`${name}-value`}
        >
          <span>{label}</span>
          <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
            <span id={`${name}-value`} className="truncate">
              {options.find((option) => option.value === value)?.label}
            </span>
            <HugeIcon icon={ArrowRight01Icon} aria-hidden="true" />
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent
        ref={content}
        showCloseButton={false}
        showFallbackTitle={false}
        aria-describedby={undefined}
        className="flex max-h-[80dvh] flex-col gap-0 overflow-hidden p-0 pc:p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          content.current
            ?.querySelector<HTMLInputElement>("input:checked")
            ?.focus();
        }}
      >
        <MobileTopBar
          placement="sheet"
          titleAs="div"
          title={<DialogTitle>{label}</DialogTitle>}
          trailing={
            <MobileTopBarAction
              edge="trailing"
              aria-label={shared("close")}
              className={mobileSheetCloseActionClassName}
              onClick={() => setOpen(false)}
            >
              <HugeIcon icon={Cancel01Icon} aria-hidden="true" />
            </MobileTopBarAction>
          }
        />
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
          <FieldSet className="gap-0">
            <FieldLegend className="sr-only">{label}</FieldLegend>
            <FieldGroup className="gap-1">
              {options.map((option) => (
                <Field key={option.value} orientation="horizontal">
                  <FieldLabel className="min-h-11 cursor-pointer items-center rounded-control px-3 py-2 hover:bg-muted has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
                    <input
                      type="radio"
                      className="sr-only"
                      name={name}
                      value={option.value}
                      checked={draft === option.value}
                      onChange={() => setDraft(option.value)}
                    />
                    <span className="flex-1">{option.label}</span>
                    {draft === option.value ? (
                      <HugeIcon icon={Tick02Icon} aria-hidden="true" />
                    ) : null}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
        </div>
        <DialogFooter className="shrink-0 px-4 pt-3 pb-safe-or-4">
          <Button
            type="button"
            size="dialog-action"
            className="w-full sm:h-11 sm:min-h-11 sm:text-base"
            onClick={() => {
              onChange(draft);
              setOpen(false);
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
