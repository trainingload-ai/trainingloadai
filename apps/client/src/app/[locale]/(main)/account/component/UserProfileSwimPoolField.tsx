"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  formatSwimPoolShortLabel,
  parseSwimPoolLength,
  resolveUserDefaultSwimPool,
  SWIM_POOL_LENGTH_MAX,
  SWIM_POOL_LENGTH_MIN,
  SWIM_POOL_PRESETS,
  type SwimPoolLengthUnit,
} from "@shared/swim-pool";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AdaptiveDialog,
  AdaptiveDialogClose,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  AdaptiveDialogTrigger,
  adaptiveDialogFooterActionButtonClassName,
  adaptiveDialogFooterActionsClassName,
} from "@/components/ui/adaptive-dialog";
import { settingsDialogDesktopClassName } from "@/components/ui/dialog-sizes";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { MetricTileButton } from "./MetricTileButton";

export function UserProfileSwimPoolField() {
  const t = useTranslations("UserProfile");
  const errorId = useId();
  const inputId = useId();
  const systemUnit = useStore((state) => state.systemUnit);
  const swimPoolLength = useStore((state) => state.swimPoolLength);
  const swimPoolLengthUnit = useStore((state) => state.swimPoolLengthUnit);
  const updateSwimPoolSettings = useStore(
    (state) => state.updateSwimPoolSettings,
  );

  const resolved = useMemo(
    () =>
      resolveUserDefaultSwimPool({
        swimPoolLength,
        swimPoolLengthUnit,
        unitSystem: systemUnit,
      }),
    [swimPoolLength, swimPoolLengthUnit, systemUnit],
  );

  const [open, setOpen] = useState(false);
  const [draftLength, setDraftLength] = useState(String(resolved.poolLength));
  const [draftUnit, setDraftUnit] = useState<SwimPoolLengthUnit>(
    resolved.poolLengthUnit,
  );
  const [hasInteracted, setHasInteracted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftLength(String(resolved.poolLength));
      setDraftUnit(resolved.poolLengthUnit);
      setHasInteracted(false);
    }
  }, [open, resolved.poolLength, resolved.poolLengthUnit]);

  const parsedLength = useMemo(
    () => parseSwimPoolLength(draftLength),
    [draftLength],
  );
  const valid = parsedLength !== null;
  const showInvalid = hasInteracted && !valid;

  const handleSave = async () => {
    setHasInteracted(true);
    if (!valid || parsedLength === null || saving) return;
    setSaving(true);
    try {
      await updateSwimPoolSettings(parsedLength, draftUnit);
      toast.success(t("fields.swimPoolLength.saved"));
      setOpen(false);
    } catch {
      toast.error(t("fields.swimPoolLength.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdaptiveDialog open={open} onOpenChange={setOpen}>
      <AdaptiveDialogTrigger asChild>
        <MetricTileButton
          tabularValue
          title={t("fields.swimPoolLength.label")}
          value={formatSwimPoolShortLabel(
            resolved.poolLength,
            resolved.poolLengthUnit,
          )}
          secondaryValue={
            resolved.isCustomConfigured
              ? undefined
              : t("fields.swimPoolLength.defaultTag")
          }
        />
      </AdaptiveDialogTrigger>
      <AdaptiveDialogContent desktopClassName={settingsDialogDesktopClassName}>
        <AdaptiveDialogHeader>
          <AdaptiveDialogTitle className="text-base font-medium">
            {t("fields.swimPoolLength.label")}
          </AdaptiveDialogTitle>
          <AdaptiveDialogDescription className="text-sm text-muted-foreground">
            {t("fields.swimPoolLength.description")}
          </AdaptiveDialogDescription>
        </AdaptiveDialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {SWIM_POOL_PRESETS.map((preset) => {
              const active =
                parsedLength === preset.length && draftUnit === preset.unit;
              return (
                <Button
                  key={preset.label}
                  type="button"
                  size="sm"
                  variant={active ? "secondary" : "outline"}
                  disabled={saving}
                  onClick={() => {
                    setDraftLength(String(preset.length));
                    setDraftUnit(preset.unit);
                    setHasInteracted(true);
                  }}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-surface bg-surface p-3">
              <Input
                id={inputId}
                aria-label={t("fields.swimPoolLength.customLabel")}
                aria-invalid={showInvalid}
                aria-describedby={showInvalid ? errorId : undefined}
                autoFocus
                className="bg-card tabular-nums"
                inputMode="decimal"
                max={SWIM_POOL_LENGTH_MAX}
                min={SWIM_POOL_LENGTH_MIN}
                disabled={saving}
                onBlur={() => setHasInteracted(true)}
                onChange={(event) => {
                  setDraftLength(event.target.value);
                  setHasInteracted(true);
                }}
                step="any"
                type="number"
                value={draftLength}
              />
              <Select
                value={draftUnit}
                disabled={saving}
                onValueChange={(value) =>
                  setDraftUnit(value as SwimPoolLengthUnit)
                }
              >
                <SelectTrigger
                  size="sm"
                  className="h-9 w-20 shrink-0 rounded-control bg-card"
                  aria-label={t("fields.swimPoolLength.unitLabel")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="METER">m</SelectItem>
                  <SelectItem value="YARD">yd</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {showInvalid ? (
              <p
                id={errorId}
                className="text-mobile-caption pc:text-xs text-destructive"
              >
                {t("fields.swimPoolLength.invalid")}
              </p>
            ) : null}
          </div>
        </div>

        <AdaptiveDialogFooter
          className={cn("mt-4", adaptiveDialogFooterActionsClassName)}
        >
          <AdaptiveDialogClose asChild>
            <Button
              className={adaptiveDialogFooterActionButtonClassName}
              size="dialog-action"
              variant="outline"
              disabled={saving}
            >
              {t("common.cancel")}
            </Button>
          </AdaptiveDialogClose>
          <Button
            className={adaptiveDialogFooterActionButtonClassName}
            disabled={!valid || saving}
            onClick={handleSave}
            size="dialog-action"
            type="button"
          >
            {t("save")}
          </Button>
        </AdaptiveDialogFooter>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
