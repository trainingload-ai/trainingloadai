"use client";
import { palette as tokenPalette, visualColors as tokenVisual } from '@trainingloadai/design-tokens/colors';


import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  AdaptiveDialogTrigger,
} from "@/components/ui/adaptive-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslations } from "next-intl";
import { PaintBrush01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useId, useState, useEffect } from "react";

export function ColorPicker({
  value,
  onChange,
  className,
  description,
}: {
  value?: string;
  onChange: (value: string) => void;
  className?: string;
  description?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState(value ?? "");
  const hexId = useId();
  useEffect(() => setHex(value ?? ""), [value]);
  const t = useTranslations("ColorPicker");

  // Standard training zone colors + common colors
  const colors = [
    tokenVisual.editor.gray, // Gray
    tokenPalette["blue-500"], // Blue
    tokenPalette["green-500"], // Green
    tokenPalette["yellow-500"], // Yellow
    tokenPalette["orange-500"], // Orange
    tokenPalette["red-500"], // Red
    tokenPalette["purple-500"], // Purple
    tokenPalette["pink-500"], // Pink
    tokenPalette["teal-500"], // Teal
    tokenPalette["black"], // Black
  ];

  const isMobile = useIsMobile();

  const trigger = (
    <Button
      variant="ghost"
      size="icon-xs"
      className={cn("rounded-full p-1", className)}
    >
      <div
        className="h-full w-full rounded-full bg-input-surface shadow-card"
        style={{ backgroundColor: value }}
      >
        {!value && (
          <div className="flex h-full items-center justify-center">
            <HugeIcon icon={PaintBrush01Icon} className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
      </div>
      <span className="sr-only">{t("srOnly")}</span>
    </Button>
  );

  const content = (
    <div className="space-y-3">
      <div className="space-y-1">
        <h4 className="font-medium leading-none text-sm">
          {t("paletteTitle")}
        </h4>
        <p className="text-mobile-caption pc:text-xs text-muted-foreground">
          {description ?? t("paletteDescription")}
        </p>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            aria-pressed={value?.toLowerCase() === color}
            className="h-8 w-8 rounded-full shadow-card cursor-pointer hover:scale-110 transition-transform focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2"
            style={{ backgroundColor: color }}
            onClick={() => {
              onChange(color);
              setOpen(false);
            }}
          >
            <span className="sr-only">{color}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <label
          htmlFor={hexId}
          className="text-mobile-caption pc:text-xs text-muted-foreground w-12"
        >
          {t("hex")}
        </label>
        <Input
          id={hexId}
          value={hex}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => {
            const next = e.target.value;
            setHex(next);
            if (/^#[0-9a-f]{6}$/i.test(next)) onChange(next);
          }}
          onBlur={() => setHex(value ?? "")}
          className="h-8 text-mobile-caption pc:text-xs"
          placeholder={tokenPalette["black"]}
        />
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <AdaptiveDialog open={open} onOpenChange={setOpen}>
        <AdaptiveDialogTrigger asChild>{trigger}</AdaptiveDialogTrigger>
        <AdaptiveDialogContent mobileClassName="p-0">
          <AdaptiveDialogHeader className="px-4 pt-4">
            <AdaptiveDialogTitle className="text-base font-medium">
              {t("title")}
            </AdaptiveDialogTitle>
          </AdaptiveDialogHeader>
          <div className="p-4 pb-10">{content}</div>
        </AdaptiveDialogContent>
      </AdaptiveDialog>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-64 p-3">{content}</PopoverContent>
    </Popover>
  );
}
