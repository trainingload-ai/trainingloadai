"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { MobileChoiceField } from "@/components/mobile-app/components/MobileChoiceField";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import {
  StrengthLogValueSheet,
  type StrengthLogValueDraft,
} from "@/components/activities/strength-log-value-sheet";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function StrengthPlanNumberField({
  label,
  value,
  onChange,
  min = 0,
  max = 100000,
  step = 1,
  kind = "reps",
  unit,
  mobile,
  optional = false,
  cell = false,
  options,
  disabled = false,
  emptyLabel = "—",
  formatValue,
  triggerClassName,
  stacked = false,
  surface = "card",
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  kind?: StrengthLogValueDraft["kind"];
  unit?: string;
  mobile: boolean;
  optional?: boolean;
  cell?: boolean;
  options?: number[];
  disabled?: boolean;
  emptyLabel?: string;
  formatValue?: (value: number) => string;
  triggerClassName?: string;
  stacked?: boolean;
  surface?: "card" | "surface";
}) {
  const id = useId();
  const [text, setText] = useState(value == null ? "" : String(value));
  const [draft, setDraft] = useState<StrengthLogValueDraft | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setText(value == null ? "" : String(value));
  }, [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const fieldLayout = stacked && !mobile;
  const field = mobile ? (
    <button
      ref={trigger}
      type="button"
      disabled={disabled}
      aria-label={label}
      aria-describedby={`${id}-value`}
      onClick={() => setDraft({ kind, value: value ?? min, unit })}
      className={cn(
        "flex min-h-11 items-center gap-2 rounded-control text-sm tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring active:opacity-70",
        cell
          ? "w-full justify-center font-medium"
          : "min-w-16 shrink-0 justify-end text-end",
        triggerClassName,
      )}
    >
      <span
        id={`${id}-value`}
        className={
          cell
            ? "flex min-h-9 w-full items-center justify-center rounded-control bg-card px-2"
            : undefined
        }
      >
        {value == null ? emptyLabel : (formatValue?.(value) ?? value)}
        {unit && value != null ? ` ${unit}` : ""}
      </span>
      {!cell ? (
        <HugeIcon icon={ArrowRight01Icon}
          aria-hidden="true"
          className="size-3 text-muted-foreground"
        />
      ) : null}
    </button>
  ) : (
    <InputGroup
      className={cn(
        "pc:h-9",
        surface === "surface"
          ? "pc:bg-card pc:hover:bg-card/90"
          : "pc:bg-input-surface",
        !cell && !fieldLayout && "w-32",
      )}
    >
      <InputGroupInput
        id={id}
        name={id}
        aria-label={cell ? label : undefined}
        type="text"
        inputMode={step < 1 ? "decimal" : "numeric"}
        autoComplete="off"
        disabled={disabled}
        value={text}
        placeholder={emptyLabel}
        className="h-full min-w-0 text-center tabular-nums pc:text-xs"
        onChange={(event) => {
          const next = event.target.value.replace(",", ".");
          setText(next);
          if (!next && optional) onChange(undefined);
          else if (
            /^\d+(\.\d+)?$/.test(next) &&
            Number(next) >= min &&
            Number(next) <= max
          )
            onChange(Number(next));
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            event.keyCode !== 229
          ) {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const next = text.trim()
            ? clamp(Number(text))
            : optional
              ? undefined
              : (value ?? min);
          if (next == null || Number.isFinite(next)) {
            onChange(next);
            setText(next == null ? "" : String(next));
          } else setText(value == null ? "" : String(value));
        }}
      />
      {unit ? (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{unit}</InputGroupText>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
  return (
    <>
      {cell ? (
        field
      ) : (
        <div
          className={cn(
            fieldLayout
              ? "min-w-0 space-y-2"
              : "flex min-h-11 items-center justify-between gap-3",
          )}
        >
          <label
            htmlFor={mobile ? undefined : id}
            className={cn(
              "whitespace-nowrap text-body text-muted-foreground",
              fieldLayout ? "block font-medium" : "min-w-0 flex-1",
            )}
          >
            {label}
          </label>
          {field}
        </div>
      )}
      <StrengthLogValueSheet
        draft={draft}
        mobile={mobile}
        title={label}
        allowClear={optional}
        options={options}
        onChange={(next) =>
          setDraft((current) => (current ? { ...current, value: next } : null))
        }
        onClose={() => setDraft(null)}
        onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })}
        onConfirm={(clear) => {
          if (draft)
            onChange(clear && optional ? undefined : clamp(draft.value));
          setDraft(null);
        }}
      />
    </>
  );
}

export function StrengthPlanChoices<T extends string>({
  label,
  value,
  options,
  onChange,
  select = false,
  mobile = false,
  surface = "card",
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  select?: boolean;
  mobile?: boolean;
  surface?: "card" | "surface";
}) {
  const name = useId();
  const log = useTranslations("LogStrengthActivityDialog");
  if (select && mobile)
    return (
      <MobileChoiceField
        label={label}
        value={value}
        options={options}
        onChange={onChange}
        confirmLabel={log("pickerDone")}
      />
    );
  if (select)
    return (
      <div className="min-w-0 space-y-2">
        <label
          htmlFor={name}
          className="block text-body font-medium text-muted-foreground"
        >
          {label}
        </label>
        <Select value={value} onValueChange={(next) => onChange(next as T)}>
          <SelectTrigger
            id={name}
            aria-label={label}
            className={
              surface === "surface"
                ? "pc:bg-card pc:hover:bg-card/90"
                : undefined
            }
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
    );
  return (
    <fieldset className="min-w-0 space-y-2 py-1">
      <legend className="text-body text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="relative cursor-pointer">
            <input
              className="peer sr-only"
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="flex min-h-8 items-center rounded-control bg-card px-3 text-xs font-medium peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-ring">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
