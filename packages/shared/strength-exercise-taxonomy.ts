export const STRENGTH_EQUIPMENT_V2 = [
  "bodyweight",
  "barbell",
  "dumbbell",
  "kettlebell",
  "cable",
  "machine",
  "smith_machine",
  "plate",
  "resistance_band",
  "suspension",
  "other",
] as const;

export type StrengthEquipmentV2 = (typeof STRENGTH_EQUIPMENT_V2)[number];

export const STRENGTH_MUSCLE_GROUPS = [
  "chest",
  "lats",
  "upper_back",
  "traps",
  "lower_back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "glutes",
  "abductors",
  "adductors",
  "calves",
  "abdominals",
  "full_body",
  "cardio",
  "neck",
  "other",
] as const;

export type StrengthMuscleGroup = (typeof STRENGTH_MUSCLE_GROUPS)[number];

export const STRENGTH_MUSCLE_SECTION_KEYS = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "core",
  "other",
] as const;

export type StrengthMuscleSectionKey =
  (typeof STRENGTH_MUSCLE_SECTION_KEYS)[number];

/** Seven anatomical sections grouping the 20 canonical muscle groups. */
export const STRENGTH_MUSCLE_GROUP_SECTIONS: Readonly<
  Record<StrengthMuscleSectionKey, readonly StrengthMuscleGroup[]>
> = {
  chest: ["chest"],
  back: ["lats", "upper_back", "traps", "lower_back"],
  shoulders: ["shoulders"],
  arms: ["biceps", "triceps", "forearms"],
  legs: [
    "quadriceps",
    "hamstrings",
    "glutes",
    "abductors",
    "adductors",
    "calves",
  ],
  core: ["abdominals"],
  other: ["full_body", "cardio", "neck", "other"],
};

export const STRENGTH_MUSCLE_TO_SECTION: Readonly<
  Record<StrengthMuscleGroup, StrengthMuscleSectionKey>
> = {
  chest: "chest",
  lats: "back",
  upper_back: "back",
  traps: "back",
  lower_back: "back",
  shoulders: "shoulders",
  biceps: "arms",
  triceps: "arms",
  forearms: "arms",
  quadriceps: "legs",
  hamstrings: "legs",
  glutes: "legs",
  abductors: "legs",
  adductors: "legs",
  calves: "legs",
  abdominals: "core",
  full_body: "other",
  cardio: "other",
  neck: "other",
  other: "other",
};

export type StrengthAnatomyViewSide = "front" | "back" | "both";

/** Preferred anatomical silhouette side for compact single-view badges. */
export const STRENGTH_MUSCLE_PREFERRED_VIEW: Readonly<
  Record<StrengthMuscleGroup, StrengthAnatomyViewSide>
> = {
  chest: "front",
  lats: "back",
  upper_back: "back",
  traps: "back",
  lower_back: "back",
  shoulders: "front",
  biceps: "front",
  triceps: "back",
  forearms: "front",
  quadriceps: "front",
  hamstrings: "back",
  glutes: "back",
  abductors: "back",
  adductors: "front",
  calves: "back",
  abdominals: "front",
  full_body: "both",
  cardio: "both",
  neck: "front",
  other: "both",
};

const EQUIPMENT_V2_SET = new Set<string>(STRENGTH_EQUIPMENT_V2);
const MUSCLE_GROUP_SET = new Set<string>(STRENGTH_MUSCLE_GROUPS);

const EQUIPMENT_V2_ALIASES: Readonly<Record<string, StrengthEquipmentV2>> = {
  bodyweight: "bodyweight",
  body_weight: "bodyweight",
  bw: "bodyweight",
  none: "bodyweight",
  pull_up_bar: "bodyweight",
  pullup_bar: "bodyweight",
  bar: "bodyweight",
  barbell: "barbell",
  barbells: "barbell",
  bb: "barbell",
  ez_bar: "barbell",
  trap_bar: "barbell",
  hex_bar: "barbell",
  landmine: "barbell",
  dumbbell: "dumbbell",
  dumbbells: "dumbbell",
  db: "dumbbell",
  kettlebell: "kettlebell",
  kettlebells: "kettlebell",
  kb: "kettlebell",
  cable: "cable",
  cables: "cable",
  pulley: "cable",
  cable_machine: "cable",
  machine: "machine",
  machines: "machine",
  leverage_machine: "machine",
  smith_machine: "smith_machine",
  smith: "smith_machine",
  plate: "plate",
  plates: "plate",
  weight_plate: "plate",
  resistance_band: "resistance_band",
  resistance_bands: "resistance_band",
  band: "resistance_band",
  bands: "resistance_band",
  mini_band: "resistance_band",
  suspension: "suspension",
  suspension_trainer: "suspension",
  trx: "suspension",
  rings: "suspension",
  other: "other",
  medicine_ball: "other",
  med_ball: "other",
  box: "other",
  plyo_box: "other",
  bench: "other",
  sled: "other",
  battle_ropes: "other",
  jump_rope: "other",
  ab_wheel: "other",
  foam_roller: "other",
  stability_ball: "other",
  swiss_ball: "other",
  ergometer: "other",
  cardio_machine: "other",
};

const MUSCLE_GROUP_ALIASES: Readonly<Record<string, StrengthMuscleGroup>> = {
  chest: "chest",
  upper_chest: "chest",
  lower_chest: "chest",
  pecs: "chest",
  pectorals: "chest",
  lats: "lats",
  latissimus: "lats",
  upper_back: "upper_back",
  mid_back: "upper_back",
  rhomboids: "upper_back",
  traps: "traps",
  upper_traps: "traps",
  mid_traps: "traps",
  lower_traps: "traps",
  lower_back: "lower_back",
  erector_spinae: "lower_back",
  shoulders: "shoulders",
  delts: "shoulders",
  deltoids: "shoulders",
  front_delts: "shoulders",
  side_delts: "shoulders",
  rear_delts: "shoulders",
  rotator_cuff: "shoulders",
  external_rotators: "shoulders",
  biceps: "biceps",
  brachialis: "biceps",
  triceps: "triceps",
  triceps_long_head: "triceps",
  forearms: "forearms",
  grip: "forearms",
  quadriceps: "quadriceps",
  quads: "quadriceps",
  vmo: "quadriceps",
  hamstrings: "hamstrings",
  glutes: "glutes",
  gluteus: "glutes",
  abductors: "abductors",
  glute_medius: "abductors",
  hip_abductors: "abductors",
  hip_external_rotators: "abductors",
  adductors: "adductors",
  hip_adductors: "adductors",
  calves: "calves",
  soleus: "calves",
  gastrocnemius: "calves",
  tibialis: "calves",
  tibialis_anterior: "calves",
  peroneals: "calves",
  abdominals: "abdominals",
  abs: "abdominals",
  core: "abdominals",
  obliques: "abdominals",
  full_body: "full_body",
  total_body: "full_body",
  cardio: "cardio",
  conditioning: "cardio",
  neck: "neck",
  other: "other",
  ankle_mobility: "other",
  ankle_stabilizers: "other",
  foot_intrinsics: "other",
  hip_flexors: "other",
  hip_mobility: "other",
  thoracic_spine: "other",
  mobility: "other",
};

function normalizeToken(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function isStrengthEquipmentV2(
  value: string,
): value is StrengthEquipmentV2 {
  return EQUIPMENT_V2_SET.has(value);
}

export function isStrengthMuscleGroup(
  value: string,
): value is StrengthMuscleGroup {
  return MUSCLE_GROUP_SET.has(value);
}

/**
 * Normalizes canonical, display, and legacy equipment codes into the 11-item
 * v2 taxonomy without mutating persisted historical records.
 */
export function normalizeStrengthEquipment(
  value: string | null | undefined,
): StrengthEquipmentV2 | null {
  const token = normalizeToken(value);
  if (!token) return null;
  if (EQUIPMENT_V2_SET.has(token)) return token as StrengthEquipmentV2;
  return EQUIPMENT_V2_ALIASES[token] ?? null;
}

/**
 * Normalizes canonical or legacy muscle names into one of the 20 canonical
 * muscle groups.
 */
export function normalizeStrengthMuscleGroup(
  value: string | null | undefined,
): StrengthMuscleGroup | null {
  const token = normalizeToken(value);
  if (!token) return null;
  if (MUSCLE_GROUP_SET.has(token)) return token as StrengthMuscleGroup;
  return MUSCLE_GROUP_ALIASES[token] ?? null;
}

export function getStrengthMuscleSection(
  muscle: StrengthMuscleGroup,
): StrengthMuscleSectionKey {
  return STRENGTH_MUSCLE_TO_SECTION[muscle];
}
