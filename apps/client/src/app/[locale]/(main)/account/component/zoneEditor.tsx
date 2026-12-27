"use client";

import { useState, useEffect, useRef, useMemo, useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { resolveLthrForCalculation } from "@shared/lthr";
import { ZONE_PERCENT_BOUNDS } from "@shared/zone-validation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TabsContent } from "@/components/ui/tabs";
import { ZoneSetting, UserProfile } from "@/api/settings";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useUserZone, useUpdateUserZone } from "@/hooks/useUserZones";
import { useStore } from "@/lib/store";
import { toast } from "sonner";
import { Add01Icon, Loading03Icon, RotateLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { ConfirmDialog } from "@/components/ui/confirmDialog";
import { SportType } from "@/api/activities";
import { useIsMobile } from "@/hooks/use-mobile";
import { BenchmarkType } from "./zoneSettings";
import {
  calculateZoneAbsoluteValue,
  canonicalZoneValueToDisplay,
  convertZonesOnBenchmarkSwitch,
  createDefaultZones,
  displayZoneValueToCanonical,
  findValidBenchmark,
  formatCustomPaceValueHint,
  formatZoneBenchmarkReferenceValue,
  getZoneEditorSportOptions,
  getZoneUnit,
  isZoneListDirty,
  mapLoadedZones,
  resolveExternalZoneSourceKey,
  validateZoneEditorRows,
} from "./zone-editor-model";
import { ZoneEditorTable } from "./ZoneEditorTable";
import { ZoneEditorToolbar } from "./ZoneEditorToolbar";
import { KNOWN_METRIC_SOURCE_LABEL_KEYS } from "./user-profile-metric-model";

export enum ZONE_TYPES {
  POWER = "POWER",
  HEART_RATE = "HEART_RATE",
  PACE = "PACE",
}

export interface ExtendedZoneSetting extends ZoneSetting {
  id?: string; // For key
}

export interface Benchmark {
  label: string;
  value: BenchmarkType;
  getValue: (p?: UserProfile) => number | undefined;
  disabled?: boolean;
  isDisabled?: (p?: UserProfile) => boolean;
  disabledReason?: string;
}

interface ZoneEditorProps {
  zoneType: string;
  defaultSport: string;
  benchmarks: Benchmark[];
  onDirtyChange?: (isDirty: boolean) => void;
  onSportChange?: (sport: SportType) => void;
  tabsList?: ReactNode;
  onReset?: () => void;
  resetLabel?: string;
}

export function ZoneEditor({
  zoneType,
  defaultSport,
  benchmarks,
  onDirtyChange,
  onSportChange,
  tabsList,
  onReset,
  resetLabel,
}: ZoneEditorProps) {
  const t = useTranslations("ZoneSettings.editor");
  const profileT = useTranslations("UserProfile");
  const unsavedT = useTranslations("ZoneSettings.unsavedChanges");
  const isMobile = useIsMobile();
  const { systemUnit } = useStore();
  const sportOptions = getZoneEditorSportOptions(zoneType);
  const [sportType, setSportType] = useState<string>(() =>
    sportOptions.includes(defaultSport as SportType)
      ? defaultSport
      : sportOptions[0],
  );
  const [sportPickerOpen, setSportPickerOpen] = useState(false);
  const [benchmarkPickerOpen, setBenchmarkPickerOpen] = useState(false);

  // Notify parent of sport change
  useEffect(() => {
    onSportChange?.(sportType as SportType);
  }, [sportType, onSportChange]);

  // Fetch profile when sport changes using React Query
  const { data: localProfile, isLoading: isProfileLoading } = useUserProfile(
    sportType as SportType,
  );

  const { data: userZoneSetting, isLoading: isZonesLoading } = useUserZone(
    sportType,
    zoneType,
  );
  const { data: generalHrZoneSetting } = useUserZone(
    SportType.UNKNOWN,
    ZONE_TYPES.HEART_RATE,
  );
  const isInheritingGeneralHr =
    zoneType === ZONE_TYPES.HEART_RATE &&
    sportType !== SportType.UNKNOWN &&
    !isZonesLoading &&
    !userZoneSetting;
  const effectiveZoneSetting =
    userZoneSetting ??
    (zoneType === ZONE_TYPES.HEART_RATE && sportType !== SportType.UNKNOWN
      ? generalHrZoneSetting
      : undefined);
  const updateZoneMutation = useUpdateUserZone();

  const [selectedBenchmark, setSelectedBenchmark] = useState<BenchmarkType>(
    benchmarks[0]?.value || BenchmarkType.CUSTOM,
  );
  const [zones, setZones] = useState<ExtendedZoneSetting[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [benchmarkSwitchMode, setBenchmarkSwitchMode] = useState<
    "converted" | "template" | null
  >(null);
  const validationErrorId = useId();

  // Confirmation dialog state for internal changes
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [pendingChange, setPendingChange] = useState<{
    type: "sport" | "benchmark";
    value: BenchmarkType | SportType;
  } | null>(null);

  const initialLoadDone = useRef(false);
  const lastLoadedKey = useRef<string>("");
  const originalZonesRef = useRef<string>("");

  const zoneSourceLabel = (() => {
    const key = resolveExternalZoneSourceKey(
      userZoneSetting
        ? {
            changeSource: userZoneSetting.changeSource,
            originProvider: userZoneSetting.originProvider,
            originExternalId: userZoneSetting.originExternalId,
            originSyncedAt: userZoneSetting.originSyncedAt,
          }
        : null,
    );
    if (!key) return null;
    if (KNOWN_METRIC_SOURCE_LABEL_KEYS.has(key)) {
      return profileT(`historyTable.sourceLabels.${key}`);
    }
    return profileT("historyTable.sourceLabels.unknown");
  })();
  const isDirtyRef = useRef(false);

  const nameCounts = useMemo(() => {
    return zones.reduce(
      (acc, z) => {
        const name = z.name.toLowerCase();
        acc[name] = (acc[name] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );
  }, [zones]);

  const duplicateError = useMemo(
    () => Object.values(nameCounts).some((count: number) => count > 1),
    [nameCounts],
  );

  const selectedIsCustom = selectedBenchmark === BenchmarkType.CUSTOM;
  const selectedBenchmarkVal = useMemo(() => {
    if (selectedIsCustom) return undefined;
    const val = benchmarks
      .find((b) => b.value === selectedBenchmark)
      ?.getValue(localProfile);
    return typeof val === "number" && Number.isFinite(val) && val > 0
      ? val
      : undefined;
  }, [selectedIsCustom, benchmarks, selectedBenchmark, localProfile]);

  const validationResult = useMemo(
    () =>
      validateZoneEditorRows({
        sportType,
        zoneType,
        benchmark: selectedBenchmark,
        benchmarkVal:
          !selectedIsCustom && zoneType === ZONE_TYPES.PACE
            ? selectedBenchmarkVal
            : undefined,
        zones,
      }),
    [
      sportType,
      zoneType,
      selectedBenchmark,
      selectedIsCustom,
      selectedBenchmarkVal,
      zones,
    ],
  );

  const validationErrorMessage = useMemo(() => {
    if (validationResult.valid) return null;
    switch (validationResult.code) {
      case "INVALID_ZONE_PERCENT_RANGE": {
        const bounds =
          zoneType === ZONE_TYPES.POWER
            ? ZONE_PERCENT_BOUNDS.POWER
            : zoneType === ZONE_TYPES.HEART_RATE
              ? ZONE_PERCENT_BOUNDS.HEART_RATE
              : ZONE_PERCENT_BOUNDS.PACE;
        return t("validation.percentRange", {
          min: bounds.min,
          max: bounds.max,
        });
      }
      case "INVALID_CUSTOM_PACE_RANGE": {
        const range =
          sportType === SportType.SWIM
            ? systemUnit === "imperial"
              ? "0:37–5:29/100yd"
              : "0:40–6:00/100m"
            : sportType === SportType.CYCLING
              ? systemUnit === "imperial"
                ? "3.1–55.9 mi/h"
                : "5–90 km/h"
              : systemUnit === "imperial"
                ? "3:13–32:11/mi"
                : "2:00–20:00/km";
        return t("validation.customPaceRange", { range });
      }
      case "INVALID_ZONE_MONOTONICITY":
        return t("validation.monotonicity");
      default:
        return t("validation.invalidBounds");
    }
  }, [validationResult, zoneType, sportType, systemUnit, t]);

  useEffect(() => {
    const cacheKey = `${sportType}-${zoneType}`;

    if (isZonesLoading) return;

    let loadedBenchmark = benchmarks[0]?.value;

    if (effectiveZoneSetting) {
      const benchmarkExists = benchmarks.find(
        (b) => b.value === effectiveZoneSetting.benchmark,
      );
      if (benchmarkExists) {
        loadedBenchmark = effectiveZoneSetting.benchmark;
      } else {
        loadedBenchmark = BenchmarkType.CUSTOM;
      }
    }

    const validBenchmark = findValidBenchmark({
      benchmarks,
      desired: loadedBenchmark,
      profile: localProfile,
    });
    const refVal =
      validBenchmark === BenchmarkType.CUSTOM
        ? undefined
        : benchmarks
            .find((b) => b.value === validBenchmark)
            ?.getValue(localProfile) || undefined;
    const templateContext = {
      zoneType,
      benchmark: validBenchmark,
      sportType,
      benchmarkVal: refVal,
      restingHeartRate: localProfile?.restingHeartRate,
    };

    const loadedZones: ExtendedZoneSetting[] =
      effectiveZoneSetting &&
      Array.isArray(effectiveZoneSetting.zones) &&
      effectiveZoneSetting.zones.length > 0
        ? mapLoadedZones(effectiveZoneSetting.zones, templateContext)
        : createDefaultZones(templateContext);

    const loadedZonesStr = JSON.stringify(loadedZones);

    // Prevent re-loading if we are already on this key and initial load is done
    // Unless server data changed and user hasn't modified anything
    if (lastLoadedKey.current === cacheKey && initialLoadDone.current) {
      if (isDirtyRef.current) return;
      if (loadedZonesStr === originalZonesRef.current) return;
    }

    setZones(loadedZones);
    setSelectedBenchmark(validBenchmark);

    originalZonesRef.current = loadedZonesStr;
    lastLoadedKey.current = cacheKey;
    initialLoadDone.current = true;
    // Reset dirty state since we just loaded fresh data
    isDirtyRef.current = false;
  }, [
    sportType,
    zoneType,
    benchmarks,
    effectiveZoneSetting,
    isZonesLoading,
    localProfile,
  ]);

  useEffect(() => {
    if (isProfileLoading) return;
    const valid = findValidBenchmark({
      benchmarks,
      desired: selectedBenchmark,
      profile: localProfile,
    });
    if (valid !== selectedBenchmark) {
      setSelectedBenchmark(valid);
    }
  }, [
    localProfile,
    isProfileLoading,
    benchmarks,
    selectedBenchmark,
  ]);

  useEffect(() => {
    if (!initialLoadDone.current || isZonesLoading) return;
    const currentZonesStr = JSON.stringify(zones);
    const isDirty = currentZonesStr !== originalZonesRef.current;
    onDirtyChange?.(isDirty);
  }, [zones, isZonesLoading, onDirtyChange]);

  const checkDirty = () => {
    return isZoneListDirty(zones, originalZonesRef.current);
  };

  const handleSportChange = (val: SportType) => {
    if (checkDirty()) {
      setPendingChange({ type: "sport", value: val });
      setShowConfirmDialog(true);
    } else {
      setSportType(val);
    }
  };

  const applyBenchmarkSwitch = (
    nextBenchmark: BenchmarkType,
    sourceZones: ExtendedZoneSetting[],
  ) => {
    const fromBenchmarkVal =
      selectedBenchmark === BenchmarkType.CUSTOM
        ? undefined
        : benchmarks
            .find((b) => b.value === selectedBenchmark)
            ?.getValue(localProfile) || undefined;
    const toBenchmarkVal =
      nextBenchmark === BenchmarkType.CUSTOM
        ? undefined
        : benchmarks
            .find((b) => b.value === nextBenchmark)
            ?.getValue(localProfile) || undefined;
    const switched = convertZonesOnBenchmarkSwitch({
      zones: sourceZones,
      fromBenchmark: selectedBenchmark,
      toBenchmark: nextBenchmark,
      fromBenchmarkVal,
      toBenchmarkVal,
      restingHeartRate: localProfile?.restingHeartRate,
      zoneType,
      sportType,
    });
    setSelectedBenchmark(nextBenchmark);
    setZones(switched.zones);
    setBenchmarkSwitchMode(
      switched.mode === "kept" ? null : switched.mode,
    );
  };

  const handleApplyDefaultTemplate = () => {
    const refVal =
      selectedBenchmark === BenchmarkType.CUSTOM
        ? undefined
        : benchmarks
            .find((b) => b.value === selectedBenchmark)
            ?.getValue(localProfile) || undefined;
    const template = createDefaultZones({
      zoneType,
      benchmark: selectedBenchmark,
      sportType,
      benchmarkVal: refVal,
      restingHeartRate: localProfile?.restingHeartRate,
    });
    setZones(template);
    setBenchmarkSwitchMode("template");
  };

  const handleBenchmarkChange = (val: BenchmarkType) => {
    if (val === selectedBenchmark) return;
    if (checkDirty()) {
      setPendingChange({ type: "benchmark", value: val });
      setShowConfirmDialog(true);
    } else {
      applyBenchmarkSwitch(val, zones);
    }
  };

  const handleConfirmChange = () => {
    if (pendingChange) {
      if (pendingChange.type === "sport") {
        setBenchmarkSwitchMode(null);
        setSportType(pendingChange.value);
      } else {
        const baseZones: ExtendedZoneSetting[] = originalZonesRef.current
          ? JSON.parse(originalZonesRef.current)
          : zones;
        applyBenchmarkSwitch(pendingChange.value as BenchmarkType, baseZones);
      }
      setPendingChange(null);
      setShowConfirmDialog(false);
    }
  };

  const handleSave = async () => {
    // Validate duplicates and value ranges before saving
    if (duplicateError) {
      toast.error(t("duplicateError"));
      return;
    }
    if (!validationResult.valid) {
      toast.error(validationErrorMessage ?? t("validation.invalidBounds"));
      return;
    }

    setIsSaving(true);
    const cleanZones: ZoneSetting[] = zones.map((z) => {
      const copy = { ...z };
      delete copy.id;
      return copy;
    });

    try {
      await updateZoneMutation.mutateAsync({
        sportType,
        zoneType,
        benchmark: selectedBenchmark,
        zones: cleanZones,
      });

      originalZonesRef.current = JSON.stringify(zones);
      onDirtyChange?.(false);
      toast.success(t("saveSuccess"));
    } catch (error) {
      console.error(error);
      toast.error(t("saveError") || "Error saving zones");
    } finally {
      setIsSaving(false);
    }
  };

  const addZone = () => {
    const lastMax = zones.length > 0 ? zones[zones.length - 1].max : 0;
    setZones([
      ...zones,
      {
        name: `Z${zones.length + 1}`,
        min: lastMax,
        max: lastMax + 10,
        id: Date.now().toString(),
      },
    ]);
  };

  const removeZone = (index: number) => {
    const newZones = [...zones];
    newZones.splice(index, 1);
    setZones(newZones);
  };

  const updateZone = (
    index: number,
    field: keyof ExtendedZoneSetting,
    value: string | number,
  ) => {
    const newZones = [...zones];
    newZones[index] = { ...newZones[index], [field]: value };
    setZones(newZones);
  };

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setZones((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id);
        const newIndex = items.findIndex((item) => item.id === over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const currentBenchmarkVal =
    benchmarks
      .find((b) => b.value === selectedBenchmark)
      ?.getValue(localProfile) || 0;
  const isCustom = selectedBenchmark === BenchmarkType.CUSTOM;
  const usesEstimatedLthr =
    selectedBenchmark === BenchmarkType.LTHR &&
    !localProfile?.lthr &&
    resolveLthrForCalculation({
      maxHeartRate: localProfile?.maxHeartRate,
    })?.source === "ESTIMATED_MAX_HR";
  const zoneUnit = getZoneUnit({ isCustom, sportType, zoneType, systemUnit });
  const isCustomPace = isCustom && zoneType === ZONE_TYPES.PACE;
  const referenceValueText = formatZoneBenchmarkReferenceValue({
    value: currentBenchmarkVal,
    zoneType,
    sportType,
    systemUnit,
  });

  const editorBody = (
    <div className="space-y-4">
      {zoneSourceLabel ? (
        <div className="flex items-center gap-2 rounded-surface bg-surface px-3 py-2 text-caption text-muted-foreground">
          <span>{profileT("historyTable.columns.source")}</span>
          <Badge variant="outline">{zoneSourceLabel}</Badge>
        </div>
      ) : null}

      {isInheritingGeneralHr ? (
        <div
          role="status"
          data-zone-inherited-general=""
          className="rounded-surface bg-surface px-3 py-2 text-caption text-muted-foreground"
        >
          {t("inheritedFromGeneralHrNotice")}
        </div>
      ) : null}

      {isZonesLoading ? (
        <div className="flex min-h-[220px] items-center justify-center p-8">
          <HugeIcon icon={Loading03Icon} className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <div className="space-y-3">
          {benchmarkSwitchMode ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-surface bg-surface px-3 py-2 text-caption text-muted-foreground">
              <span>
                {benchmarkSwitchMode === "converted"
                  ? t("benchmarkConvertedNotice")
                  : t("benchmarkTemplateNotice")}
              </span>
              {benchmarkSwitchMode === "converted" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplyDefaultTemplate}
                >
                  {t("applyDefaultTemplate")}
                </Button>
              ) : null}
            </div>
          ) : null}

          <ZoneEditorTable
            duplicateByName={(zoneName) =>
              zones.filter(
                (zone) => zone.name.toLowerCase() === zoneName.toLowerCase(),
              ).length > 1
            }
            errorId={validationErrorMessage ? validationErrorId : undefined}
            formatInputValue={
              isCustomPace
                ? (value) =>
                    canonicalZoneValueToDisplay({
                      value,
                      isCustom,
                      zoneType,
                      sportType,
                      systemUnit,
                    })
                : undefined
            }
            formatRangeHint={
              isCustomPace
                ? (min, max) => {
                    const low = formatCustomPaceValueHint({
                      canonicalValue: min,
                      sportType,
                      systemUnit,
                    });
                    const high = formatCustomPaceValueHint({
                      canonicalValue: max,
                      sportType,
                      systemUnit,
                    });
                    return low && high ? `${low} - ${high}` : null;
                  }
                : undefined
            }
            getAbs={(pct) =>
              calculateZoneAbsoluteValue({
                pct,
                benchmark: selectedBenchmark,
                benchmarkVal: currentBenchmarkVal,
                restingHeartRate: localProfile?.restingHeartRate,
                zoneType,
                sportType,
                systemUnit,
                isCustom,
              })
            }
            invalidRowIndex={
              !validationResult.valid
                ? (validationResult.zoneIndex ?? -1)
                : null
            }
            isCustom={isCustom}
            onDragEnd={handleDragEnd}
            parseInputValue={
              isCustomPace
                ? (value) =>
                    displayZoneValueToCanonical({
                      value,
                      isCustom,
                      zoneType,
                      sportType,
                      systemUnit,
                    })
                : undefined
            }
            removeZone={removeZone}
            sensors={sensors}
            showCustomRefColumn={isCustomPace}
            t={t}
            updateZone={(index, field, value) =>
              updateZone(index, field as keyof ExtendedZoneSetting, value)
            }
            zoneUnit={zoneUnit}
            zones={zones}
          />

          {duplicateError ? (
            <div role="alert" className="text-body font-medium text-destructive">
              {t("duplicateError")}
            </div>
          ) : null}

          {validationErrorMessage ? (
            <div
              id={validationErrorId}
              role="alert"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-surface bg-destructive/5 px-3 py-2 text-body font-medium text-destructive"
            >
              <span>{validationErrorMessage}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleApplyDefaultTemplate}
              >
                {t("applyDefaultTemplate")}
              </Button>
            </div>
          ) : null}

          <div
            data-zone-editor-footer=""
            className="flex flex-wrap items-center justify-between gap-2"
          >
            {onReset && resetLabel ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onReset}
              >
                <HugeIcon icon={RotateLeft01Icon} className="h-4 w-4" aria-hidden="true" />
                {resetLabel}
              </Button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={addZone}>
                <HugeIcon icon={Add01Icon} className="h-4 w-4" aria-hidden="true" />
                {t("addZone")}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleSave}
                disabled={isSaving || duplicateError || !validationResult.valid}
                size="sm"
              >
                {isSaving ? (
                  <>
                    <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {t("saving")}
                  </>
                ) : (
                  t("saveChanges")
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <ConfirmDialog
        open={showConfirmDialog}
        onOpenChange={setShowConfirmDialog}
        title={unsavedT("title")}
        description={unsavedT("description")}
        confirmText={unsavedT("discard")}
        cancelText={unsavedT("keep")}
        confirmButtonVariant="destructive"
        onConfirm={handleConfirmChange}
        onCancel={() => {
          setShowConfirmDialog(false);
          setPendingChange(null);
        }}
      />
      <ZoneEditorToolbar
        leadingSlot={tabsList}
        benchmarks={benchmarks.map((benchmark) => ({
          label:
            benchmark.value === BenchmarkType.LTHR && usesEstimatedLthr
              ? `${benchmark.label} · ${profileT("estimatedLabel")}`
              : benchmark.label,
          value: benchmark.value,
          disabled: benchmark.isDisabled
            ? benchmark.isDisabled(localProfile)
            : false,
          disabledReason: benchmark.disabledReason,
        }))}
        benchmarkPickerOpen={benchmarkPickerOpen}
        isCustom={isCustom}
        isMobile={isMobile}
        onBenchmarkChange={handleBenchmarkChange}
        onSportChange={handleSportChange}
        referenceValueText={referenceValueText}
        selectedBenchmark={selectedBenchmark}
        sportOptions={sportOptions}
        sportPickerOpen={sportPickerOpen}
        setBenchmarkPickerOpen={setBenchmarkPickerOpen}
        setSportPickerOpen={setSportPickerOpen}
        sportType={sportType}
        t={t}
      />

      {tabsList ? (
        <TabsContent value={zoneType} className="mt-0">
          {editorBody}
        </TabsContent>
      ) : (
        editorBody
      )}
    </div>
  );
}
