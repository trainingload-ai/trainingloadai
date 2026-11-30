"use client";

import {
  Bike,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  Footprints,
  Minus,
  Plus,
  Waves,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import type {
  AiPlanSeedIntent,
  AiPlanSeedRaceDiscipline,
  AiPlanSeedRaceDistance,
  AiPlanSeedSport,
  AiPlanSeedStrengthPreference,
} from "@/lib/ai-plan-seed-prompt";
import {
  STRENGTH_EQUIPMENT_OPTIONS,
  type StrengthEquipmentKey,
} from "@/lib/strength-catalog";
import { cn } from "@/lib/utils";
import { useMobileOnlyOpen } from "@/hooks/use-mobile";

type Option<T extends string> = {
  value: T;
  title: string;
  description?: string;
};

function ChoiceCard({
  name,
  value,
  title,
  description,
  icon,
  selected,
  multiple = false,
  layout = "row",
  onChange,
}: {
  name: string;
  value: string;
  title: string;
  description?: string;
  icon?: ReactNode;
  selected: boolean;
  multiple?: boolean;
  layout?: "row" | "tile" | "compact";
  onChange: () => void;
}) {
  return (
    <label className="relative block h-full min-w-0 cursor-pointer">
      <input
        className="peer sr-only"
        type={multiple ? "checkbox" : "radio"}
        name={name}
        value={value}
        checked={selected}
        onChange={onChange}
      />
      <span
        className={cn(
          "relative flex h-full min-w-0 rounded-md peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background",
          layout === "tile"
            ? cn(
                "flex-col items-start p-4 text-left",
                icon ? "min-h-32 justify-between gap-5" : "min-h-[120px] gap-2",
              )
            : layout === "compact"
              ? "min-h-12 flex-col items-center justify-center px-1.5 pb-2 pt-4 text-center"
              : "min-h-14 items-start gap-3 px-3 py-3 text-left",
          selected ? "bg-accent" : "bg-muted/55",
        )}
      >
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 shrink-0 text-muted-foreground",
              layout === "tile" ? "[&_svg]:size-7" : "[&_svg]:size-5",
            )}
          >
            {icon}
          </span>
        ) : null}
        <span className={cn("min-w-0", layout === "row" ? "flex-1" : "w-full")}>
          <span
            className={cn(
              "block break-words text-foreground",
              layout === "compact"
                ? "text-xs font-medium"
                : icon && layout === "tile"
                  ? "text-[15px] font-semibold"
                  : "text-sm font-semibold",
              layout === "tile" && !icon && "pe-5",
            )}
          >
            {title}
          </span>
          {description ? (
            <span className="mt-1 block text-xs leading-[18px] text-muted-foreground">
              {description}
            </span>
          ) : null}
        </span>
        {selected ? (
          <CheckCircle2
            aria-hidden="true"
            className={cn(
              "shrink-0 text-foreground",
              layout === "row"
                ? "mt-0.5 size-4"
                : layout === "compact"
                  ? "absolute end-1 top-1 size-2.5"
                  : "absolute end-3 top-3 size-4",
            )}
          />
        ) : null}
      </span>
    </label>
  );
}

function StepperRow({
  label,
  value,
  unit = "",
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        className="flex min-h-14 items-center rounded-md bg-muted/55 px-3"
      >
        <span className="min-w-0 flex-1 text-base font-semibold tabular-nums">
          {value} {unit}
        </span>
        <button
          type="button"
          aria-label={`${label} −`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
          className="grid size-12 place-items-center rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-30"
        >
          <Minus className="size-4" />
        </button>
        <button
          type="button"
          aria-label={`${label} +`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
          className="grid size-12 place-items-center rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-30"
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function MobileAiPlanCreateSheet({
  open,
  onOpenChange,
  onBackToMode,
  onGenerate,
  rolling = false,
}: {
  open: boolean;
  rolling?: boolean;
  onOpenChange: (open: boolean) => void;
  onBackToMode: () => void;
  onGenerate: (params: URLSearchParams) => void;
}) {
  const t = useTranslations("V2PlanCreatePage.wizard.copy");
  const wizardT = useTranslations("V2PlanCreatePage.wizard");
  const rollingT = useTranslations("V2PlanCreatePage.wizard.rolling");
  const tEquipment = useTranslations("StrengthCatalog.equipment");
  const [step, setStep] = useState(0);
  const [sportTypes, setSportTypes] = useState<AiPlanSeedSport[]>(["run"]);
  const [intent, setIntent] = useState<AiPlanSeedIntent>(
    rolling ? "fitnessBuild" : "racePrep",
  );
  const [raceDiscipline, setRaceDiscipline] =
    useState<AiPlanSeedRaceDiscipline>("run");
  const [raceDistance, setRaceDistance] =
    useState<AiPlanSeedRaceDistance>("full");
  const [cycleWeeks, setCycleWeeks] = useState(12);
  const [weeklyDays, setWeeklyDays] = useState(5);
  const [dailyMinutes, setDailyMinutes] = useState(70);
  const [strengthPreference, setStrengthPreference] =
    useState<AiPlanSeedStrengthPreference>("AUTO");
  const [strengthDays, setStrengthDays] = useState(2);
  const [strengthMinutes, setStrengthMinutes] = useState(40);
  const [equipment, setEquipment] = useState<StrengthEquipmentKey[]>([
    "bodyweight",
    "dumbbell",
  ]);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLFormElement>(null);
  const submitted = useRef(false);
  const id = useId();
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setStep(0);
        submitted.current = false;
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange],
  );
  const mobileOpen = useMobileOnlyOpen(open, handleOpenChange);
  useEffect(() => {
    if (mobileOpen) {
      heading.current?.focus();
      body.current?.scrollTo?.(0, 0);
    }
  }, [step, mobileOpen]);
  const sports = useMemo<Array<Option<AiPlanSeedSport> & { icon: ReactNode }>>(
    () => [
      { value: "run", title: t("sport.run"), icon: <Footprints /> },
      { value: "cycle", title: t("sport.cycle"), icon: <Bike /> },
      { value: "swim", title: t("sport.swim"), icon: <Waves /> },
      {
        value: "strength",
        title: t("sport.strength"),
        icon: <Dumbbell />,
      },
    ],
    [t],
  );
  const intents = useMemo<Array<Option<AiPlanSeedIntent>>>(
    () =>
      (
        [
          "racePrep",
          "fitnessBuild",
          "skillFocus",
          "returnToTraining",
          "healthFatLoss",
        ] as const
      ).map((value) => ({
        value,
        title: t(`intent.${value}.title`),
        description: t(`intent.${value}.description`),
      })),
    [t],
  );
  const disciplines = useMemo<Array<Option<AiPlanSeedRaceDiscipline>>>(
    () => [
      { value: "run", title: t("raceDiscipline.run") },
      { value: "tri", title: t("raceDiscipline.tri") },
      { value: "cycle", title: t("raceDiscipline.cycle") },
    ],
    [t],
  );
  const distancesByDiscipline = useMemo<
    Record<AiPlanSeedRaceDiscipline, Array<Option<AiPlanSeedRaceDistance>>>
  >(
    () => ({
      run: [
        { value: "5k", title: "5K" },
        { value: "10k", title: "10K" },
        { value: "half", title: t("raceDistance.run.half") },
        { value: "full", title: t("raceDistance.run.full") },
      ],
      tri: [
        { value: "sprint", title: wizardT("raceDistance.sprint") },
        { value: "olympic", title: wizardT("raceDistance.olympic") },
        { value: "halfIron", title: wizardT("raceDistance.halfIron") },
        { value: "fullIron", title: wizardT("raceDistance.fullIron") },
      ],
      cycle: [
        { value: "criterium", title: t("raceDistance.cycle.criterium") },
        { value: "road", title: t("raceDistance.cycle.road") },
      ],
    }),
    [t, wizardT],
  );

  const intentOption = intents.find((option) => option.value === intent);
  const disciplineOption = disciplines.find(
    (option) => option.value === raceDiscipline,
  );
  const distanceOptions = distancesByDiscipline[raceDiscipline];
  const distanceOption = distanceOptions.find(
    (option) => option.value === raceDistance,
  );
  const stepTitles = [
    t("mainSport.title"),
    t("trainingIntent.title"),
    t("cycleConstraints.title"),
    t("strength.title"),
    t("brief.title"),
  ];

  function toggleSport(sport: AiPlanSeedSport) {
    const next = sportTypes.includes(sport)
      ? sportTypes.length === 1
        ? sportTypes
        : sportTypes.filter((value) => value !== sport)
      : [...sportTypes, sport];
    setSportTypes(next);
    if (sport === "strength")
      setStrengthPreference(next.includes("strength") ? "INCLUDE" : "AUTO");
  }
  function selectStrength(preference: AiPlanSeedStrengthPreference) {
    setStrengthPreference(preference);
    setSportTypes((current) =>
      preference === "INCLUDE"
        ? current.includes("strength")
          ? current
          : [...current, "strength"]
        : current.includes("strength")
          ? current.length > 1
            ? current.filter((sport) => sport !== "strength")
            : ["run"]
          : current,
    );
  }
  function toggleEquipment(value: StrengthEquipmentKey) {
    setEquipment((current) =>
      current.includes(value)
        ? current.length === 1
          ? current
          : current.filter((item) => item !== value)
        : [...current, value],
    );
  }
  function submit() {
    if (step !== 4 || submitted.current) return;
    submitted.current = true;
    const params = new URLSearchParams({
      planIntent: intent,
      sports: sportTypes.join(","),
      days: String(weeklyDays),
      mins: String(dailyMinutes),
      strength: strengthPreference.toLowerCase(),
      strengthDays: String(strengthDays),
      strengthMins: String(strengthMinutes),
      equipment: equipment.join(","),
    });
    if (rolling) params.set("planMode", "rolling");
    else params.set("weeks", String(cycleWeeks));
    if (intent === "racePrep") {
      params.set("raceD", raceDiscipline);
      params.set("raceDist", raceDistance);
    }
    onGenerate(params);
  }
  const brief = [
    t("brief.sports", {
      value: sports
        .filter((option) => sportTypes.includes(option.value))
        .map((option) => option.title)
        .join(t("common.joiner")),
    }),
    t("brief.intent", { value: intentOption?.title ?? "" }),
    rolling
      ? rollingT("availability", { weeklyDays, dailyMinutes })
      : t("brief.cycle", { weeks: cycleWeeks, weeklyDays, dailyMinutes }),
    ...(intent === "racePrep"
      ? [
          t("brief.race", {
            discipline: disciplineOption?.title ?? "",
            distance: distanceOption?.title ?? "",
          }),
        ]
      : []),
    t("brief.strength", {
      value: t(`strength.preference.${strengthPreference}`),
    }),
    ...(strengthPreference !== "EXCLUDE"
      ? [
          `${t("strength.sessionsPerWeek")}: ${strengthDays}`,
          `${t("strength.minutesPerSession")}: ${strengthMinutes}`,
          t("brief.equipment", {
            value: equipment
              .map((value) => tEquipment(value))
              .join(t("common.joiner")),
          }),
        ]
      : []),
  ];
  const goBack = () => (step > 0 ? setStep(step - 1) : onBackToMode());

  return (
    <Drawer
      open={mobileOpen}
      onOpenChange={handleOpenChange}
      shouldScaleBackground={false}
    >
      <DrawerContent
        data-testid="mobile-ai-plan-create-sheet"
        aria-labelledby={`${id}-title`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus();
        }}
        className="flex h-[96dvh] max-h-[96dvh] flex-col rounded-t-overlay border-0 bg-background"
      >
        <DrawerHeader className="shrink-0 border-b border-border/60 px-3 pb-3 pt-2">
          <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] items-center">
            <button
              type="button"
              aria-label={wizardT("previous")}
              onClick={goBack}
              className="grid size-12 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <ChevronLeft className="size-5" />
            </button>
            <DrawerTitle
              id={`${id}-title`}
              className="text-center text-[17px] font-semibold"
            >
              {rolling ? rollingT("title") : t("header.title")}
            </DrawerTitle>
            <button
              type="button"
              aria-label={wizardT("close")}
              onClick={() => handleOpenChange(false)}
              className="grid size-12 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-5" />
            </button>
          </div>
          <DrawerDescription>
            {wizardT("stepCount", { current: step + 1, total: 5 })}
          </DrawerDescription>
          <progress
            aria-label={wizardT("stepCount", { current: step + 1, total: 5 })}
            value={step + 1}
            max={5}
            className="sr-only"
          />
        </DrawerHeader>
        <form
          id={id}
          ref={body}
          aria-labelledby={`${id}-heading`}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-safe-or-4 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (step < 4) setStep(step + 1);
            else submit();
          }}
        >
          <h2
            id={`${id}-heading`}
            ref={heading}
            tabIndex={-1}
            className="text-sm font-semibold text-foreground outline-none"
          >
            {stepTitles[step]}
          </h2>
          <fieldset className="min-w-0 space-y-2">
            <legend className="sr-only">{stepTitles[step]}</legend>
            {step === 0 ? (
              <>
                <p className="mb-3 text-xs leading-5 text-muted-foreground">
                  {t("mainSport.description")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {sports.map((sport) => (
                    <ChoiceCard
                      key={sport.value}
                      name={`${id}-sports`}
                      value={sport.value}
                      title={sport.title}
                      icon={sport.icon}
                      layout="tile"
                      multiple
                      selected={sportTypes.includes(sport.value)}
                      onChange={() => toggleSport(sport.value)}
                    />
                  ))}
                </div>
              </>
            ) : step === 1 ? (
              <div className="grid grid-cols-2 gap-2">
                {intents.map((option) => (
                  <ChoiceCard
                    key={option.value}
                    name={`${id}-intent`}
                    value={option.value}
                    title={option.title}
                    description={option.description}
                    layout="tile"
                    selected={intent === option.value}
                    onChange={() => setIntent(option.value)}
                  />
                ))}
              </div>
            ) : step === 2 ? (
              <div className="space-y-4">
                {intent === "racePrep" ? (
                  <>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        {t("raceInfo.discipline")}
                      </span>
                      <select
                        name="raceD"
                        value={raceDiscipline}
                        onChange={(event) => {
                          const next = event.target
                            .value as AiPlanSeedRaceDiscipline;
                          setRaceDiscipline(next);
                          setRaceDistance(distancesByDiscipline[next][0].value);
                        }}
                        className="min-h-12 w-full rounded-md border-0 bg-muted/55 px-3 text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {disciplines.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        {t("raceInfo.distance")}
                      </span>
                      <select
                        name="raceDist"
                        value={raceDistance}
                        onChange={(event) =>
                          setRaceDistance(
                            event.target.value as AiPlanSeedRaceDistance,
                          )
                        }
                        className="min-h-12 w-full rounded-md border-0 bg-muted/55 px-3 text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {distanceOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : null}
                {!rolling ? (
                  <StepperRow
                    label={t("cycleConstraints.cycleLength")}
                    value={cycleWeeks}
                    unit={t("cycleConstraints.weekOption", {
                      value: "",
                    }).trim()}
                    min={4}
                    max={24}
                    step={1}
                    onChange={setCycleWeeks}
                  />
                ) : null}
                <StepperRow
                  label={t("cycleConstraints.daysPerWeek")}
                  value={weeklyDays}
                  unit={wizardT("daysUnit")}
                  min={2}
                  max={7}
                  step={1}
                  onChange={setWeeklyDays}
                />
                <StepperRow
                  label={t("cycleConstraints.dailyMinutes")}
                  value={dailyMinutes}
                  unit={wizardT("minutesUnit")}
                  min={30}
                  max={180}
                  step={5}
                  onChange={setDailyMinutes}
                />
              </div>
            ) : step === 3 ? (
              <div className="space-y-5">
                <div className="space-y-2">
                  {(["AUTO", "INCLUDE", "EXCLUDE"] as const).map((value) => (
                    <ChoiceCard
                      key={value}
                      name={`${id}-strength`}
                      value={value}
                      title={t(`strength.preference.${value}`)}
                      icon={<Dumbbell />}
                      selected={strengthPreference === value}
                      onChange={() => selectStrength(value)}
                    />
                  ))}
                </div>
                {strengthPreference !== "EXCLUDE" ? (
                  <>
                    <StepperRow
                      label={t("strength.sessionsPerWeek")}
                      value={strengthDays}
                      min={1}
                      max={7}
                      step={1}
                      onChange={setStrengthDays}
                    />
                    <StepperRow
                      label={t("strength.minutesPerSession")}
                      value={strengthMinutes}
                      unit={wizardT("minutesUnit")}
                      min={15}
                      max={180}
                      step={5}
                      onChange={setStrengthMinutes}
                    />
                    <fieldset className="space-y-2">
                      <legend className="mb-2 text-xs font-medium text-muted-foreground">
                        {t("strength.availableEquipment")}
                      </legend>
                      <div className="grid grid-cols-4 gap-2">
                        {STRENGTH_EQUIPMENT_OPTIONS.map((value) => (
                          <ChoiceCard
                            key={value}
                            name={`${id}-equipment`}
                            value={value}
                            title={tEquipment(value)}
                            layout="compact"
                            multiple
                            selected={equipment.includes(value)}
                            onChange={() => toggleEquipment(value)}
                          />
                        ))}
                      </div>
                    </fieldset>
                  </>
                ) : null}
              </div>
            ) : (
              <>
                {brief.map((line, index) => (
                  <p
                    key={index}
                    className="rounded-md bg-muted/55 px-3 py-3 text-sm"
                  >
                    {line}
                  </p>
                ))}
                <p className="pt-2 text-xs leading-5 text-muted-foreground">
                  {t("brief.handoff")}
                </p>
              </>
            )}
          </fieldset>
        </form>
        <DrawerFooter className="shrink-0 border-t border-border/60 bg-background px-safe-or-4 py-3">
          <button
            type="submit"
            form={id}
            data-testid={
              step === 4 ? "mobile-ai-plan-generate" : "mobile-ai-plan-next"
            }
            className="min-h-12 w-full rounded-control-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:opacity-80"
          >
            {step === 4 ? t("brief.start") : wizardT("next")}
          </button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
