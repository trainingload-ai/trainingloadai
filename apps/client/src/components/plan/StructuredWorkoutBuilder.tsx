"use client";

import React from "react";
import { SportType } from "@/api/activities";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsMobile } from "@/hooks/use-mobile";
import { StrengthPlanNumberField } from "./strength-plan-fields";
import {
  InputGroup,
  InputGroupInput,
} from "@/components/ui/input-group";
import { WorkoutTimeField } from "./workout-time-field";
import { WORKOUT_CONTROL_STYLE } from "./workout-control-style";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Add01Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  Delete02Icon,
  DragDropVerticalIcon,
  FireIcon,
  PauseIcon,
  RepeatIcon,
  RotateLeft01Icon,
  RunningShoesIcon,
  SnowflakeIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import {
  countExpandedWorkoutSteps,
  createEmptyTarget,
  createStepModule,
  formatRepeatUntilCondition,
  isSwimDistanceMultipleOfPool,
  setRepeatFixedCount,
  type SwimEquipmentType,
  type SwimStrokeKind,
  type SwimTrainingType,
  type WorkoutDurationKind,
  type WorkoutRepeatModule,
  type WorkoutStepModule,
  type WorkoutStructureModule,
  type WorkoutTargetDraft,
  type WorkoutTargetRelation,
  type WorkoutModuleStepType,
} from "@/components/plan/plan-workout-builder-model";
import {
  convertCanonicalKmToDisplayDistance,
  convertDisplayDistanceToCanonicalKm,
  getDisplaySpeedUnitForSport,
  getDistanceDisplayUnitForSport,
  type WorkoutSystemUnit,
} from "@/components/plan/workout-expression-codec";
import { useStore } from "@/lib/store";
import {
  formatSwimPoolShortLabel,
  parseSwimPoolLength,
  resolveUserDefaultSwimPool,
  SWIM_POOL_LENGTH_MAX,
  SWIM_POOL_LENGTH_MIN,
  SWIM_POOL_PRESETS,
  type SwimPoolLengthUnit,
} from "@shared/swim-pool";
import { WheelColumn } from "@/components/ui/wheel-column";
import { MobileFieldSheet } from "@/components/mobile-app/components/MobileFieldSheet";
import { MobileSegmentedControl } from "@/components/mobile-app/components/MobileSegmentedControl";
import {
  type ZoneOption,
  useStructuredWorkoutBuilderModel,
} from "@/components/plan/use-structured-workout-builder-model";
import type { PlanSportType } from "@/api/plans";
import { cn } from "@/lib/utils";

type BuilderSportType = SportType | PlanSportType;

type StructuredWorkoutBuilderProps = {
  sportType: BuilderSportType;
  value: WorkoutStructureModule[];
  onChange: (next: WorkoutStructureModule[]) => void;
  readOnly?: boolean;
  bottomInset?: number;
  compact?: boolean;
  poolLength?: number | null;
  poolLengthUnit?: "METER" | "YARD" | null;
  onPoolLengthChange?: (next: {
    poolLength: number | null;
    poolLengthUnit: "METER" | "YARD";
  }) => void;
};

const STEP_TYPE_OPTIONS: WorkoutModuleStepType[] = [
  "WARMUP",
  "WORK",
  "RECOVERY",
  "REST",
  "COOLDOWN",
  "OTHER",
];

const RUN_DURATION_OPTIONS: WorkoutDurationKind[] = [
  "TIME",
  "DISTANCE",
  "OPEN",
  "CALORIES",
  "HR_GREATER_THAN",
  "HR_LESS_THAN",
  "POWER_GREATER_THAN",
  "POWER_LESS_THAN",
  "CADENCE_GREATER_THAN",
  "CADENCE_LESS_THAN",
];

const SWIM_DURATION_OPTIONS: WorkoutDurationKind[] = ["TIME", "DISTANCE"];

const SWIM_STROKE_OPTIONS: SwimStrokeKind[] = [
  "FREESTYLE",
  "BREASTSTROKE",
  "BACKSTROKE",
  "BUTTERFLY",
  "DRILL",
  "MEDLEY",
];

const SWIM_TRAINING_TYPE_OPTIONS: SwimTrainingType[] = [
  "KICK",
  "PULL",
  "DRILL",
];

const SWIM_EQUIPMENT_OPTIONS: SwimEquipmentType[] = [
  "FINS",
  "KICKBOARD",
  "PADDLES",
  "PULL_BUOY",
  "SNORKEL",
];

const isRunSport = (sportType: BuilderSportType) =>
  String(sportType) === SportType.RUN;

const isSwimSport = (sportType: BuilderSportType) =>
  String(sportType) === SportType.SWIM;

const isCyclingSport = (sportType: BuilderSportType) =>
  String(sportType) === SportType.CYCLING;

const GARMIN_MAX_STEPS = 100;

function MobileStepTypeIcon({ stepType }: { stepType: WorkoutModuleStepType }) {
  const icon =
    stepType === "WARMUP"
      ? FireIcon
      : stepType === "RECOVERY"
        ? RotateLeft01Icon
        : stepType === "REST"
          ? PauseIcon
          : stepType === "COOLDOWN"
            ? SnowflakeIcon
            : RunningShoesIcon;
  return <HugeIcon icon={icon} className="size-[17px]" />;
}

type TargetFamily =
  | "NONE"
  | "HEART_RATE"
  | "POWER"
  | "PACE"
  | "CADENCE"
  | "UNSUPPORTED";
type TargetSource = "BASE" | "ZONE";

const TARGET_FAMILIES: TargetFamily[] = [
  "NONE",
  "HEART_RATE",
  "POWER",
  "PACE",
  "CADENCE",
];

const TARGET_RELATIONS: WorkoutTargetRelation[] = [
  "EQUAL",
  "GREATER_THAN",
  "LESS_THAN",
  "RANGE",
];

const getTargetFamily = (target: WorkoutTargetDraft): TargetFamily => {
  if (target.kind === "NONE") return "NONE";
  if (
    target.kind === "HEART_RATE_CUSTOM" ||
    target.kind === "HEART_RATE_ZONE"
  ) {
    return "HEART_RATE";
  }
  if (target.kind === "POWER_CUSTOM" || target.kind === "POWER_ZONE") {
    return "POWER";
  }
  if (target.kind === "SPEED") return "PACE";
  if (target.kind === "CADENCE") return "CADENCE";
  return "UNSUPPORTED";
};

const getTargetSource = (target: WorkoutTargetDraft): TargetSource =>
  target.kind === "HEART_RATE_ZONE" ||
  target.kind === "POWER_ZONE" ||
  (target.kind === "SPEED" &&
    (Boolean(target.zoneIndex) || target.zoneSource === "TRAININGLOAD"))
    ? "ZONE"
    : "BASE";

const inferTargetRelation = (
  target: WorkoutTargetDraft,
): WorkoutTargetRelation => {
  if (target.relation) return target.relation;
  const low = Number(target.value);
  const high = Number(target.valueHigh);
  const hasLow = Number.isFinite(low);
  const hasHigh = Number.isFinite(high);
  if (hasLow && hasHigh) return low === high ? "EQUAL" : "RANGE";
  if (hasHigh) return "LESS_THAN";
  if (hasLow) return "GREATER_THAN";
  return "EQUAL";
};

const getDurationOptionsForSport = (sportType: BuilderSportType) =>
  isSwimSport(sportType) ? SWIM_DURATION_OPTIONS : RUN_DURATION_OPTIONS;

const getDurationOptionLabel = (
  option: WorkoutDurationKind,
  t: ReturnType<typeof useTranslations>,
) => t(`durationKinds.${option}`);

const isThresholdDurationKind = (kind: WorkoutDurationKind) =>
  kind === "HR_GREATER_THAN" ||
  kind === "HR_LESS_THAN" ||
  kind === "POWER_GREATER_THAN" ||
  kind === "POWER_LESS_THAN" ||
  kind === "CADENCE_GREATER_THAN" ||
  kind === "CADENCE_LESS_THAN";

const BUILDER_FIELD_LABEL_CLASS_NAME =
  "min-w-0 flex-1 truncate text-base text-foreground pc:block pc:text-caption pc:font-medium pc:text-muted-foreground";
const BUILDER_FIELD_ROW_CLASS_NAME =
  "flex min-h-[52px] items-center gap-3 py-2 [&>:last-child]:ml-auto [&>:last-child]:w-[62%] [&>:last-child]:shrink-0 pc:block pc:min-h-0 pc:space-y-1 pc:py-0 pc:[&>:last-child]:ml-0 pc:[&>:last-child]:w-full";
const TARGET_FIELD_LABEL_CLASS_NAME =
  "min-w-0 flex-1 truncate text-base text-foreground pc:block pc:text-caption pc:font-medium pc:text-muted-foreground";
const TARGET_FIELD_ROW_CLASS_NAME =
  "flex min-h-[52px] items-center gap-3 py-2 [&>:last-child]:ml-auto [&>:last-child]:w-[62%] [&>:last-child]:shrink-0 pc:block pc:min-h-0 pc:space-y-1 pc:py-0 pc:[&>:last-child]:ml-0 pc:[&>:last-child]:w-full";
const BUILDER_SELECT_TRIGGER_CLASS_NAME =
  "bg-input-surface shadow-none focus-visible:ring-2 focus-visible:ring-ring data-[size=sm]:h-10 data-[size=sm]:rounded-control data-[size=sm]:px-3 data-[size=sm]:text-base pc:bg-card pc:data-[size=sm]:h-9 pc:data-[size=sm]:rounded-control pc:data-[size=sm]:text-body";
const DURATION_VALUE_FIELD_CLASS_NAME =
  "h-10 rounded-control bg-input-surface shadow-none [&_[data-slot=input-group-control]]:h-10 [&_[data-slot=input-group-control]]:text-base pc:h-9 pc:bg-card pc:[&_[data-slot=input-group-control]]:h-9 pc:[&_[data-slot=input-group-control]]:text-body";
const TARGET_SELECT_TRIGGER_CLASS_NAME =
  "bg-card shadow-none focus-visible:ring-2 focus-visible:ring-ring data-[size=sm]:h-10 data-[size=sm]:rounded-control data-[size=sm]:px-3 data-[size=sm]:text-base pc:bg-input-surface pc:data-[size=sm]:h-9 pc:data-[size=sm]:rounded-control pc:data-[size=sm]:px-2 pc:data-[size=sm]:text-caption";
const TARGET_VALUE_FIELD_CLASS_NAME =
  "h-10 rounded-control bg-card shadow-none [&_[data-slot=input-group-control]]:h-10 [&_[data-slot=input-group-control]]:text-base pc:h-9 pc:bg-input-surface pc:[&_[data-slot=input-group-control]]:h-9 pc:[&_[data-slot=input-group-control]]:text-body";
const TARGET_SINGLE_VALUE_COLUMN_WIDTH = 92;
const TARGET_PACE_VALUE_COLUMN_WIDTH = 92;
const TARGET_RANGE_VALUE_COLUMN_WIDTH = 192;
const TARGET_PACE_RANGE_VALUE_COLUMN_WIDTH = 192;

const estimateTextWidth = (text: string) =>
  Array.from(text).reduce((width, char) => {
    if (char.trim() === "") return width + 4;
    return width + (char.charCodeAt(0) > 255 ? 14 : 7);
  }, 0);

const getCompactSelectWidth = (labels: string[]) => {
  const textWidth = Math.max(...labels.map(estimateTextWidth));
  return Math.ceil(Math.max(56, textWidth + 40));
};

const clampWidth = (width: number, min: number, max: number) =>
  Math.min(max, Math.max(min, width));


const parseNumberWithMinimum = (value: string, min: number) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Math.max(min, numericValue) : min;
};

const sanitizeNumberTextWithMinimum = (value: string, min: number) => {
  if (value.trim() === "") return "";
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return "";
  if (numericValue < min) return String(min);
  return value;
};

const getTargetMinimumValue = (targetFamily: TargetFamily) =>
  targetFamily === "HEART_RATE" ? 1 : 0;

const getTargetStepValue = (targetFamily: TargetFamily) =>
  targetFamily === "PACE" ? "0.1" : "1";

const getDurationMinimumValue = (durationKind: WorkoutDurationKind) =>
  durationKind === "POWER_GREATER_THAN" ||
  durationKind === "POWER_LESS_THAN" ||
  durationKind === "CADENCE_GREATER_THAN" ||
  durationKind === "CADENCE_LESS_THAN"
    ? 0
    : 1;

const REPEAT_PICKER_OPTIONS = Array.from({ length: 1000 }, (_, n) => n + 1);
const POWER_PICKER_OPTIONS = Array.from({ length: 3001 }, (_, n) => n);
const formatPickerTime = (value: number, hours = true) => {
  const minutes = Math.floor(value / 60);
  const seconds = String(Number((value % 60).toFixed(6))).padStart(2, "0");
  return hours && minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
};

const DurationTimeInput = ({
  value,
  onChange,
  disabled,
  compact = false,
}: {
  value: number | undefined;
  onChange: (nextValue: number | undefined) => void;
  disabled?: boolean;
  compact?: boolean;
}) => {
  const mobile = useIsMobile();
  const t = useTranslations("PlanCreatePage");
  if (mobile)
    return (
      <StrengthPlanNumberField
        mobile
        cell
        triggerClassName="min-h-12 min-w-32 justify-between"
        label={t("fields.durationValue")}
        disabled={disabled}
        value={value}
        min={1}
        max={Number.MAX_SAFE_INTEGER}
        kind="durationSeconds"
        formatValue={(value) => formatPickerTime(value)}
        onChange={onChange}
      />
    );
  return (
    <WorkoutTimeField
      compact={compact}
      value={value}
      onChange={onChange}
      hours
      disabled={disabled}
      label={t("fields.durationValue")}
      className="bg-input-surface pc:bg-card hover:bg-muted pc:hover:bg-card/90"
    />
  );
};

function SortableShell({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return (
    <div
      ref={setNodeRef}
      className="w-full"
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.7 : 1,
        zIndex: isDragging ? 20 : undefined,
      }}
    >
      {typeof children === "function"
        ? null
        : React.isValidElement<{ dragHandleProps?: Record<string, unknown> }>(
              children,
            )
          ? React.cloneElement(children, {
              dragHandleProps: { ...attributes, ...listeners },
            })
          : children}
    </div>
  );
}

const TargetFields = React.memo(function TargetFields({
  label,
  sportType,
  systemUnit = "metric",
  excludeFamily,
  readOnly,
  compact = false,
  heartRateZones,
  powerZones,
  paceZones,
  target,
  t,
  onChange,
}: {
  label: string;
  sportType: BuilderSportType;
  systemUnit?: WorkoutSystemUnit;
  excludeFamily?: TargetFamily;
  readOnly?: boolean;
  compact?: boolean;
  heartRateZones: ZoneOption[];
  powerZones: ZoneOption[];
  paceZones: ZoneOption[];
  target: WorkoutTargetDraft;
  t: ReturnType<typeof useTranslations>;
  onChange: (next: WorkoutTargetDraft) => void;
}) {
  const mobile = useIsMobile();
  const compactControlStyle = compact ? WORKOUT_CONTROL_STYLE : undefined;
  const family = getTargetFamily(target);
  const source = family === "CADENCE" ? "BASE" : getTargetSource(target);
  const relation = source === "ZONE" ? "RANGE" : inferTargetRelation(target);
  const availableFamilies = React.useMemo(() => {
    const base = isSwimSport(sportType)
      ? (["NONE", "PACE"] as TargetFamily[])
      : TARGET_FAMILIES;
    return excludeFamily && excludeFamily !== "NONE"
      ? base.filter((item) => item !== excludeFamily)
      : base;
  }, [sportType, excludeFamily]);
  const zoneOptions =
    family === "HEART_RATE"
      ? heartRateZones
      : family === "POWER"
        ? powerZones
        : family === "PACE"
          ? paceZones
          : [];
  const rangeInvalid =
    relation === "RANGE" &&
    target.value.trim() !== "" &&
    target.valueHigh?.trim() !== "" &&
    Number(target.value) > Number(target.valueHigh);

  const getCustomUnit = (targetFamily: TargetFamily) => {
    if (targetFamily === "HEART_RATE") return "bpm";
    if (targetFamily === "POWER") return "W";
    if (targetFamily === "CADENCE") {
      return isRunSport(sportType) ? "spm" : "rpm";
    }
    if (targetFamily === "PACE") {
      return getDisplaySpeedUnitForSport(sportType, systemUnit);
    }
    return undefined;
  };

  const createTarget = (
    targetFamily: TargetFamily,
    targetSource: TargetSource = "BASE",
    zone?: ZoneOption,
  ): WorkoutTargetDraft => {
    if (targetFamily === "NONE" || targetFamily === "UNSUPPORTED") {
      return createEmptyTarget();
    }

    if (targetFamily === "CADENCE") {
      return {
        kind: "CADENCE",
        value: "",
        valueHigh: "",
        relation: "EQUAL",
        zoneIndex: "",
        zoneLabel: "",
        zoneSystem: "",
        zoneSource: "",
        unit: getCustomUnit("CADENCE"),
      };
    }

    if (targetSource === "ZONE") {
      return {
        kind:
          targetFamily === "HEART_RATE"
            ? "HEART_RATE_ZONE"
            : targetFamily === "POWER"
              ? "POWER_ZONE"
              : "SPEED",
        value: zone ? String(zone.low) : "",
        valueHigh: zone ? String(zone.high) : "",
        relation: "RANGE",
        zoneIndex: zone?.value ?? "",
        zoneLabel: zone?.label ?? "",
        zoneSystem: zone?.zoneSystem ?? "",
        zoneSource: zone?.zoneSource ?? "TRAININGLOAD",
        unit: zone?.unit ?? getCustomUnit(targetFamily),
      };
    }

    return {
      kind:
        targetFamily === "HEART_RATE"
          ? "HEART_RATE_CUSTOM"
          : targetFamily === "POWER"
            ? "POWER_CUSTOM"
            : "SPEED",
      value: "",
      valueHigh: "",
      relation: "EQUAL",
      zoneIndex: "",
      zoneLabel: "",
      zoneSystem: "",
      zoneSource: "",
      unit: getCustomUnit(targetFamily),
    };
  };

  const updateRelation = (nextRelation: WorkoutTargetRelation) => {
    const minimumValue = getTargetMinimumValue(family);
    const currentLowValue = sanitizeNumberTextWithMinimum(
      target.value || "",
      minimumValue,
    );
    const currentHighValue = sanitizeNumberTextWithMinimum(
      target.valueHigh || "",
      minimumValue,
    );
    const currentValue = sanitizeNumberTextWithMinimum(
      target.value || target.valueHigh || "",
      minimumValue,
    );

    if (nextRelation === "EQUAL") {
      onChange({
        ...target,
        value: currentValue,
        valueHigh: currentValue,
        relation: nextRelation,
        unit: target.unit || getCustomUnit(family),
      });
      return;
    }

    if (nextRelation === "GREATER_THAN") {
      onChange({
        ...target,
        value: currentValue,
        valueHigh: "",
        relation: nextRelation,
        unit: target.unit || getCustomUnit(family),
      });
      return;
    }

    if (nextRelation === "LESS_THAN") {
      onChange({
        ...target,
        value: "",
        valueHigh: currentValue,
        relation: nextRelation,
        unit: target.unit || getCustomUnit(family),
      });
      return;
    }

    onChange({
      ...target,
      value: currentLowValue || currentValue,
      valueHigh: currentHighValue || currentValue,
      relation: nextRelation,
      unit: target.unit || getCustomUnit(family),
    });
  };

  const updateCustomValue = (side: "low" | "high", value: string) => {
    const unit = target.unit || getCustomUnit(family);
    const sanitizedValue = sanitizeNumberTextWithMinimum(
      value,
      getTargetMinimumValue(family),
    );

    if (relation === "EQUAL") {
      onChange({
        ...target,
        value: sanitizedValue,
        valueHigh: sanitizedValue,
        relation,
        unit,
      });
      return;
    }

    if (relation === "GREATER_THAN") {
      onChange({
        ...target,
        value: sanitizedValue,
        valueHigh: "",
        relation,
        unit,
      });
      return;
    }

    if (relation === "LESS_THAN") {
      onChange({
        ...target,
        value: "",
        valueHigh: sanitizedValue,
        relation,
        unit,
      });
      return;
    }

    onChange({
      ...target,
      value: side === "low" ? sanitizedValue : target.value,
      valueHigh: side === "high" ? sanitizedValue : target.valueHigh || "",
      relation,
      unit,
    });
  };

  const renderNumericField = (
    side: "low" | "high",
    placeholder: string,
    unit: string,
  ) =>
    mobile ? (
      <StrengthPlanNumberField
        mobile
        cell
        triggerClassName="min-h-12 w-full justify-between"
        label={`${t("fields.targetValue")} · ${placeholder}`}
        optional
        min={getTargetMinimumValue(family)}
        step={Number(getTargetStepValue(family))}
        kind={Number(getTargetStepValue(family)) < 1 ? "weight" : "reps"}
        options={family === "POWER" ? POWER_PICKER_OPTIONS : undefined}
        unit={unit}
        value={
          (side === "low" ? target.value : target.valueHigh)?.trim()
            ? Number(side === "low" ? target.value : target.valueHigh)
            : undefined
        }
        onChange={(next) =>
          updateCustomValue(side, next == null ? "" : String(next))
        }
        disabled={readOnly}
      />
    ) : (
      <InputGroup style={compactControlStyle} className={TARGET_VALUE_FIELD_CLASS_NAME}>
        <InputGroupInput
          type="number"
          min={getTargetMinimumValue(family)}
          step={Number(getTargetStepValue(family))}
          value={side === "low" ? target.value : target.valueHigh || ""}
          onChange={(event) => updateCustomValue(side, event.target.value)}
          disabled={readOnly}
          placeholder={placeholder}
          aria-label={`${t("fields.targetValue")} · ${placeholder}`}
        />
      </InputGroup>
    );

  const renderPaceField = (side: "low" | "high", placeholder: string) => {
    const value = side === "low" ? target.value : target.valueHigh || "";
    const numericValue =
      Number.isFinite(Number(value)) && Number(value) > 0
        ? Number(value)
        : undefined;

    const displaySpeedUnit = getDisplaySpeedUnitForSport(sportType, systemUnit);
    const paceSuffix =
      displaySpeedUnit === "sec/100yd"
        ? "/100yd"
        : displaySpeedUnit === "sec/100m"
          ? "/100m"
          : displaySpeedUnit === "sec/mi"
            ? "/mi"
            : "/km";
    if (mobile && (isSwimSport(sportType) || isRunSport(sportType))) {
      return (
        <StrengthPlanNumberField
          mobile
          cell
          triggerClassName="min-h-12 w-full justify-between"
          label={`${t("fields.targetValue")} · ${placeholder}`}
          optional
          min={1}
          max={Number.MAX_SAFE_INTEGER}
          kind="seconds"
          unit={paceSuffix}
          formatValue={(value) => formatPickerTime(value, false)}
          value={numericValue}
          onChange={(next) =>
            updateCustomValue(side, next == null ? "" : String(next))
          }
          disabled={readOnly}
        />
      );
    }
    if (isSwimSport(sportType) || isRunSport(sportType)) {
      return (
        <WorkoutTimeField
          compact={compact}
          value={numericValue}
          onChange={(next) => updateCustomValue(side, next == null ? "" : String(next))}
          disabled={readOnly}
          label={`${t("fields.targetValue")} (min${paceSuffix}) · ${placeholder}`}
          className="bg-card pc:bg-input-surface hover:bg-muted"
        />
      );
    }

    return renderNumericField(side, placeholder, displaySpeedUnit);
  };

  const renderValueField = () => {
    if (family === "NONE") {
      return null;
    }

    if (family === "UNSUPPORTED") {
      return (
        <div className="flex h-10 items-center text-sm text-muted-foreground pc:h-8 pc:text-xs">
          {t("states.unsupportedTarget")}
        </div>
      );
    }

    if (source === "ZONE") {
      return (
        <div className="grid gap-2">
          <Select
            value={target.zoneIndex || ""}
            onValueChange={(value) => {
              const selected = zoneOptions.find(
                (option) => option.value === value,
              );
              if (!selected) return;
              onChange(createTarget(family, "ZONE", selected));
            }}
            disabled={readOnly || zoneOptions.length === 0}
          >
            <SelectTrigger
              size="sm"
              className={TARGET_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
              aria-label={t("fields.zonePlaceholder")}
            >
              <SelectValue
                placeholder={
                  zoneOptions.length > 0
                    ? t("fields.zonePlaceholder")
                    : t("states.noZones")
                }
              />
            </SelectTrigger>
            <SelectContent>
              {zoneOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }

    const placeholder =
      relation === "LESS_THAN"
        ? t("fields.toPlaceholder")
        : t("fields.targetValuePlaceholder");
    const unit = getCustomUnit(family) || "";
    const singleField =
      family === "PACE"
        ? renderPaceField(
            relation === "LESS_THAN" ? "high" : "low",
            placeholder,
          )
        : renderNumericField(
            relation === "LESS_THAN" ? "high" : "low",
            placeholder,
            unit,
          );

    return (
      <div className="grid gap-2">
        {relation === "RANGE" ? (
          <div className="grid grid-cols-2 gap-2 pc:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] pc:items-center">
            {family === "PACE"
              ? renderPaceField("low", t("fields.fromPlaceholder"))
              : renderNumericField("low", t("fields.fromPlaceholder"), unit)}
            <span aria-hidden="true" className="hidden text-muted-foreground pc:block">–</span>
            {family === "PACE"
              ? renderPaceField("high", t("fields.toPlaceholder"))
              : renderNumericField("high", t("fields.toPlaceholder"), unit)}
          </div>
        ) : (
          singleField
        )}
        {rangeInvalid ? (
          <div className="text-caption text-destructive">
            {t("states.invalidRange")}
          </div>
        ) : null}
      </div>
    );
  };

  const hasTargetDetails = family !== "NONE" && family !== "UNSUPPORTED";
  const stacksTargetValueOnMobile =
    family === "PACE" && source !== "ZONE" && relation === "RANGE";
  const valueColumnClassName = stacksTargetValueOnMobile
    ? "min-w-0 space-y-2 py-2 pc:space-y-1 pc:py-0"
    : TARGET_FIELD_ROW_CLASS_NAME;
  const displaySpeedUnit = getDisplaySpeedUnitForSport(sportType, systemUnit);
  const targetUnit = source === "ZONE" || !hasTargetDetails ? undefined
    : family === "PACE" && (isRunSport(sportType) || isSwimSport(sportType))
      ? displaySpeedUnit === "sec/100yd"
        ? "min/100yd"
        : displaySpeedUnit === "sec/100m"
          ? "min/100m"
          : displaySpeedUnit === "sec/mi"
            ? "min/mi"
            : "min/km"
      : getCustomUnit(family);
  const targetTypeWidth = getCompactSelectWidth([
    t("fields.targetType"),
    ...TARGET_FAMILIES.map((option) => t(`targetTypes.${option}`)),
  ]);
  const targetSourceWidth = getCompactSelectWidth([
    t("fields.targetSource"),
    t("targetSources.BASE"),
    t("targetSources.ZONE"),
  ]);
  const targetRelationWidth = getCompactSelectWidth([
    t("fields.targetRelation"),
    ...TARGET_RELATIONS.map((option) => t(`targetRelations.${option}`)),
  ]);
  const targetValueWidth =
    family === "NONE" || family === "UNSUPPORTED"
      ? TARGET_SINGLE_VALUE_COLUMN_WIDTH
      : source === "ZONE"
        ? clampWidth(
            getCompactSelectWidth([
              t("fields.zonePlaceholder"),
              t("states.noZones"),
              ...zoneOptions.map((option) => option.label),
            ]),
            180,
            320,
          )
        : relation === "RANGE"
          ? family === "PACE"
            ? TARGET_PACE_RANGE_VALUE_COLUMN_WIDTH
            : TARGET_RANGE_VALUE_COLUMN_WIDTH
          : family === "PACE"
            ? TARGET_PACE_VALUE_COLUMN_WIDTH
            : TARGET_SINGLE_VALUE_COLUMN_WIDTH;
  const unsupportedMessageWidth = clampWidth(
    getCompactSelectWidth([t("states.unsupportedTarget")]),
    180,
    320,
  );
  const targetLayoutStyle = {
    "--target-type-width": `${targetTypeWidth}px`,
    "--target-source-width": `${targetSourceWidth}px`,
    "--target-relation-width": `${targetRelationWidth}px`,
    "--target-value-width": `${family === "UNSUPPORTED" ? unsupportedMessageWidth : targetValueWidth}px`,
  } as React.CSSProperties;

  return (
    <div
      data-slot="workout-target-fields"
      className={cn("grid max-w-full gap-0 rounded-control bg-surface p-3 pc:gap-2 pc:bg-card", compact ? "pc:p-0" : "pc:p-3")}
    >
      <div className="text-body font-semibold text-foreground pc:text-caption pc:font-medium pc:text-muted-foreground">
        {label}
      </div>
      <div className="max-w-full pc:-mx-1 pc:overflow-x-auto pc:overscroll-x-contain pc:px-1 pc:pb-1 pc:[-webkit-overflow-scrolling:touch]">
        <div
          className="grid w-full grid-cols-1 gap-0 pc:flex pc:flex-wrap pc:items-start pc:gap-2"
          style={targetLayoutStyle}
        >
          <div className={cn(TARGET_FIELD_ROW_CLASS_NAME, "min-w-0 pc:w-[var(--target-type-width)]")}>
            <div className={TARGET_FIELD_LABEL_CLASS_NAME}>
              {t("fields.targetType")}
            </div>
            <Select
              value={family}
              onValueChange={(value: TargetFamily) =>
                onChange(createTarget(value, "BASE"))
              }
              disabled={readOnly}
            >
              <SelectTrigger
                size="sm"
                className={TARGET_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
                aria-label={t("fields.targetType")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {availableFamilies.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option === "CADENCE"
                      ? t(
                          isRunSport(sportType)
                            ? "targets.RUN_CADENCE"
                            : "targets.CYCLING_CADENCE",
                        )
                      : t(`targetTypes.${option}`)}
                  </SelectItem>
                ))}
                {family === "UNSUPPORTED" ? (
                  <SelectItem value="UNSUPPORTED" disabled>
                    {t("targetTypes.UNSUPPORTED")}
                  </SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>

          {hasTargetDetails && family !== "CADENCE" ? (
            <div className={cn(TARGET_FIELD_ROW_CLASS_NAME, "min-w-0 pc:w-[var(--target-source-width)]")}>
              <div className={TARGET_FIELD_LABEL_CLASS_NAME}>
                {t("fields.targetSource")}
              </div>
              <Select
                value={source}
                onValueChange={(value: TargetSource) => {
                  const firstZone = zoneOptions[0];
                  onChange(
                    value === "ZONE"
                      ? createTarget(family, "ZONE", firstZone)
                      : createTarget(family, "BASE"),
                  );
                }}
                disabled={readOnly}
              >
                <SelectTrigger
                  size="sm"
                  className={TARGET_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
                  aria-label={t("fields.targetSource")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BASE">
                    {t("targetSources.BASE")}
                  </SelectItem>
                  <SelectItem value="ZONE">
                    {t("targetSources.ZONE")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {hasTargetDetails ? (
            <div className={cn(TARGET_FIELD_ROW_CLASS_NAME, "min-w-0 pc:w-[var(--target-relation-width)]")}>
              <div className={TARGET_FIELD_LABEL_CLASS_NAME}>
                {t("fields.targetRelation")}
              </div>
              <Select
                value={relation}
                onValueChange={(value: WorkoutTargetRelation) =>
                  updateRelation(value)
                }
                disabled={readOnly || source === "ZONE"}
              >
                <SelectTrigger
                  size="sm"
                  className={TARGET_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
                  aria-label={t("fields.targetRelation")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TARGET_RELATIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {t(`targetRelations.${option}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {family !== "NONE" ? (
            <div className={cn(valueColumnClassName, "max-w-full pc:w-[var(--target-value-width)]")}>
              {hasTargetDetails ? (
                <div
                  className={cn(
                    TARGET_FIELD_LABEL_CLASS_NAME,
                    stacksTargetValueOnMobile &&
                      "text-caption text-muted-foreground",
                  )}
                >
                  {source === "ZONE"
                    ? t("fields.zonePlaceholder")
                    : t("fields.targetValue")}
                  {!mobile && targetUnit ? <span className="ml-1 font-normal">({targetUnit})</span> : null}
                </div>
              ) : null}
              {renderValueField()}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const StepCard = React.memo(function StepCard({
  dragHandleProps,
  mobileTitle,
  module,
  onChange,
  onRemove,
  readOnly,
  compact = false,
  sportType,
  systemUnit = "metric",
  poolLength,
  poolLengthUnit = "METER",
  heartRateZones,
  powerZones,
  paceZones,
}: {
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement>;
  mobileTitle?: string;
  module: WorkoutStepModule;
  onChange: (moduleId: string, next: WorkoutStepModule) => void;
  onRemove: (moduleId: string) => void;
  readOnly?: boolean;
  compact?: boolean;
  sportType: BuilderSportType;
  systemUnit?: WorkoutSystemUnit;
  poolLength?: number | null;
  poolLengthUnit?: "METER" | "YARD";
  heartRateZones: ZoneOption[];
  powerZones: ZoneOption[];
  paceZones: ZoneOption[];
}) {
  const compactControlStyle = compact ? WORKOUT_CONTROL_STYLE : undefined;

  const pageT = useTranslations("PlanCreatePage");
  const tDrag = useTranslations("ActivityDetail.bestIntervals");
  const tEditorButtons = useTranslations("WorkoutEditor.buttons");
  const mobile = useIsMobile();
  const [mobileExpanded, setMobileExpanded] = React.useState(false);

  const durationOptions = getDurationOptionsForSport(sportType);
  const showTargetFields = !isThresholdDurationKind(module.durationKind);
  const emitChange = React.useCallback(
    (next: WorkoutStepModule) => onChange(module.id, next),
    [module.id, onChange],
  );
  const distanceDisplayUnit = getDistanceDisplayUnitForSport(
    sportType,
    systemUnit,
  );
  const toDisplayDistance = (storedKm: number) =>
    convertCanonicalKmToDisplayDistance(storedKm, sportType, systemUnit);
  const fromDisplayDistance = (displayVal: number) =>
    convertDisplayDistanceToCanonicalKm(displayVal, sportType, systemUnit);
  const swimPoolDistanceMismatch =
    isSwimSport(sportType) &&
    module.stepType !== "REST" &&
    module.stepType !== "RECOVERY" &&
    module.durationKind === "DISTANCE" &&
    Boolean(poolLength) &&
    !isSwimDistanceMultipleOfPool(
      module.duration,
      poolLength,
      poolLengthUnit,
    );

  const mobileDuration =
    module.durationKind === "TIME"
      ? `${Math.max(1, Math.round(module.duration / 60))} min`
      : module.durationKind === "DISTANCE"
        ? `${toDisplayDistance(module.duration)} ${distanceDisplayUnit}`
        : module.durationKind === "OPEN"
          ? pageT(`durationKinds.${module.durationKind}`)
          : String(module.duration);

  const durationUnit = module.durationKind === "TIME" ? "h:mm:ss"
    : module.durationKind === "DISTANCE" ? distanceDisplayUnit
      : module.durationKind === "CALORIES" ? "kJ"
        : module.durationKind.startsWith("POWER") ? "W"
          : module.durationKind.startsWith("CADENCE") ? "rpm"
            : module.durationKind.startsWith("HR_") ? "bpm" : undefined;
  const renderDurationField = () => {
    if (module.durationKind === "TIME") {
      return (
        <DurationTimeInput
          compact={compact}
          value={module.duration > 0 ? module.duration : undefined}
          onChange={(nextValue) =>
            emitChange({
              ...module,
              duration: nextValue && nextValue > 0 ? nextValue : 60,
            })
          }
          disabled={readOnly}
          aria-label={pageT("fields.durationValue")}
        />
      );
    }

    if (mobile && module.durationKind !== "OPEN") {
      const distance = module.durationKind === "DISTANCE";
      const unit = distance
        ? distanceDisplayUnit
        : module.durationKind === "CALORIES"
          ? "kJ"
          : module.durationKind.startsWith("POWER")
            ? "W"
            : module.durationKind.startsWith("CADENCE")
              ? "rpm"
              : "bpm";
      const displayVal = distance
        ? toDisplayDistance(module.duration)
        : module.duration;
      return (
        <StrengthPlanNumberField
          mobile
          cell
          triggerClassName="min-h-12 min-w-32 justify-between"
          label={pageT("fields.durationValue")}
          max={Number.MAX_SAFE_INTEGER}
          kind={distance ? "distance" : "reps"}
          options={
            module.durationKind.startsWith("POWER") ||
            module.durationKind === "CALORIES"
              ? POWER_PICKER_OPTIONS
              : undefined
          }
          unit={unit}
          value={
            distance && isSwimSport(sportType)
              ? displayVal / 1000
              : displayVal
          }
          min={distance ? 0.001 : getDurationMinimumValue(module.durationKind)}
          formatValue={
            distance && isSwimSport(sportType)
              ? (value) => String(Number((value * 1000).toFixed(6)))
              : undefined
          }
          disabled={readOnly}
          onChange={(next) =>
            emitChange({
              ...module,
              duration:
                next == null
                  ? getDurationMinimumValue(module.durationKind)
                  : distance
                    ? fromDisplayDistance(
                        isSwimSport(sportType) ? next * 1000 : next,
                      )
                    : next,
            })
          }
        />
      );
    }
    if (module.durationKind === "DISTANCE") {
      const displayMin = isSwimSport(sportType) ? 1 : 0.01;
      return (
        <InputGroup style={compact ? { ...compactControlStyle, width: 88 } : undefined} className={DURATION_VALUE_FIELD_CLASS_NAME}>
          <InputGroupInput
            type="number"
            min={displayMin}
            step={isSwimSport(sportType) ? 1 : 0.1}
            value={toDisplayDistance(module.duration)}
            onChange={(event) => {
              const raw = parseNumberWithMinimum(
                event.target.value,
                displayMin,
              );
              emitChange({
                ...module,
                duration: fromDisplayDistance(raw),
              });
            }}
            disabled={readOnly}
            aria-label={pageT("fields.durationValue")}
          />
        </InputGroup>
      );
    }

    if (module.durationKind === "CALORIES") {
      const minimumValue = getDurationMinimumValue(module.durationKind);
      return (
        <InputGroup style={compact ? { ...compactControlStyle, width: 88 } : undefined} className={DURATION_VALUE_FIELD_CLASS_NAME}>
          <InputGroupInput
            type="number"
            min={minimumValue}
            step={1}
            value={module.duration}
            onChange={(event) =>
              emitChange({
                ...module,
                duration: parseNumberWithMinimum(
                  event.target.value,
                  minimumValue,
                ),
              })
            }
            disabled={readOnly}
            aria-label={pageT("fields.durationValue")}
          />
        </InputGroup>
      );
    }

    if (module.durationKind === "OPEN") {
      return (
        <InputGroup style={compact ? { ...compactControlStyle, width: 88 } : undefined} className={DURATION_VALUE_FIELD_CLASS_NAME}>
          <InputGroupInput value="-" disabled />
        </InputGroup>
      );
    }

    const minimumValue = getDurationMinimumValue(module.durationKind);

    return (
      <InputGroup style={compact ? { ...compactControlStyle, width: 88 } : undefined} className={DURATION_VALUE_FIELD_CLASS_NAME}>
        <InputGroupInput
          type="number"
          min={minimumValue}
          step={1}
          value={module.duration}
          onChange={(event) =>
            emitChange({
              ...module,
              duration: parseNumberWithMinimum(
                event.target.value,
                minimumValue,
              ),
            })
          }
          disabled={readOnly}
          aria-label={pageT("fields.durationValue")}
        />
      </InputGroup>
    );
  };

  return (
    <div data-slot="workout-builder-step"
      className={cn("overflow-hidden rounded-card bg-card shadow-card pc:overflow-visible pc:bg-surface pc:shadow-none", compact ? "pc:p-2" : "pc:p-3")}>
      <div className="flex min-h-[60px] items-center px-3 pc:hidden">
        <button
          type="button"
          data-testid={`mobile-workout-step-${module.id}`}
          aria-expanded={mobileExpanded}
          onClick={() => setMobileExpanded((current) => !current)}
          className="flex min-w-0 flex-1 items-center text-left"
        >
          <span className="mr-3 grid size-9 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-text">
            <MobileStepTypeIcon stepType={module.stepType} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium">
              {mobileTitle ?? pageT("cards.step")}
            </span>
            <span className="mt-1 block truncate text-caption text-muted-foreground">
              {pageT(`stepTypes.${module.stepType}`)} · {mobileDuration}
            </span>
          </span>
          {mobileExpanded ? (
            <HugeIcon icon={ArrowDown01Icon} className="ml-2 size-4 shrink-0 text-muted-foreground" />
          ) : (
            <HugeIcon icon={ArrowRight01Icon} className="ml-2 size-4 shrink-0 text-muted-foreground" />
          )}
        </button>
        <Button
          type="button"
          size="icon-touch"
          variant="ghost"
          className="ml-1 shrink-0 rounded-full text-destructive"
          onClick={() => onRemove(module.id)}
          disabled={readOnly}
          aria-label={tEditorButtons("delete")}
        >
          <HugeIcon icon={Delete02Icon} className="size-[17px]" aria-hidden="true" />
        </Button>
      </div>

      <div data-slot="workout-module-heading" className="mb-3 hidden items-start justify-between gap-3 pc:flex">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={tDrag("dragColumn", { column: pageT("cards.step") })}
            className="grid size-7 touch-none cursor-grab select-none place-items-center rounded-control text-muted-foreground transition hover:bg-muted hover:text-foreground active:cursor-grabbing"
            {...dragHandleProps}
          >
            <HugeIcon icon={DragDropVerticalIcon} className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="text-body font-medium">{pageT("cards.step")}</div>
        </div>
        <Button
          type="button"
          size="icon-compact"
          variant="ghost"
          className="text-muted-foreground hover:text-destructive"
          onClick={() => onRemove(module.id)}
          disabled={readOnly}
          aria-label={tEditorButtons("delete")}
        >
          <HugeIcon icon={Delete02Icon} className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <div
        className={cn(
          "gap-3 px-3 pb-3 pt-2 pc:grid pc:px-0 pc:pb-0 pc:pt-0",
          compact && "pc:gap-2",
          mobileExpanded ? "grid" : "hidden",
        )}
      >
        <div data-slot="workout-step-parameters"
          style={compact ? { display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px 20px" } : undefined}
          className="grid gap-0 pc:grid-cols-[112px_128px_minmax(0,1fr)] pc:gap-3">
          <div className={BUILDER_FIELD_ROW_CLASS_NAME}
            style={compact ? { display: "flex", alignItems: "center", gap: 6, margin: 0 } : undefined}>
            <div className={BUILDER_FIELD_LABEL_CLASS_NAME}
              style={compact ? { flex: "none", whiteSpace: "nowrap", marginBlock: 0 } : undefined}>
              {pageT("fields.stepType")}
            </div>
            <Select
              value={module.stepType}
              onValueChange={(value: WorkoutModuleStepType) =>
                emitChange({ ...module, stepType: value })
              }
              disabled={readOnly}
            >
              <SelectTrigger
                size="sm"
                className={BUILDER_SELECT_TRIGGER_CLASS_NAME}
                style={compact ? { ...compactControlStyle, width: "auto" } : undefined}
                aria-label={pageT("fields.stepType")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STEP_TYPE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {pageT(`stepTypes.${option}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className={BUILDER_FIELD_ROW_CLASS_NAME}
            style={compact ? { display: "flex", alignItems: "center", gap: 6, margin: 0 } : undefined}>
            <div className={BUILDER_FIELD_LABEL_CLASS_NAME}
              style={compact ? { flex: "none", whiteSpace: "nowrap", marginBlock: 0 } : undefined}>
              {pageT("fields.durationType")}
            </div>
            <Select
              value={module.durationKind}
              onValueChange={(value: WorkoutDurationKind) => {
                const thresholdKind = isThresholdDurationKind(value);
                emitChange({
                  ...module,
                  durationKind: value,
                  primaryTarget: thresholdKind
                    ? createEmptyTarget()
                    : module.primaryTarget,
                  secondaryTarget: thresholdKind
                    ? createEmptyTarget()
                    : module.secondaryTarget,
                });
              }}
              disabled={readOnly}
            >
              <SelectTrigger
                size="sm"
                className={BUILDER_SELECT_TRIGGER_CLASS_NAME}
                style={compact ? { ...compactControlStyle, width: "auto" } : undefined}
                aria-label={pageT("fields.durationType")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {durationOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {getDurationOptionLabel(option, pageT)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className={BUILDER_FIELD_ROW_CLASS_NAME}
            style={compact ? { display: "flex", alignItems: "center", gap: 6, margin: 0 } : undefined}>
            <div className={BUILDER_FIELD_LABEL_CLASS_NAME}
              style={compact ? { flex: "none", whiteSpace: "nowrap", marginBlock: 0 } : undefined}>
              {pageT("fields.durationValue")}
              {!mobile && durationUnit ? <span className="ml-1 font-normal">({durationUnit})</span> : null}
            </div>
            {renderDurationField()}
          </div>
        </div>

        {isSwimSport(sportType) ? (
          <div className="grid gap-0 pc:grid-cols-3 pc:gap-3">
            <div className={BUILDER_FIELD_ROW_CLASS_NAME}>
              <div className={BUILDER_FIELD_LABEL_CLASS_NAME}>
                {pageT("fields.swimStroke")}
              </div>
              <Select
                value={module.swimStroke || ""}
                onValueChange={(value: SwimStrokeKind) =>
                  emitChange({ ...module, swimStroke: value })
                }
                disabled={readOnly}
              >
                <SelectTrigger
                  size="sm"
                  className={BUILDER_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
                  aria-label={pageT("fields.swimStroke")}
                >
                  <SelectValue
                    placeholder={pageT("fields.selectPlaceholder")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {SWIM_STROKE_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {pageT(`swim.stroke.${option}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={BUILDER_FIELD_ROW_CLASS_NAME}>
              <div className={BUILDER_FIELD_LABEL_CLASS_NAME}>
                {pageT("fields.swimTrainingType")}
              </div>
              <Select
                value={module.swimTrainingType || ""}
                onValueChange={(value: SwimTrainingType) =>
                  emitChange({ ...module, swimTrainingType: value })
                }
                disabled={readOnly}
              >
                <SelectTrigger
                  size="sm"
                  className={BUILDER_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
                  aria-label={pageT("fields.swimTrainingType")}
                >
                  <SelectValue
                    placeholder={pageT("fields.selectPlaceholder")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {SWIM_TRAINING_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {pageT(`swim.trainingType.${option}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={BUILDER_FIELD_ROW_CLASS_NAME}>
              <div className={BUILDER_FIELD_LABEL_CLASS_NAME}>
                {pageT("fields.swimEquipment")}
              </div>
              <Select
                value={module.swimEquipment || ""}
                onValueChange={(value: SwimEquipmentType) =>
                  emitChange({ ...module, swimEquipment: value })
                }
                disabled={readOnly}
              >
                <SelectTrigger
                  size="sm"
                  className={BUILDER_SELECT_TRIGGER_CLASS_NAME}
                style={compactControlStyle}
                  aria-label={pageT("fields.swimEquipment")}
                >
                  <SelectValue
                    placeholder={pageT("fields.selectPlaceholder")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {SWIM_EQUIPMENT_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {pageT(`swim.equipment.${option}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : null}

        {swimPoolDistanceMismatch && poolLength ? (
          <div role="alert" className="text-caption text-destructive">
            {pageT("swim.poolMultipleWarning", {
              poolLength,
              unit: poolLengthUnit === "YARD" ? "yd" : "m",
            })}
          </div>
        ) : null}

        {showTargetFields && isSwimSport(sportType) ? (
          <TargetFields
            compact={compact}
            label={pageT("fields.swimIntensityTarget")}
            sportType={sportType}
            systemUnit={systemUnit}
            readOnly={readOnly}
            target={module.primaryTarget}
            t={pageT}
            heartRateZones={heartRateZones}
            powerZones={powerZones}
            paceZones={paceZones}
            onChange={(next) => emitChange({ ...module, primaryTarget: next })}
          />
        ) : showTargetFields ? (
          <div className="space-y-2">
            <TargetFields
              compact={compact}
              label={pageT("fields.primaryTarget")}
              sportType={sportType}
              systemUnit={systemUnit}
              readOnly={readOnly}
              target={module.primaryTarget}
              t={pageT}
              heartRateZones={heartRateZones}
              powerZones={powerZones}
              paceZones={paceZones}
              onChange={(next) =>
                emitChange({
                  ...module,
                  primaryTarget: next,
                  secondaryTarget:
                    next.kind === "NONE" ||
                    getTargetFamily(next) === getTargetFamily(module.secondaryTarget)
                      ? createEmptyTarget()
                      : module.secondaryTarget,
                })
              }
            />
            {isCyclingSport(sportType) && module.primaryTarget.kind !== "NONE" ? (
              <TargetFields
                compact={compact}
                label={pageT("fields.secondaryTarget")}
                sportType={sportType}
                systemUnit={systemUnit}
                excludeFamily={getTargetFamily(module.primaryTarget)}
                readOnly={readOnly}
                target={module.secondaryTarget}
                t={pageT}
                heartRateZones={heartRateZones}
                powerZones={powerZones}
                paceZones={paceZones}
                onChange={(next) =>
                  emitChange({ ...module, secondaryTarget: next })
                }
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});

const RepeatCard = React.memo(function RepeatCard({
  dragHandleProps,
  mobileTitle,
  module,
  onChange,
  onRemove,
  readOnly,
  compact = false,
  sportType,
  systemUnit = "metric",
  poolLength,
  poolLengthUnit = "METER",
  heartRateZones,
  powerZones,
  paceZones,
}: {
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement>;
  mobileTitle?: string;
  module: WorkoutRepeatModule;
  onChange: (moduleId: string, next: WorkoutRepeatModule) => void;
  onRemove: (moduleId: string) => void;
  readOnly?: boolean;
  compact?: boolean;
  sportType: BuilderSportType;
  systemUnit?: WorkoutSystemUnit;
  poolLength?: number | null;
  poolLengthUnit?: "METER" | "YARD";
  heartRateZones: ZoneOption[];
  powerZones: ZoneOption[];
  paceZones: ZoneOption[];
}) {
  const compactControlStyle = compact ? WORKOUT_CONTROL_STYLE : undefined;

  const t = useTranslations("PlanCreatePage");
  const tMobile = useTranslations("WorkoutEditor.mobile");
  const tDrag = useTranslations("ActivityDetail.bestIntervals");
  const tEditorButtons = useTranslations("WorkoutEditor.buttons");
  const mobile = useIsMobile();
  const [mobileExpanded, setMobileExpanded] = React.useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const emitChange = React.useCallback(
    (next: WorkoutRepeatModule) => onChange(module.id, next),
    [module.id, onChange],
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = module.steps.findIndex((step) => step.id === active.id);
    const nextIndex = module.steps.findIndex((step) => step.id === over.id);
    if (oldIndex < 0 || nextIndex < 0) return;
    emitChange({
      ...module,
      steps: arrayMove(module.steps, oldIndex, nextIndex),
    });
  };

  const updateStep = React.useCallback(
    (stepId: string, next: WorkoutStepModule) => {
      emitChange({
        ...module,
        steps: module.steps.map((item) => (item.id === stepId ? next : item)),
      });
    },
    [emitChange, module],
  );

  const removeStep = React.useCallback(
    (stepId: string) => {
      emitChange({
        ...module,
        steps:
          module.steps.length > 1
            ? module.steps.filter((item) => item.id !== stepId)
            : [createStepModule("WORK")],
      });
    },
    [emitChange, module],
  );

  return (
    <div data-slot="workout-builder-repeat"
      className={cn("overflow-hidden rounded-card bg-card shadow-card pc:overflow-visible pc:bg-surface pc:shadow-none", compact ? "pc:p-2" : "pc:p-3")}>
      <div className="flex min-h-[60px] items-center px-3 pc:hidden">
        <button
          type="button"
          data-testid={`mobile-workout-repeat-${module.id}`}
          aria-expanded={mobileExpanded}
          onClick={() => setMobileExpanded((current) => !current)}
          className="flex min-w-0 flex-1 items-center text-left"
        >
          <span className="mr-3 grid size-9 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-text">
            <HugeIcon icon={RepeatIcon} className="size-[17px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium">
              {mobileTitle ?? t("cards.repeat")}
            </span>
            <span className="mt-1 block truncate text-caption text-muted-foreground">
              {tMobile("repeatSummary", {
                count: module.count,
                steps: module.steps.length,
              })}
            </span>
          </span>
          {mobileExpanded ? (
            <HugeIcon icon={ArrowDown01Icon} className="ml-2 size-4 shrink-0 text-muted-foreground" />
          ) : (
            <HugeIcon icon={ArrowRight01Icon} className="ml-2 size-4 shrink-0 text-muted-foreground" />
          )}
        </button>
        <Button
          type="button"
          size="icon-touch"
          variant="ghost"
          className="ml-1 shrink-0 rounded-full text-destructive"
          onClick={() => onRemove(module.id)}
          disabled={readOnly}
          aria-label={tEditorButtons("delete")}
        >
          <HugeIcon icon={Delete02Icon} className="size-[17px]" aria-hidden="true" />
        </Button>
      </div>

      <div data-slot="workout-module-heading" className="mb-3 hidden items-start justify-between gap-3 pc:flex">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={tDrag("dragColumn", { column: t("cards.repeat") })}
            className="grid size-7 touch-none cursor-grab select-none place-items-center rounded-control text-muted-foreground transition hover:bg-muted hover:text-foreground active:cursor-grabbing"
            {...dragHandleProps}
          >
            <HugeIcon icon={DragDropVerticalIcon} className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="text-body font-medium">{t("cards.repeat")}</div>
        </div>
        <Button
          type="button"
          size="icon-compact"
          variant="ghost"
          className="text-muted-foreground hover:text-destructive"
          onClick={() => onRemove(module.id)}
          disabled={readOnly}
          aria-label={tEditorButtons("delete")}
        >
          <HugeIcon icon={Delete02Icon} className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <div
        data-slot="workout-repeat-content"
        className={cn(
          "px-3 pb-3 pt-2 pc:block pc:px-0 pc:pb-0 pc:pt-0",
          mobileExpanded ? "block" : "hidden",
        )}
      >
        <div data-slot="workout-repeat-controls" className="mb-3 flex flex-wrap items-center gap-3">
          <div className="text-base text-foreground pc:text-caption pc:font-medium pc:text-muted-foreground">
            {t("fields.repeatCount")}
          </div>
          {module.until ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-slot="workout-repeat-until"
                className="inline-flex h-9 items-center rounded-control bg-muted px-3 font-mono text-caption text-foreground"
              >
                {formatRepeatUntilCondition(module.until)}
              </span>
              {!readOnly ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-slot="workout-repeat-switch-fixed"
                  onClick={() =>
                    emitChange(setRepeatFixedCount(module, module.count || 1))
                  }
                >
                  {t("fields.repeatCount")}
                </Button>
              ) : null}
            </div>
          ) : mobile ? (
            <StrengthPlanNumberField
              mobile
              cell
              triggerClassName="min-h-12 min-w-20 justify-between"
              label={t("fields.repeatCount")}
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              options={REPEAT_PICKER_OPTIONS}
              value={module.count}
              disabled={readOnly}
              onChange={(count) =>
                emitChange(setRepeatFixedCount(module, count ?? 1))
              }
            />
          ) : (
            <Input
              style={compactControlStyle}
              type="number"
              min={1}
              value={module.count}
              onChange={(event) =>
                emitChange(
                  setRepeatFixedCount(
                    module,
                    Math.max(1, Number(event.target.value) || 1),
                  ),
                )
              }
              disabled={readOnly}
              className="h-10 w-20 rounded-control bg-input-surface text-base tabular-nums shadow-none focus-visible:ring-2 focus-visible:ring-ring pc:h-9 pc:bg-card pc:text-body"
            />
          )}
          <Button
            type="button"
            size="touch-compact"
            variant={compact ? "secondary" : "outline"}
            data-slot="workout-builder-add"
            className={compact ? "bg-card text-foreground hover:bg-surface-pressed" : "bg-secondary text-secondary-foreground hover:bg-muted"}
            onClick={() =>
              emitChange({
                ...module,
                steps: [...module.steps, createStepModule("WORK")],
              })
            }
            disabled={readOnly}
          >
            <HugeIcon icon={Add01Icon} className="mr-1 h-3.5 w-3.5" />
            {t("buttons.addStep")}
          </Button>
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={module.steps.map((step) => step.id)}
            strategy={verticalListSortingStrategy}
          >
            <div data-slot="workout-repeat-steps" className="space-y-3 rounded-control bg-surface p-2 pc:rounded-none pc:bg-transparent pc:p-0">
              {module.steps.map((step, stepIndex) => (
                <SortableShell key={step.id} id={step.id}>
                  <StepCard
                    compact={compact}
                    mobileTitle={tMobile("stepLabel", {
                      number: stepIndex + 1,
                    })}
                    module={step}
                    readOnly={readOnly}
                    sportType={sportType}
                    systemUnit={systemUnit}
                    poolLength={poolLength}
                    poolLengthUnit={poolLengthUnit}
                    heartRateZones={heartRateZones}
                    powerZones={powerZones}
                    paceZones={paceZones}
                    onChange={updateStep}
                    onRemove={removeStep}
                  />
                </SortableShell>
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
});

const SWIM_POOL_WHEEL_OPTIONS = Array.from({ length: 91 }, (_, index) => 10 + index);

function MobileWorkoutSwimPoolControl({
  length,
  unit,
  readOnly,
  label,
  customLabel,
  unitLabel,
  onChange,
}: {
  length: number;
  unit: SwimPoolLengthUnit;
  readOnly: boolean;
  label: string;
  customLabel: string;
  unitLabel: string;
  onChange: (next: { poolLength: number; poolLengthUnit: SwimPoolLengthUnit }) => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const [trigger, setTrigger] = React.useState<HTMLButtonElement | null>(null);
  const [draftLength, setDraftLength] = React.useState(String(length));
  const [draftUnit, setDraftUnit] = React.useState<SwimPoolLengthUnit>(unit);
  const [manual, setManual] = React.useState(false);

  const openPicker = (button: HTMLButtonElement) => {
    setDraftLength(String(length));
    setDraftUnit(unit);
    setManual(!Number.isInteger(length) || length < 10 || length > 100);
    setTrigger(button);
  };

  const parsed = parseSwimPoolLength(draftLength);
  const wheelValue =
    parsed !== null && Number.isInteger(parsed) && parsed >= 10 && parsed <= 100
      ? parsed
      : Math.max(10, Math.min(100, Math.round(parsed ?? length)));
  const unitSuffix = draftUnit === "YARD" ? "yd" : "m";

  return (
    <>
      <div
        data-slot="swim-pool-length-mobile"
        className="flex pc:hidden"
      >
        <button
          type="button"
          disabled={readOnly}
          aria-haspopup="dialog"
          onClick={(event) => openPicker(event.currentTarget)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-control bg-surface px-4 py-2 text-left active:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-mobile-subtitle font-medium text-foreground">
            {label}
          </span>
          <span className="inline-flex items-center gap-2 text-mobile-body font-medium tabular-nums text-muted-foreground">
            <span>{formatSwimPoolShortLabel(length, unit)}</span>
            <HugeIcon icon={ArrowRight01Icon} className="size-4 text-muted-foreground" aria-hidden="true" />
          </span>
        </button>
      </div>

      {trigger ? (
        <MobileFieldSheet
          title={label}
          trigger={trigger}
          pending={false}
          valid={parsed !== null}
          onCancel={() => setTrigger(null)}
          onSave={() => {
            if (parsed === null) return;
            onChange({ poolLength: parsed, poolLengthUnit: draftUnit });
            setTrigger(null);
          }}
        >
          <div className="grid grid-cols-3 gap-2">
            {SWIM_POOL_PRESETS.map((preset) => {
              const active = parsed === preset.length && draftUnit === preset.unit;
              return (
                <button
                  key={preset.label}
                  type="button"
                  data-tap-feedback="false"
                  aria-pressed={active}
                  onClick={() => {
                    setDraftLength(String(preset.length));
                    setDraftUnit(preset.unit);
                    setManual(false);
                  }}
                  className={cn(
                    "min-h-11 rounded-control text-mobile-body font-medium tabular-nums transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground active:bg-muted",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <MobileSegmentedControl<SwimPoolLengthUnit>
            label={unitLabel}
            value={draftUnit}
            onChange={setDraftUnit}
            options={[
              { value: "METER", label: "m" },
              { value: "YARD", label: "yd" },
            ]}
          />
          <div className="space-y-2 rounded-surface bg-card px-3 py-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-mobile-body font-semibold tabular-nums text-foreground">
                {parsed !== null ? formatSwimPoolShortLabel(parsed, draftUnit) : "—"}
              </span>
              <button
                type="button"
                onClick={() => setManual((current) => !current)}
                className="min-h-11 rounded-control px-3 text-mobile-control font-medium text-foreground active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {manual ? (zh ? "使用滚轮" : "Use wheel") : (zh ? "自定义输入" : "Custom input")}
              </button>
            </div>
            {manual ? (
              <div className="flex items-center gap-2 rounded-control bg-muted px-3">
                <input
                  aria-label={customLabel}
                  aria-invalid={parsed === null}
                  type="number"
                  inputMode="decimal"
                  min={SWIM_POOL_LENGTH_MIN}
                  max={SWIM_POOL_LENGTH_MAX}
                  step="any"
                  value={draftLength}
                  onChange={(event) => setDraftLength(event.target.value)}
                  className="h-12 min-w-0 flex-1 bg-transparent text-base tabular-nums text-foreground focus-visible:outline-none"
                />
                <span className="text-mobile-body text-muted-foreground">{unitSuffix}</span>
              </div>
            ) : (
              <WheelColumn
                label={customLabel}
                value={wheelValue}
                options={SWIM_POOL_WHEEL_OPTIONS}
                format={(v) => `${v}${unitSuffix}`}
                onChange={(next) => setDraftLength(String(next))}
              />
            )}
          </div>
        </MobileFieldSheet>
      ) : null}
    </>
  );
}

export function StructuredWorkoutBuilder({
  sportType,
  value,
  onChange,
  readOnly = false,
  bottomInset = 0,
  compact = false,
  poolLength,
  poolLengthUnit,
  onPoolLengthChange,
}: StructuredWorkoutBuilderProps) {
  const t = useTranslations("PlanCreatePage");
  const tMobile = useTranslations("WorkoutEditor.mobile");
  const systemUnit = useStore((state) => state.systemUnit);
  const userSwimPoolLength = useStore((state) => state.swimPoolLength);
  const userSwimPoolLengthUnit = useStore((state) => state.swimPoolLengthUnit);
  const defaultSwimPool = React.useMemo(
    () =>
      resolveUserDefaultSwimPool({
        swimPoolLength: userSwimPoolLength,
        swimPoolLengthUnit: userSwimPoolLengthUnit,
        unitSystem: systemUnit,
      }),
    [systemUnit, userSwimPoolLength, userSwimPoolLengthUnit],
  );
  const resolvedPoolUnit: "METER" | "YARD" =
    poolLengthUnit === "YARD" || poolLengthUnit === "METER"
      ? poolLengthUnit
      : defaultSwimPool.poolLengthUnit;
  const resolvedPoolLength =
    typeof poolLength === "number" && Number.isFinite(poolLength) && poolLength > 0
      ? poolLength
      : defaultSwimPool.poolLength;
  const expandedStepCount = React.useMemo(
    () => countExpandedWorkoutSteps(value),
    [value],
  );
  const stepLimitExceeded = expandedStepCount > GARMIN_MAX_STEPS;
  const {
    sensors,
    heartRateZones,
    powerZones,
    paceZones,
    handleDragEnd,
    addStep,
    addRepeat,
    updateModule,
    removeModule,
  } = useStructuredWorkoutBuilderModel({
    sportType,
    value,
    onChange,
  });

  return (
    <div className={cn("flex min-h-0 flex-col gap-4 pc:h-full pc:gap-3", compact && "overflow-hidden")}>
      <p className="px-1 text-caption leading-5 text-muted-foreground pc:hidden">
        {tMobile("manualBuilderHint")}
      </p>

      {isSwimSport(sportType) && onPoolLengthChange ? (
        <>
          <MobileWorkoutSwimPoolControl
            length={resolvedPoolLength}
            unit={resolvedPoolUnit}
            readOnly={readOnly}
            label={t("swim.poolLengthLabel")}
            customLabel={t("swim.poolLengthCustom")}
            unitLabel={t("swim.poolLengthUnit")}
            onChange={onPoolLengthChange}
          />
          <div
            data-slot="swim-pool-length-bar"
            className="hidden flex-wrap items-center gap-2 rounded-control bg-surface px-3 py-2 pc:flex"
          >
          <span className="text-caption font-medium text-muted-foreground">
            {t("swim.poolLengthLabel")}
          </span>
          {(
            [
              { length: 25, unit: "METER" as const, label: "25m" },
              { length: 50, unit: "METER" as const, label: "50m" },
              { length: 25, unit: "YARD" as const, label: "25yd" },
            ] as const
          ).map((preset) => {
            const active =
              resolvedPoolLength === preset.length &&
              resolvedPoolUnit === preset.unit;
            return (
              <Button
                key={preset.label}
                type="button"
                size="touch-xs"
                variant={active ? "secondary" : "outline"}
                disabled={readOnly}
                onClick={() =>
                  onPoolLengthChange({
                    poolLength: preset.length,
                    poolLengthUnit: preset.unit,
                  })
                }
              >
                {preset.label}
              </Button>
            );
          })}
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={10}
              max={1000}
              step="any"
              value={resolvedPoolLength}
              disabled={readOnly}
              aria-label={t("swim.poolLengthCustom")}
              onChange={(event) => {
                const parsed = Number(event.target.value);
                if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 1000) {
                  onPoolLengthChange({
                    poolLength: parsed,
                    poolLengthUnit: resolvedPoolUnit,
                  });
                }
              }}
              className="h-8 w-20 rounded-control bg-card tabular-nums"
            />
            <Select
              value={resolvedPoolUnit}
              disabled={readOnly}
              onValueChange={(unit: "METER" | "YARD") =>
                onPoolLengthChange({
                  poolLength: resolvedPoolLength,
                  poolLengthUnit: unit,
                })
              }
            >
              <SelectTrigger
                size="sm"
                className="h-8 w-16 rounded-control bg-card text-caption"
                aria-label={t("swim.poolLengthUnit")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="METER">m</SelectItem>
                <SelectItem value="YARD">yd</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        </>
      ) : null}

      <div data-slot="workout-builder-toolbar" className="hidden shrink-0 flex-wrap items-center gap-2 pc:flex">
        <Button
          type="button"
          size="touch-xs"
          variant={compact ? "secondary" : "outline"}
          className={compact ? "bg-muted text-foreground hover:bg-surface-pressed" : "bg-secondary text-secondary-foreground hover:bg-muted"}
          onClick={addStep}
          disabled={readOnly}
        >
          <HugeIcon icon={Add01Icon} className="mr-1 h-3.5 w-3.5" />
          {t("buttons.addStep")}
        </Button>
        <Button
          type="button"
          size="touch-xs"
          variant={compact ? "secondary" : "outline"}
          className={compact ? "bg-muted text-foreground hover:bg-surface-pressed" : "bg-secondary text-secondary-foreground hover:bg-muted"}
          onClick={addRepeat}
          disabled={readOnly}
        >
          <HugeIcon icon={RepeatIcon} className="mr-1 h-3.5 w-3.5" />
          {t("buttons.addRepeat")}
        </Button>
        <span
          data-slot="workout-step-counter"
          className={cn(
            "ml-auto text-caption tabular-nums",
            stepLimitExceeded
              ? "font-medium text-destructive"
              : "text-muted-foreground",
          )}
        >
          {t("states.expandedStepCount", {
            count: expandedStepCount,
            max: GARMIN_MAX_STEPS,
          })}
        </span>
      </div>

      {stepLimitExceeded ? (
        <div
          role="alert"
          className="rounded-control bg-destructive/5 px-3 py-2 text-caption font-medium text-destructive"
        >
          {t("states.stepLimitWarning", {
            count: expandedStepCount,
            max: GARMIN_MAX_STEPS,
          })}
        </div>
      ) : null}

      {value.length === 0 ? (
        <div className="min-h-0 pc:flex-1">
          <div className="rounded-card bg-surface p-4 text-body text-muted-foreground pc:p-3">
            {t("states.emptyStructure")}
          </div>
        </div>
      ) : (
        <div data-slot="workout-builder-scroll" className={cn("min-h-0 pc:flex-1 pc:overflow-y-auto pc:pr-1", compact && "overscroll-contain")} style={bottomInset ? { paddingBottom: bottomInset } : undefined}>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={value.map((module) => module.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-3">
                {value.map((module, moduleIndex) => (
                  <SortableShell key={module.id} id={module.id}>
                    {module.kind === "STEP" ? (
                      <StepCard
                        compact={compact}
                        mobileTitle={tMobile("stepLabel", {
                          number: moduleIndex + 1,
                        })}
                        module={module}
                        readOnly={readOnly}
                        sportType={sportType}
                        systemUnit={systemUnit}
                        poolLength={isSwimSport(sportType) ? resolvedPoolLength : null}
                        poolLengthUnit={resolvedPoolUnit}
                        heartRateZones={heartRateZones}
                        powerZones={powerZones}
                        paceZones={paceZones}
                        onChange={updateModule}
                        onRemove={removeModule}
                      />
                    ) : (
                      <RepeatCard
                        compact={compact}
                        mobileTitle={tMobile("repeatLabel", {
                          number: moduleIndex + 1,
                        })}
                        module={module}
                        readOnly={readOnly}
                        sportType={sportType}
                        systemUnit={systemUnit}
                        poolLength={isSwimSport(sportType) ? resolvedPoolLength : null}
                        poolLengthUnit={resolvedPoolUnit}
                        heartRateZones={heartRateZones}
                        powerZones={powerZones}
                        paceZones={paceZones}
                        onChange={updateModule}
                        onRemove={removeModule}
                      />
                    )}
                  </SortableShell>
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>
      )}

      {!readOnly ? (
        <div className="flex flex-col gap-2 pc:hidden">
          <button
            type="button"
            data-testid="mobile-add-workout-step"
            onClick={addStep}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-card bg-card px-4 text-base font-medium text-brand-text shadow-card active:bg-muted pc:h-8 pc:min-h-8 pc:text-xs"
          >
            <HugeIcon icon={Add01Icon} className="size-[19px]" />
            {t("buttons.addStep")}
          </button>
          <button
            type="button"
            data-testid="mobile-add-workout-repeat"
            onClick={addRepeat}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-card bg-card px-4 text-base font-medium text-brand-text shadow-card active:bg-muted pc:h-8 pc:min-h-8 pc:text-xs"
          >
            <HugeIcon icon={RepeatIcon} className="size-[19px]" />
            {t("buttons.addRepeat")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
