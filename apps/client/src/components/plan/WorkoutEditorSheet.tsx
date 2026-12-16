"use client";

import React, { useState } from "react";
import {
  ArrowLeft01Icon,
  Cancel01Icon,
  FirstBracketIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ParsedPlan } from "@/api/workout";
import {
  getWorkoutDefinitionIssueCode,
  parseWorkoutDefinition,
  stringifyParsedPlan,
} from "@/api/workout";
import { SportType } from "@/api/activities";
import type { PlanSportType as ApiPlanSportType } from "@/api/plans";
import {
  canCreateStructuredWorkout,
  getManualWorkoutSportCatalog,
  getLocalizedSportDefinitionName,
  getLocalizedSportFamilyName,
  getPlanningWorkoutStructureKind,
  usePlanningSportCatalog,
} from "@/api/sports";
import { WorkoutUploadButton } from "@/components/workout/WorkoutUploadButton";
import { WorkoutPlanChart } from "@/components/workout/WorkoutPlanChart";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import { useTranslations } from "next-intl";
import { StructuredWorkoutBuilder } from "@/components/plan/StructuredWorkoutBuilder";
import {
  createDefaultStrengthWorkout,
  StrengthWorkoutBuilder,
} from "@/components/plan/StrengthWorkoutBuilder";
import { StrengthCourseEditor } from "./strength-course-editor";
import type { StrengthWorkoutIrV1 } from "@shared/strength-workout-ir";
import type {
  WorkoutDefinitionInput,
  WorkoutStructure,
  WorkoutStructureKind,
} from "@shared/workout-structure";
import type { WorkoutSummary } from "@shared/workout-summary";
import { resolveUserDefaultSwimPool } from "@shared/swim-pool";
import {
  createStepModule,
  structureModulesFromBlocks,
  structureModulesToBlocks,
  validateWorkoutStructure,
  type WorkoutStructureModule,
} from "@/components/plan/plan-workout-builder-model";
import { buildZoneResolutionContext } from "@/components/plan/zone-target-resolution";
import { useIsMobile, usePcViewport } from "@/hooks/use-mobile";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useUserZones } from "@/hooks/useUserZones";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useStore } from "@/lib/store";
import { useSidebarActionBarSpacing } from "@/hooks/use-sidebar-action-bar-spacing";
import { WorkoutEditorSyncCompatibilityNotice } from "@deployment/managed-ui";

export type PlanSportType = ApiPlanSportType;

export type WorkoutEditorPayload = {
  text: string;
  notes: string;
  sportType: PlanSportType;
  sportDefinitionCode: string;
  blocks: ParsedPlan | null;
  structureKind: WorkoutStructureKind;
  structure: WorkoutStructure;
  summary: WorkoutSummary;
  definition: WorkoutDefinitionInput;
  name?: string | null;
  poolLength?: number | null;
  poolLengthUnit?: "METER" | "YARD" | null;
};

export type WorkoutEditorInitialValue = {
  text?: string;
  notes?: string;
  sportType?: PlanSportType;
  sportDefinitionCode?: string | null;
  blocks?: ParsedPlan | null;
  structureKind?: WorkoutStructureKind;
  structure?: WorkoutStructure | null;
  summary?: WorkoutSummary | null;
  name?: string | null;
  poolLength?: number | null;
  poolLengthUnit?: "METER" | "YARD" | null;
};

export type WorkoutEditorPreviewState = {
  name: string | null;
  notes: string;
  sportType: PlanSportType;
  sportDefinitionCode: string;
  text: string;
  blocks: ParsedPlan | null;
  structureKind: WorkoutStructureKind;
  structure: WorkoutStructure;
  summary?: WorkoutSummary | null;
  poolLength: number | null;
  poolLengthUnit: "METER" | "YARD" | null;
};

type WorkoutEditorSheetProps = {
  open: boolean;
  inline?: boolean;
  inlineLayout?: "workspace" | "panel";
  dialogPresentation?: "adaptive" | "centered";
  hideInlineCloseButton?: boolean;
  escapeClosesInline?: boolean;
  onDraftPreviewChange?: (preview: WorkoutEditorPreviewState) => void;
  onOpenChange: (open: boolean) => void;
  title: string;
  mobileTitle?: string;
  mobileScheduleLabel?: string;
  mobilePlanLayout?: boolean;
  readOnly?: boolean;
  editScope?: "full" | "content";
  initialValue?: WorkoutEditorInitialValue;
  resetKey?: string;
  onSave: (payload: WorkoutEditorPayload) => Promise<void>;
  saveLabel?: string;
  showDelete?: boolean;
  canDelete?: boolean;
  onDelete?: () => Promise<void>;
  headerExtra?: React.ReactNode;
  footerActions?: React.ReactNode;
  showNameField?: boolean;
};

const DEFAULT_INITIAL: WorkoutEditorInitialValue = {
  text: "work 45m",
  notes: "",
  sportType: "RUN",
  sportDefinitionCode: "ROAD_RUNNING",
  blocks: null,
  name: "",
};

const createDefaultMobileEnduranceStructure = (): WorkoutStructureModule[] => [
  { ...createStepModule("WARMUP"), duration: 10 * 60 },
  { ...createStepModule("WORK"), duration: 30 * 60 },
  { ...createStepModule("COOLDOWN"), duration: 5 * 60 },
];

const DESKTOP_FOOTER_BUTTON_LAYOUT_CLASS = "hidden pc:inline-flex";

export function WorkoutEditorSheet({
  open,
  inline = false,
  inlineLayout = "workspace",
  dialogPresentation = "adaptive",
  hideInlineCloseButton = false,
  escapeClosesInline = true,
  onDraftPreviewChange,
  onOpenChange,
  title,
  mobileTitle,
  mobileScheduleLabel,
  mobilePlanLayout: useMobilePlanLayout = false,
  readOnly = false,
  editScope = "full",
  initialValue,
  resetKey,
  onSave,
  saveLabel,
  showDelete = false,
  canDelete = false,
  onDelete,
  headerExtra,
  footerActions,
  showNameField = false,
}: WorkoutEditorSheetProps) {
  const isMobile = useIsMobile();
  const isPc = usePcViewport();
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
  const { actionBarRef, paddingBottom } = useSidebarActionBarSpacing();
  const mobilePlanLayout = useMobilePlanLayout && !inline;
  const panelLayout = inline && inlineLayout === "panel";
  const t = useTranslations("WorkoutEditor");
  const tSports = useTranslations("SportCatalog");
  const titleId = React.useId();
  const notesId = React.useId();
  const [raw, setRaw] = useState("");
  const [notes, setNotes] = useState("");
  const [name, setName] = useState("");
  const [sportType, setSportType] = useState<PlanSportType>("RUN");
  const [sportDefinitionCode, setSportDefinitionCode] =
    useState("ROAD_RUNNING");
  const [poolLength, setPoolLength] = useState<number | null>(null);
  const [poolLengthUnit, setPoolLengthUnit] = useState<"METER" | "YARD">(
    defaultSwimPool.poolLengthUnit,
  );
  const [error, setError] = useState<string | null>(null);
  const [parsedPlan, setParsedPlan] = useState<ParsedPlan | null>(null);
  const [structureKind, setStructureKind] =
    useState<WorkoutStructureKind>("ENDURANCE");
  const [strengthStructure, setStrengthStructure] =
    useState<StrengthWorkoutIrV1>(createDefaultStrengthWorkout);
  const [workoutSummary, setWorkoutSummary] = useState<WorkoutSummary | null>(
    null,
  );
  const [structure, setStructure] = useState<WorkoutStructureModule[]>([]);
  const [validating, setValidating] = useState(false);
  const [mode, setMode] = useState<"rules" | "manual">("manual");
  const { data: userZones } = useUserZones();
  const { data: userProfile } = useUserProfile(sportType as SportType);
  const { data: sportCatalog = [] } = usePlanningSportCatalog();
  const manualSportCatalog = React.useMemo(
    () => getManualWorkoutSportCatalog(sportCatalog),
    [sportCatalog],
  );
  const selectedSportDefinition = React.useMemo(
    () =>
      sportCatalog.find((sport) => sport.code === sportDefinitionCode) ??
      manualSportCatalog.find((sport) => sport.code === sportDefinitionCode),
    [manualSportCatalog, sportCatalog, sportDefinitionCode],
  );
  const sportGroups = React.useMemo(
    () =>
      Array.from(
        manualSportCatalog.reduce((groups, sport) => {
          const items = groups.get(sport.family) ?? [];
          items.push(sport);
          groups.set(sport.family, items);
          return groups;
        }, new Map<PlanSportType, typeof manualSportCatalog>()),
      ),
    [manualSportCatalog],
  );
  const zoneResolution = React.useMemo(
    () => buildZoneResolutionContext(sportType, userProfile, userZones),
    [sportType, userProfile, userZones],
  );
  const syncCompatibilityBlocks = React.useMemo(() => {
    if (structureKind !== "ENDURANCE") return null;
    if (mode === "manual") {
      return structureModulesToBlocks(structure, sportType, zoneResolution, {
        systemUnit,
      });
    }
    return parsedPlan;
  }, [
    mode,
    parsedPlan,
    sportType,
    structure,
    structureKind,
    systemUnit,
    zoneResolution,
  ]);
  const syncCompatibilityNotice = (
    <WorkoutEditorSyncCompatibilityNotice
      sportType={sportType}
      structureKind={structureKind}
      title={name}
      notes={notes}
      poolLength={sportType === "SWIM" ? poolLength : null}
      poolLengthUnit={sportType === "SWIM" ? poolLengthUnit : null}
      unitSystem={systemUnit}
      blocks={syncCompatibilityBlocks}
      strengthExercises={
        structureKind === "STRENGTH" ? strengthStructure.exercises : null
      }
      rawDslText={
        structureKind === "ENDURANCE" && mode === "rules" && !parsedPlan
          ? raw
          : null
      }
      compact={panelLayout}
    />
  );

  const getDefinitionErrorMessage = (
    error: unknown,
    fallback: "errors.parseFailed" | "errors.saveFailed",
  ) => {
    switch (getWorkoutDefinitionIssueCode(error)) {
      case "EMPTY_EXERCISE_NAME":
        return t("errors.definition.exerciseNameRequired");
      case "MISSING_EXERCISE":
        return t("errors.definition.exerciseRequired");
      case "MISSING_SET_GROUP":
        return t("errors.definition.setGroupRequired");
      case "MISSING_WORK_SET":
        return t("errors.definition.workSetRequired");
      case undefined:
        return t(fallback);
      default:
        return t("errors.invalidInput");
    }
  };

  React.useEffect(() => {
    if (!open) return;
    const seed = {
      ...DEFAULT_INITIAL,
      ...(mobilePlanLayout ? { text: "" } : {}),
      ...initialValue,
    };
    const nextSportType = seed.sportType || "RUN";
    const nextStructureKind =
      seed.structureKind ??
      seed.structure?.kind ??
      (seed.sportDefinitionCode === "STRENGTH_TRAINING"
        ? "STRENGTH"
        : "ENDURANCE");
    setNotes(seed.notes || "");
    setName(seed.name || "");
    setStructureKind(nextStructureKind);
    setStrengthStructure(
      seed.structure?.kind === "STRENGTH"
        ? seed.structure
        : createDefaultStrengthWorkout(),
    );
    setWorkoutSummary(seed.summary ?? null);
    setSportType(nextSportType);
    setPoolLength(
      nextSportType === "SWIM"
        ? (typeof seed.poolLength === "number" && Number.isFinite(seed.poolLength)
            ? seed.poolLength
            : defaultSwimPool.poolLength)
        : null,
    );
    setPoolLengthUnit(
      seed.poolLengthUnit === "YARD" || seed.poolLengthUnit === "METER"
        ? seed.poolLengthUnit
        : defaultSwimPool.poolLengthUnit,
    );
    setSportDefinitionCode(
      seed.sportDefinitionCode ||
        (nextSportType === "CYCLING"
          ? "ROAD_CYCLING"
          : nextSportType === "SWIM"
            ? "POOL_SWIMMING"
            : nextSportType === "STRETCHING"
              ? "STRETCHING"
              : nextSportType === "RUN"
                ? "ROAD_RUNNING"
                : "OTHER"),
    );
    const seededStructure = structureModulesFromBlocks(
      seed.blocks || null,
      nextSportType,
      systemUnit,
    );
    const useDefaultMobileStructure =
      mobilePlanLayout &&
      nextStructureKind === "ENDURANCE" &&
      seededStructure.length === 0 &&
      !seed.text?.trim();
    const nextStructure = useDefaultMobileStructure
      ? createDefaultMobileEnduranceStructure()
      : seededStructure;
    const defaultMobilePlan = useDefaultMobileStructure
      ? structureModulesToBlocks(nextStructure, nextSportType, undefined, {
          systemUnit,
        })
      : null;

    setStructure(nextStructure);
    setParsedPlan(defaultMobilePlan ?? seed.blocks ?? null);
    setRaw(
      defaultMobilePlan
        ? stringifyParsedPlan(defaultMobilePlan, {
            sportType: nextSportType,
          })
        : seed.text || "",
    );
    setMode(
      mobilePlanLayout &&
        nextStructureKind === "ENDURANCE" &&
        seededStructure.length === 0 &&
        Boolean(seed.text?.trim())
        ? "rules"
        : "manual",
    );
    setError(null);
  }, [open, resetKey, initialValue, mobilePlanLayout]);

  React.useEffect(() => {
    if (!open || !onDraftPreviewChange) return;
    const activeBlocks =
      structureKind === "ENDURANCE"
        ? mode === "manual"
          ? (structureModulesToBlocks(structure, sportType, zoneResolution, {
              systemUnit,
            }) ?? parsedPlan)
          : parsedPlan
        : null;
    const nextStructure: WorkoutStructure =
      structureKind === "STRENGTH"
        ? strengthStructure
        : {
            kind: "ENDURANCE",
            version: 1,
            blocks: activeBlocks ?? [],
          };
    onDraftPreviewChange({
      name: name.trim() || null,
      notes,
      sportType,
      sportDefinitionCode,
      text: raw,
      blocks: activeBlocks,
      structureKind,
      structure: nextStructure,
      summary: workoutSummary,
      poolLength: sportType === "SWIM" ? poolLength : null,
      poolLengthUnit: sportType === "SWIM" ? poolLengthUnit : null,
    });
  }, [
    mode,
    name,
    notes,
    onDraftPreviewChange,
    open,
    parsedPlan,
    poolLength,
    poolLengthUnit,
    raw,
    sportDefinitionCode,
    sportType,
    strengthStructure,
    structure,
    structureKind,
    systemUnit,
    workoutSummary,
    zoneResolution,
  ]);

  const handleSave = async () => {
    if (!sportType) {
      setError(t("errors.sportType"));
      return;
    }

    setValidating(true);
    setError(null);

    try {
      let input: WorkoutDefinitionInput;
      if (mode === "manual" && structureKind === "ENDURANCE") {
        if (!validateWorkoutStructure(structure)) {
          setError(t("errors.invalidInput"));
          return;
        }
        const nextParsedPlan = structureModulesToBlocks(
          structure,
          sportType,
          zoneResolution,
          { strict: true, systemUnit },
        );
        input = {
          kind: "ENDURANCE",
          version: 1,
          source: "STRUCTURE",
          structure: {
            kind: "ENDURANCE",
            version: 1,
            blocks: nextParsedPlan,
          },
        };
      } else if (structureKind === "STRENGTH") {
        if (strengthStructure.exercises.length === 0) {
          setError(t("errors.definition.exerciseRequired"));
          return;
        }
        if (
          strengthStructure.exercises.some((exercise) => !exercise.name.trim())
        ) {
          setError(t("errors.definition.exerciseNameRequired"));
          return;
        }
        if (
          strengthStructure.exercises.some(
            (exercise) => exercise.setGroups.length === 0,
          )
        ) {
          setError(t("errors.definition.setGroupRequired"));
          return;
        }
        if (
          strengthStructure.exercises.some(
            (exercise) =>
              !exercise.setGroups.some((group) => group.setType === "WORK"),
          )
        ) {
          setError(t("errors.definition.workSetRequired"));
          return;
        }
        input = {
          kind: "STRENGTH",
          version: 1,
          source: "STRUCTURE",
          structure: strengthStructure,
        };
      } else {
        if (!raw.trim()) {
          setError(t("errors.rules"));
          return;
        }
        input = {
          kind: structureKind,
          version: 1,
          source: "TEXT",
          text: raw,
        };
      }

      const resolved = await parseWorkoutDefinition({
        ...input,
        sportType,
      });
      const nextParsedPlan =
        resolved.structure.kind === "ENDURANCE"
          ? (resolved.structure.blocks as ParsedPlan)
          : null;
      setRaw(resolved.text);
      setParsedPlan(nextParsedPlan);
      setWorkoutSummary(resolved.summary);
      if (resolved.structure.kind === "ENDURANCE") {
        setStructure(
          structureModulesFromBlocks(nextParsedPlan, sportType, systemUnit),
        );
      } else if (resolved.structure.kind === "STRENGTH") {
        setStrengthStructure(resolved.structure);
      }

      const swimPoolPayload =
        sportType === "SWIM"
          ? {
              poolLength: poolLength ?? 25,
              poolLengthUnit,
            }
          : { poolLength: null, poolLengthUnit: null };

      await onSave({
        text: resolved.text,
        notes,
        sportType,
        sportDefinitionCode,
        blocks: nextParsedPlan,
        structureKind: resolved.kind,
        structure: resolved.structure,
        summary: resolved.summary,
        definition: {
          kind: resolved.kind,
          version: 1,
          source: "STRUCTURE",
          structure: resolved.structure,
        },
        name: name.trim() || null,
        ...swimPoolPayload,
      });
      onOpenChange(false);
    } catch (err) {
      setError(getDefinitionErrorMessage(err, "errors.saveFailed"));
    } finally {
      setValidating(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    try {
      await onDelete();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.saveFailed"));
    }
  };

  const toStructureModules = (
    blocks: ParsedPlan | null | undefined,
    nextSport: PlanSportType = sportType,
  ) => structureModulesFromBlocks(blocks, nextSport, systemUnit);

  const handleParsed = (result: { block: ParsedPlan; plan: string }) => {
    setError(null);
    setParsedPlan(result.block);
    setStructure(toStructureModules(result.block, sportType));
    setRaw(result.plan);
    setMode("rules");
  };

  const handleSportDefinitionChange = (code: string) => {
    const definition = manualSportCatalog.find((sport) => sport.code === code);
    if (!definition) return;
    const nextSportType = definition.family;
    const nextStructureKind = getPlanningWorkoutStructureKind(definition);
    setSportDefinitionCode(code);
    setSportType(definition.family);
    if (definition.family === "SWIM" && poolLength == null) {
      setPoolLength(defaultSwimPool.poolLength);
      setPoolLengthUnit(defaultSwimPool.poolLengthUnit);
    }
    if (nextStructureKind !== structureKind) {
      setStructureKind(nextStructureKind);
      setWorkoutSummary(null);
      if (nextStructureKind === "STRENGTH") {
        setStrengthStructure(createDefaultStrengthWorkout());
        setParsedPlan(null);
        setStructure([]);
        setRaw("");
      } else {
        const nextPlan = [
          { type: "work", steps: [{ duration: 45 * 60 }] },
        ] as ParsedPlan;
        setParsedPlan(nextPlan);
        setStructure(toStructureModules(nextPlan, nextSportType));
        setRaw(stringifyParsedPlan(nextPlan, { sportType: nextSportType }));
      }
      return;
    }
    setStructure(toStructureModules(parsedPlan, nextSportType));
    if (parsedPlan) {
      setRaw(
        stringifyParsedPlan(parsedPlan, {
          sportType: nextSportType,
        }),
      );
    }
  };

  const handleStructureKindChange = (nextKind: WorkoutStructureKind) => {
    if (nextKind === structureKind) return;
    setStructureKind(nextKind);
    setWorkoutSummary(null);
    if (nextKind === "STRENGTH") {
      setSportType("STRENGTH");
      setSportDefinitionCode("STRENGTH_TRAINING");
      setStrengthStructure(createDefaultStrengthWorkout());
      setParsedPlan(null);
      setStructure([]);
      setRaw("");
      return;
    }

    const nextSportType =
      sportType === "UNKNOWN" || sportType === "STRENGTH" ? "RUN" : sportType;
    const nextStructure = createDefaultMobileEnduranceStructure();
    const nextPlan = structureModulesToBlocks(
      nextStructure,
      nextSportType,
      undefined,
      { systemUnit },
    );
    setSportType(nextSportType);
    setSportDefinitionCode(
      sportDefinitionCode === "STRENGTH_TRAINING"
        ? "ROAD_RUNNING"
        : sportDefinitionCode,
    );
    setParsedPlan(nextPlan);
    setStructure(nextStructure);
    setRaw(stringifyParsedPlan(nextPlan, { sportType: nextSportType }));
  };

  const handleMobileSportChange = (
    nextSportType: Exclude<PlanSportType, "UNKNOWN">,
  ) => {
    const nextCode =
      nextSportType === "CYCLING"
        ? "ROAD_CYCLING"
        : nextSportType === "SWIM"
          ? "POOL_SWIMMING"
          : nextSportType === "STRETCHING"
            ? "STRETCHING"
            : "ROAD_RUNNING";
    setSportType(nextSportType);
    setSportDefinitionCode(nextCode);
    if (nextSportType === "SWIM" && poolLength == null) {
      setPoolLength(defaultSwimPool.poolLength);
      setPoolLengthUnit(defaultSwimPool.poolLengthUnit);
    }
    setStructure(toStructureModules(parsedPlan, nextSportType));
    if (parsedPlan) {
      setRaw(stringifyParsedPlan(parsedPlan, { sportType: nextSportType }));
    }
  };

  const handleStructureChange = (nextStructure: WorkoutStructureModule[]) => {
    setError(null);
    setStructure(nextStructure);
    if (!validateWorkoutStructure(nextStructure)) {
      return;
    }
    const nextPlan = structureModulesToBlocks(
      nextStructure,
      sportType,
      zoneResolution,
      { systemUnit },
    );
    setParsedPlan(nextPlan);
    setRaw(
      stringifyParsedPlan(nextPlan, {
        sportType,
      }),
    );
  };

  const inlinePanel = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (inline && open) inlinePanel.current?.focus({ preventScroll: true });
  }, [inline, open]);
  const Header = inline ? "div" : AdaptiveDialogHeader;
  const Footer = inline ? "div" : AdaptiveDialogFooter;
  const Title = inline ? "h2" : AdaptiveDialogTitle;
  const errorMessage = error ? (
    <div role="alert" aria-live="polite"
      className={
        inline
          ? "basis-full px-2 py-1 text-body text-destructive"
      : "shrink-0 bg-destructive-soft px-5 py-2 text-body text-destructive"
      }
    >
      {error}
    </div>
  ) : null;
  const notesField = (
    <div className={cn("shrink-0 space-y-2", panelLayout && "flex min-w-0 flex-col")}>
      <label htmlFor={notesId} className="text-sm font-medium">
        {t("fields.notes.label")}
      </label>
      <Textarea
        id={notesId}
        value={notes}
        onChange={(event) => {
          if (!readOnly) setNotes(event.target.value);
        }}
        placeholder={t("fields.notes.placeholder")}
        className={cn(
          "min-h-0 w-full resize-none overflow-y-auto rounded-control bg-input-surface px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring",
          panelLayout ? "h-24 flex-1" : "h-28 pc:h-32",
        )}
        readOnly={readOnly}
        disabled={readOnly}
      />
      {notes.length > 800 ? (
        <div
          className={cn(
            "text-caption tabular-nums",
            notes.length > 1024 ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {t("fields.notes.truncationHint", {
            count: notes.length,
            limit: 1024,
          })}
        </div>
      ) : null}
    </div>
  );
  const legacyContent = (
    <>
        {!inline && (
        <AdaptiveDialogDescription className="sr-only">
          {mobileScheduleLabel ?? title}
        </AdaptiveDialogDescription>
      )}
      {mobilePlanLayout ? (
          <div className="shrink-0 px-4 pb-4 pt-2 pc:hidden">
            <AdaptiveDialogHeader className="grid min-h-11 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-0 p-0 text-center">
              <button
                type="button"
                aria-label={t("buttons.close")}
                onClick={() => onOpenChange(false)}
                className="grid size-11 place-items-center rounded-full text-brand-text active:bg-muted"
              >
                <HugeIcon icon={ArrowLeft01Icon} className="size-5" />
              </button>
              <AdaptiveDialogTitle className="truncate text-center text-subheading font-semibold leading-6">
                {mobileTitle ?? title}
              </AdaptiveDialogTitle>
              {readOnly ? (
                <button
                  type="button"
                  aria-label={t("buttons.close")}
                  onClick={() => onOpenChange(false)}
                  className="grid size-11 place-items-center rounded-full text-muted-foreground active:bg-muted"
                >
                  <HugeIcon icon={Cancel01Icon} className="size-[18px]" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={saveLabel ?? t("buttons.saveDraft")}
                  onClick={() => void handleSave()}
                  disabled={validating}
                  className="grid size-11 place-items-center rounded-full text-brand-text active:bg-muted disabled:opacity-40"
                >
                  <HugeIcon icon={Tick02Icon} className="size-5" />
                </button>
              )}
            </AdaptiveDialogHeader>
          </div>
        ) : null}

        {panelLayout ? (
          <h2 id={titleId} className="sr-only">{title}</h2>
        ) : !(mobilePlanLayout && isMobile) ? (
          <Header className={cn("shrink-0 px-4 py-3 text-left", inline && "pc:px-4")}>
            <Title id={titleId}>{title}</Title>
          </Header>
        ) : null}

        <div
          data-testid="workout-editor-header"
          className={cn(
            "shrink-0 space-y-3 px-4 pb-4 pt-2 pc:space-y-2 pc:px-4 pc:pb-3 pc:pt-4",
            mobilePlanLayout && "hidden pc:block",
            panelLayout && "py-3 pc:pb-2 pc:pt-4",
          )}
        >
          {headerExtra}
          {syncCompatibilityNotice}
          <div className={cn(panelLayout && "grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-4")}>
          <div className={cn("flex gap-3", panelLayout ? "min-w-0 flex-col" : "flex-wrap items-center")}>
            {showNameField ? (
              <div className={cn("flex-1 space-y-1", panelLayout ? "min-w-0" : "min-w-[180px]")}>
                <div className="text-sm font-medium">
                  {t("fields.name.label")}
                </div>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("fields.name.placeholder")}
                  disabled={readOnly}
                />
                {name.length > 160 ? (
                  <div
                    className={cn(
                      "text-caption tabular-nums",
                      name.length > 255
                        ? "text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {t("fields.name.truncationHint", {
                      count: name.length,
                      limit: 255,
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className={cn("w-full space-y-1", !panelLayout && "pc:w-auto")}>
              <div className="text-sm font-medium">
                {t("fields.sportType.label")}
              </div>
              {readOnly || editScope === "content" ? (
                <div className="text-sm text-muted-foreground">
                  {selectedSportDefinition
                    ? getLocalizedSportDefinitionName(
                        selectedSportDefinition,
                        tSports,
                      )
                    : sportDefinitionCode}
                </div>
              ) : (
                <Select
                  value={sportDefinitionCode}
                  onValueChange={handleSportDefinitionChange}
                >
                  <SelectTrigger
                    className={cn("h-11 w-full rounded-control bg-input-surface pc:h-9", !panelLayout && "pc:w-52")}
                    disabled={readOnly}
                  >
                    <SelectValue placeholder={t("fields.sportType.placeholder")}>
                    {selectedSportDefinition
                        ? getLocalizedSportDefinitionName(
                            selectedSportDefinition,
                            tSports,
                          )
                        : sportDefinitionCode}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {sportGroups.map(([family, sports], groupIndex) => (
                      <React.Fragment key={family}>
                        {groupIndex > 0 ? <SelectSeparator /> : null}
                        <SelectGroup>
                          <SelectLabel>
                            {getLocalizedSportFamilyName(family, tSports)}
                          </SelectLabel>
                          {sports.map((sport) => (
                            <SelectItem
                              key={sport.code}
                              value={sport.code}
                              disabled={!canCreateStructuredWorkout(sport)}
                            >
                              {getLocalizedSportDefinitionName(sport, tSports)}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </React.Fragment>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
          {panelLayout ? notesField : null}
          </div>
        </div>

        {mobilePlanLayout ? (
          <div
            data-testid="mobile-plan-workout-editor"
            className="min-h-0 flex-1 overflow-y-auto px-2 pb-8 pc:hidden"
          >
            <div className="space-y-5">
            {syncCompatibilityNotice}
            {editScope === "full" ? (
              <section className="space-y-2">
                <div className="px-1 text-caption font-medium text-muted-foreground">
                  {t("mobile.workoutType")}
                </div>
                <div className="grid h-[52px] grid-cols-2 rounded-control bg-surface p-1">
                  {(["STRENGTH", "ENDURANCE"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      data-tap-feedback="false"
                      data-testid={`mobile-workout-kind-${kind.toLowerCase()}`}
                      aria-pressed={structureKind === kind}
                      onClick={() => handleStructureKindChange(kind)}
                      disabled={readOnly}
                      className={cn(
                        "h-11 rounded-xs px-3 text-mobile-body font-semibold transition-colors pc:h-8 pc:text-xs",
                        structureKind === kind
                          ? "bg-primary text-primary-foreground shadow-card"
                          : "text-foreground",
                      )}
                    >
                      {kind === "STRENGTH"
                        ? t("mobile.strength")
                        : t("mobile.endurance")}
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <div className="flex min-h-[52px] items-center justify-between gap-3 rounded-control bg-surface px-4 py-2 text-body">
                <span>{t("mobile.workoutType")}</span>
                <span className="text-muted-foreground">
                  {structureKind === "STRENGTH"
                    ? t("mobile.strength")
                    : selectedSportDefinition
                      ? getLocalizedSportDefinitionName(
                          selectedSportDefinition,
                          tSports,
                        )
                      : t("mobile.endurance")}
                </span>
              </div>
            )}

            {mobileScheduleLabel ? (
                <section
                  data-testid="mobile-workout-schedule"
                  className="flex min-h-[52px] items-center gap-3 rounded-control bg-surface px-4 py-2"
                >
                  <div className="shrink-0 text-base text-foreground">
                    {t("mobile.scheduledAt")}
                  </div>
                  <div
                    className="min-w-0 flex-1 truncate text-right text-body font-semibold text-foreground"
                    title={mobileScheduleLabel}
                  >
                    {mobileScheduleLabel}
                  </div>
                </section>
              ) : null}

              <section className="space-y-2">
                <label
                  htmlFor="mobile-plan-workout-name"
                  className="block px-1 text-caption font-medium text-muted-foreground"
                >
                  {t("fields.name.label")}
                </label>
                <Input
                  id="mobile-plan-workout-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("fields.name.placeholder")}
                  disabled={readOnly}
                  className="h-[52px] rounded-control bg-input-surface px-4 text-base shadow-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </section>

              <section className="space-y-2">
                <label
                  htmlFor="mobile-plan-workout-notes"
                  className="block px-1 text-caption font-medium text-muted-foreground"
                >
                  {t("fields.notes.label")}
                </label>
                <Textarea
                  id="mobile-plan-workout-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={t("fields.notes.placeholder")}
                  readOnly={readOnly}
                  disabled={readOnly}
                  className="min-h-24 resize-none rounded-control bg-input-surface px-4 py-3 text-base leading-6 shadow-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </section>

              {structureKind === "STRENGTH" ? (
                <StrengthWorkoutBuilder
                  value={strengthStructure}
                  readOnly={readOnly}
                  onChange={(next) => {
                    setError(null);
                    setStrengthStructure(next);
                    setWorkoutSummary(null);
                  }}
                />
              ) : (
                <div className="space-y-4">
                  <section className="rounded-surface bg-surface px-4 py-3">
                    <div className="text-caption font-medium text-muted-foreground">
                      {t("mobile.sport")}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {(["RUN", "CYCLING", "SWIM", "STRETCHING"] as const).map(
                        (option) => (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={sportType === option}
                            onClick={() => handleMobileSportChange(option)}
                          disabled={readOnly || editScope === "content"}
                          className={cn(
                              "min-h-11 rounded-control px-3 text-mobile-body font-medium",
                              sportType === option
                                ? "bg-brand-soft font-semibold text-brand-text"
                                : "bg-card text-foreground",
                            )}
                          >
                            {tSports(`families.${option}`)}
                          </button>
                        ),
                      )}
                    </div>
                  </section>

                  <section className="space-y-2">
                    <div className="px-1 text-caption font-medium text-muted-foreground">
                      {t("mobile.editMode")}
                    </div>
                    <div className="grid h-[52px] grid-cols-2 rounded-control bg-surface p-1">
                      {(["manual", "rules"] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          data-tap-feedback="false"
                          data-testid={`mobile-workout-mode-${option}`}
                          aria-pressed={mode === option}
                          onClick={() => setMode(option)}
                          disabled={readOnly}
                          className={cn(
                            "h-11 rounded-xs px-3 text-mobile-body font-semibold transition-colors pc:h-8 pc:text-xs",
                            mode === option
                              ? "bg-primary text-primary-foreground shadow-card"
                              : "text-foreground",
                          )}
                        >
                          {option === "manual"
                            ? t("mobile.manualMode")
                            : t("mobile.dslMode")}
                        </button>
                      ))}
                    </div>
                  </section>

                  {mode === "manual" ? (
                    <StructuredWorkoutBuilder
                      value={structure}
                      sportType={sportType}
                      readOnly={readOnly}
                      poolLength={poolLength}
                      poolLengthUnit={poolLengthUnit}
                      onPoolLengthChange={(next) => {
                        setPoolLength(next.poolLength);
                        setPoolLengthUnit(next.poolLengthUnit);
                      }}
                      onChange={handleStructureChange}
                    />
                  ) : (
                    <section
                      data-testid="mobile-workout-dsl-editor"
                      className="overflow-hidden rounded-surface bg-surface"
                    >
                      <div className="flex items-start gap-3 px-4 pb-3 pt-4">
                        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-text">
                          <HugeIcon icon={FirstBracketIcon} className="size-[17px]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-base font-semibold text-foreground">
                            {t("mobile.dslMode")}
                          </div>
                          <p className="mt-1 text-caption leading-5 text-muted-foreground">
                            {t("mobile.dslHint")}
                          </p>
                        </div>
                      </div>
                      <div className="mx-3 mb-3 overflow-hidden rounded-control bg-card">
                        <Textarea
                          aria-label={t("fields.rules.label")}
                          value={raw}
                          onChange={(event) => setRaw(event.target.value)}
                          placeholder={t("mobile.dslPlaceholder")}
                          readOnly={readOnly}
                          disabled={readOnly}
                          spellCheck={false}
                          autoCapitalize="none"
                          autoCorrect="off"
                          className="min-h-48 resize-none rounded-none bg-transparent px-4 py-3 font-mono leading-6 shadow-none placeholder:font-mono focus-visible:ring-0 dark:bg-transparent"
                        />
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}

        <div
          className={cn(
            "min-h-0 flex-1",
            panelLayout
              ? "flex flex-col overflow-hidden"
              : "overflow-y-auto pc:grid pc:grid-cols-5 pc:items-stretch pc:overflow-hidden",
            mobilePlanLayout && "hidden pc:grid",
          )}
          style={inline && !panelLayout ? { paddingBottom } : undefined}
        >
          {!panelLayout ? (
          <div data-testid="workout-editor-sidebar" className="flex min-h-0 min-w-0 flex-col gap-0 px-4 py-4 pc:col-span-2 pc:h-full pc:bg-surface/60 pc:px-4 pc:py-3">
            {notesField}
            {(structureKind !== "STRENGTH" || !isPc || strengthStructure.exercises.length > 0) ? (
            <div className={cn("mt-3 flex min-h-0 flex-1 flex-col overflow-hidden", structureKind === "STRENGTH" && "pc:overflow-y-auto")}>
              {/* 运动种类：{structureKind} */}
              <div
                data-testid="workout-editor-preview"
                className={cn(
                  "max-h-48 min-h-32 flex-1 rounded-card bg-card p-3 shadow-card pc:max-h-none",
                  structureKind === "STRENGTH"
                    ? "overflow-y-auto pc:min-h-0 pc:flex-none pc:bg-transparent pc:p-0 pc:shadow-none"
                    : "overflow-hidden",
                )}
              >
                {structureKind === "STRENGTH" ? (
                  <WorkoutRenderer
                    workout={{
                      structureKind,
                      structure: strengthStructure,
                      summary:
                        workoutSummary?.kind === "STRENGTH"
                          ? workoutSummary
                          : undefined,
                      blocks: null,
                      text: raw,
                      sportType,
                    }}
                    density={isPc ? "SHEET" : "CARD"}
                  />
                ) : (
                  <WorkoutPlanChart
                    plan={parsedPlan}
                    sportType={sportType}
                    fillHeight
                    compact
                  />
                )}
              </div>
            </div>
            ) : null}
          </div>
          ) : null}

          <div
            data-testid="workout-editor-main"
            className={cn(
              "flex min-w-0 flex-col overflow-hidden",
              panelLayout
                ? "h-full min-h-0 flex-1"
                : "min-h-[52dvh] pc:col-span-3 pc:h-full pc:min-h-0",
            )}
          >
            {structureKind === "STRENGTH" ? (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" style={panelLayout ? { paddingBottom } : undefined}>
                <StrengthWorkoutBuilder
                  value={strengthStructure}
                  readOnly={readOnly}
                  onChange={(next) => {
                    setError(null);
                    setStrengthStructure(next);
                    setWorkoutSummary(null);
                  }}
                />
              </div>
            ) : (
            <Tabs
              value={mode}
              onValueChange={(value) => setMode(value as "rules" | "manual")}
              className="flex h-full min-h-0 flex-col"
            >
              <div className={cn("shrink-0", panelLayout ? "px-4" : "bg-surface px-4 py-2")}>
                <TabsList data-workout-editor-mode-tabs={panelLayout ? "" : undefined} className="w-full justify-start">
                  <TabsTrigger value="rules">{t("tabs.rules")}</TabsTrigger>
                  <TabsTrigger value="manual">{t("tabs.manual")}</TabsTrigger>
                </TabsList>
              </div>
              <TabsContent
                value="rules"
                className={cn(
                  "mt-0 flex flex-1 flex-col overflow-hidden px-4 pb-4 pt-3",
                  panelLayout ? "min-h-0" : "min-h-[44dvh] pc:min-h-0",
                )}
              >
                <div className="mb-2 shrink-0 text-body font-medium">
                  {t("fields.rules.label")}
                </div>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-control bg-input-surface">
                  <Textarea
                    value={raw}
                    onChange={(e) => {
                      if (readOnly) return;
                      setRaw(e.target.value);
                    }}
                    placeholder={t("fields.rules.placeholder")}
                    style={panelLayout ? { paddingBottom } : undefined}
                    className="box-border h-full min-h-0 w-full flex-1 resize-none rounded-none bg-transparent px-3 py-3 shadow-none placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-0 disabled:opacity-50"
                    readOnly={readOnly}
                    disabled={readOnly}
                  />
                </div>
              </TabsContent>
              <TabsContent
                value="manual"
                className={cn(
                  "mt-0 flex flex-1 flex-col overflow-hidden px-4 pb-4 pt-3",
                  panelLayout ? "min-h-0" : "min-h-[44dvh] pc:min-h-0",
                )}
              >
                <div className="mb-2 shrink-0 text-body font-medium pc:hidden">
                  {t("manual.title")}
                </div>
                <div className="min-h-0 flex-1 overflow-hidden rounded-control bg-surface pc:bg-transparent">
                  <div className={cn("h-full max-h-full overscroll-contain", panelLayout ? "overflow-y-auto p-0 pc:overflow-hidden" : "overflow-y-auto p-2 pr-1")}>
                      <StructuredWorkoutBuilder
                        compact={panelLayout}
                        bottomInset={panelLayout ? paddingBottom : undefined}
                        value={structure}
                        sportType={sportType}
                        readOnly={readOnly}
                        poolLength={poolLength}
                        poolLengthUnit={poolLengthUnit}
                        onPoolLengthChange={(next) => {
                          setPoolLength(next.poolLength);
                          setPoolLengthUnit(next.poolLengthUnit);
                        }}
                        onChange={handleStructureChange}
                      />
                  </div>
                </div>
              </TabsContent>
            </Tabs>
            )}
          </div>
        </div>

        {!inline ? errorMessage : null}

        <Footer ref={inline ? actionBarRef : undefined}
          data-workout-editor-actions={panelLayout ? "" : undefined}
          style={panelLayout ? { backgroundColor: "var(--popover)", backdropFilter: "none" } : undefined}
          className={cn(
          inline
            ? "translucent-overlay absolute inset-x-0 bottom-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-row flex-wrap items-center justify-center gap-2 rounded-popover p-1 shadow-popover"
            : "shrink-0 gap-2 bg-surface px-4 py-3 pc:px-4 pc:py-3",
          readOnly && footerActions && "flex-row flex-wrap items-center justify-between sm:justify-between",
        )}
      >
        {inline ? errorMessage : null}
          {readOnly ? footerActions : null}
          {!panelLayout || hideInlineCloseButton ? (
            <Button
              type="button"
              size={panelLayout ? "compact" : readOnly && !inline ? "touch-sm" : "sm"}
              variant={panelLayout ? "ghost" : "outline"}
              onClick={() => onOpenChange(false)}
              className={
                panelLayout
                  ? "w-auto"
                  : readOnly
                    ? footerActions
                      ? "ml-auto w-auto"
                      : "w-full pc:w-auto"
                    : inline
                      ? "w-auto"
                      : DESKTOP_FOOTER_BUTTON_LAYOUT_CLASS
              }
            >
              {t("buttons.close")}
            </Button>
          ) : null}
          {!readOnly ? (
            <>
              {showDelete && onDelete ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!canDelete}
                      className={DESKTOP_FOOTER_BUTTON_LAYOUT_CLASS}
                    >
                      {t("buttons.delete")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {t("confirmDelete.title")}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("confirmDelete.description")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>
                        {t("confirmDelete.cancel")}
                      </AlertDialogCancel>
                      <AlertDialogAction onClick={handleDelete}>
                        {t("buttons.delete")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
              {structureKind === "ENDURANCE" && !panelLayout ? (
                <div className="hidden pc:block">
                  <WorkoutUploadButton
                    size="sm"
                    variant="secondary"
                    onParsed={handleParsed}
                    onError={(msg) => setError(msg)}
                    label={t("buttons.uploadFit")}
                  />
                </div>
              ) : null}
              {structureKind === "ENDURANCE" ? <Button
                size={panelLayout ? "compact" : "sm"}
                variant={panelLayout ? "ghost" : "secondary"}
                onClick={async () => {
                  setValidating(true);
                  setError(null);
                  try {
                    const resolved = await parseWorkoutDefinition({
                      kind: structureKind,
                      version: 1,
                      source: "TEXT",
                      text: raw,
                      sportType,
                    });
                    setRaw(resolved.text);
                    setWorkoutSummary(resolved.summary);
                    if (resolved.structure.kind === "ENDURANCE") {
                      const parsed = resolved.structure.blocks as ParsedPlan;
                      setParsedPlan(parsed);
                      setStructure(toStructureModules(parsed, sportType));
                    } else if (resolved.structure.kind === "STRENGTH") {
                      setParsedPlan(null);
                      setStrengthStructure(resolved.structure);
                    }
                  } catch (err: unknown) {
                    setParsedPlan(null);
                    setError(
                      getDefinitionErrorMessage(err, "errors.parseFailed"),
                    );
                  } finally {
                    setValidating(false);
                  }
                }}
                disabled={validating || !raw.trim()}
                className={
                  panelLayout ? "inline-flex" : DESKTOP_FOOTER_BUTTON_LAYOUT_CLASS
                }
              >
                {validating ? t("buttons.validating") : t("buttons.validate")}
              </Button> : null}
              <Button
                size={panelLayout ? "compact" : inline ? "sm" : "touch-sm"}
                data-primary-action="save"
                onClick={handleSave}
                disabled={validating}
                className={inline ? "w-auto" : "w-full pc:w-auto"}
              >
                {saveLabel ?? t("buttons.saveDraft")}
              </Button>
            </>
          ) : null}
        </Footer>
    </>
  );
  const content =
    structureKind === "STRENGTH" && !readOnly && !isPc && !panelLayout ? (
      <StrengthCourseEditor
        Title={Title} titleId={titleId} title={mobileTitle ?? title}
        name={name} notes={notes} value={strengthStructure}
        scheduleLabel={mobileScheduleLabel} headerExtra={headerExtra} editScope={editScope}
        saving={validating} saveLabel={saveLabel} error={errorMessage}
        onNameChange={setName} onNotesChange={setNotes}
        onChange={(next) => { setError(null); setStrengthStructure(next); setWorkoutSummary(null); }}
        onKindChange={handleStructureKindChange} onClose={() => onOpenChange(false)}
        onSave={() => void handleSave()} onDelete={showDelete && onDelete ? () => void handleDelete() : undefined} canDelete={canDelete}
      />
    ) : legacyContent;
  if (inline) return open ? (
    <section
      ref={inlinePanel}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-workout-editor-panel={panelLayout ? "" : undefined}
      style={panelLayout ? { backgroundColor: "var(--background)", backdropFilter: "none" } : undefined}
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-background"
      onKeyDown={(event) => {
        if (escapeClosesInline && event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          onOpenChange(false);
        }
      }}
    >
      {panelLayout && !hideInlineCloseButton ? (
        <Button
          type="button"
          size="icon-compact"
          variant="ghost"
          aria-label={t("buttons.close")}
          title={t("buttons.close")}
          onClick={() => onOpenChange(false)}
          className="absolute right-2 top-2 z-20 text-muted-foreground hover:text-foreground"
        >
          <HugeIcon icon={Cancel01Icon} className="size-4" />
        </Button>
      ) : null}
      {content}
    </section>
  ) : null;

  const isCenteredDialog = dialogPresentation === "centered";
  const usesCustomNarrowHeader =
    (mobilePlanLayout && !isPc) ||
    (structureKind === "STRENGTH" && !readOnly && !isPc);

  return (
    <AdaptiveDialog
      variant={isCenteredDialog ? "dialog" : "auto"}
      open={open}
      onOpenChange={onOpenChange}
      shouldScaleBackground={false}
    >
      <AdaptiveDialogContent
        desktopProps={{
          "aria-labelledby": titleId,
          desktopLayout: "workspace",
          ...(isCenteredDialog
            ? {
                showCloseButton: !usesCustomNarrowHeader,
                showFallbackTitle: false,
                "data-workout-create-dialog": "",
              }
            : structureKind === "STRENGTH" && !readOnly && !isPc
              ? { showCloseButton: false, showFallbackTitle: false }
              : {}),
        }}
        className="flex flex-col gap-0 overflow-hidden p-0"
        mobileClassName={cn(
          "h-[96dvh] max-h-[96dvh] rounded-t-overlay",
          "bg-background text-foreground",
        )}
        desktopClassName={
          isCenteredDialog
            ? "inset-x-auto left-1/2 top-1/2 bottom-auto h-[min(46rem,90dvh)] max-h-[90dvh] w-[min(780px,calc(100vw-1rem))] max-w-none -translate-x-1/2 -translate-y-1/2 rounded-popover bg-background p-0 text-foreground sm:max-w-none pc:h-[min(46rem,88dvh)] pc:max-h-[88dvh] pc:w-[min(860px,calc(100vw-2rem))] pc:max-w-none pc:p-0"
            : "h-[min(90vh,760px)] max-h-[90vh] w-[min(92vw,900px)] max-w-none sm:max-w-none pc:max-h-[90vh] pc:max-w-none pc:p-0"
        }
      >
        {content}
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
