import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const source = new URL("../catalog/strength-exercises.csv", import.meta.url);
const frozenSource = new URL(
  "../catalog/frozen-v1-exercise-ids.json",
  import.meta.url,
);
const legacySource = new URL(
  "../strength-exercise-catalog-legacy.ts",
  import.meta.url,
);
const localesDir = new URL("../catalog/locales/", import.meta.url);
const output = new URL("../strength-exercise-catalog-data.ts", import.meta.url);

const STRENGTH_EQUIPMENT_V2 = new Set([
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
]);

const STRENGTH_MUSCLE_GROUPS = new Set([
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
]);

const SUPPORTED_LOCALES = [
  "en",
  "zh",
  "zh-hant",
  "ja",
  "ko",
  "de",
  "fr",
  "es",
  "it",
  "pt-BR",
];

const REPS_RE = /^(\d+)(?:-(\d+))? (?:reps|steps)(?:\/side| each)?$/;
const TIME_RE = /^(\d+)(?:-\d+)?s(?:\/side)?$/;

const bytes = readFileSync(source);

function csvRecords(text) {
  const records = [];
  let record = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (!quoted && (char === "," || char === "\n")) {
      record.push(cell.replace(/\r$/, ""));
      cell = "";
      if (char === "\n") {
        records.push(record);
        record = [];
      }
    } else cell += char;
  }
  if (quoted) throw new Error("Unterminated CSV quote");
  if (cell || record.length) {
    record.push(cell.replace(/\r$/, ""));
    records.push(record);
  }
  const headers = records.shift();
  return records
    .filter((row) => row.some(Boolean))
    .map((row) => {
      if (row.length !== headers.length)
        throw new Error("CSV column count mismatch");
      return Object.fromEntries(
        headers.map((key, index) => [key, row[index].trim()]),
      );
    });
}

const rows = csvRecords(bytes.toString("utf8").replace(/^\uFEFF/, ""));
const ids = new Set();
const popularRanks = new Set();
const requiredFields = [
  "id",
  "name_en",
  "name_zh",
  "category",
  "movement_pattern",
  "primary_muscle",
  "equipment",
  "difficulty",
  "track",
  "default_sets",
  "default_reps_or_duration",
  "default_rest_sec",
  "default_rpe",
];

const tuples = rows.map((row) => {
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.id) ||
    row.id.startsWith("custom_") ||
    row.id.startsWith("custom-") ||
    ids.has(row.id)
  ) {
    throw new Error(`Invalid or duplicate exercise ID: ${row.id}`);
  }
  ids.add(row.id);

  for (const field of requiredFields) {
    if (!row[field]) throw new Error(`Empty required field ${field}: ${row.id}`);
  }
  if (!STRENGTH_EQUIPMENT_V2.has(row.equipment)) {
    throw new Error(`Invalid equipment "${row.equipment}" for ${row.id}`);
  }
  if (!STRENGTH_MUSCLE_GROUPS.has(row.primary_muscle)) {
    throw new Error(
      `Invalid primary_muscle "${row.primary_muscle}" for ${row.id}`,
    );
  }

  const secondaryMuscles = row.secondary_muscles
    ? row.secondary_muscles
        .split(";")
        .map((m) => m.trim())
        .filter(Boolean)
    : [];
  const secSeen = new Set();
  for (const muscle of secondaryMuscles) {
    if (!STRENGTH_MUSCLE_GROUPS.has(muscle)) {
      throw new Error(`Invalid secondary_muscle "${muscle}" for ${row.id}`);
    }
    if (muscle === row.primary_muscle) {
      throw new Error(
        `secondary_muscles must not repeat primary_muscle "${muscle}" for ${row.id}`,
      );
    }
    if (secSeen.has(muscle)) {
      throw new Error(
        `Duplicate secondary_muscle "${muscle}" for ${row.id}`,
      );
    }
    secSeen.add(muscle);
  }

  for (const key of ["default_sets", "default_rest_sec"]) {
    if (!/^\d+$/.test(row[key])) throw new Error(`Invalid ${key}: ${row.id}`);
  }
  if (
    !REPS_RE.test(row.default_reps_or_duration) &&
    !TIME_RE.test(row.default_reps_or_duration)
  ) {
    throw new Error(
      `Unsupported default_reps_or_duration "${row.default_reps_or_duration}" for ${row.id}`,
    );
  }

  let popularRank = 0;
  if (row.popular_rank) {
    if (!/^[1-9]\d*$/.test(row.popular_rank)) {
      throw new Error(`Invalid popular_rank "${row.popular_rank}" for ${row.id}`);
    }
    popularRank = Number(row.popular_rank);
    if (popularRanks.has(popularRank)) {
      throw new Error(`Duplicate popular_rank ${popularRank} on ${row.id}`);
    }
    popularRanks.add(popularRank);
  }

  const aliases = row.aliases
    ? row.aliases
        .split("|")
        .map((a) => a.trim())
        .filter(Boolean)
    : [];

  return [
    row.id,
    row.name_en,
    row.name_zh,
    row.category,
    row.movement_pattern,
    row.primary_muscle,
    secondaryMuscles,
    row.sub_muscle || "",
    row.equipment,
    row.difficulty,
    row.track,
    Number(row.default_sets),
    row.default_reps_or_duration,
    Number(row.default_rest_sec),
    row.default_rpe,
    popularRank,
    aliases,
  ];
});

// Gate 1: All 150 frozen v1 IDs must remain intact
const frozenIds = JSON.parse(readFileSync(frozenSource, "utf8"));
for (const frozenId of frozenIds) {
  if (!ids.has(frozenId)) {
    throw new Error(`Freeze gate violated: missing frozen v1 ID "${frozenId}"`);
  }
}

// Gate 2: All 22 legacy IDs must remain intact
const legacyText = readFileSync(legacySource, "utf8");
for (const match of legacyText.matchAll(/:\s*"([a-z0-9-]+)"/g)) {
  const legacyId = match[1];
  if (!ids.has(legacyId)) {
    throw new Error(
      `Legacy freeze gate violated: missing legacy ID "${legacyId}"`,
    );
  }
}

// Gate 3: Top 1..20 popular_rank must be contiguous
for (let rank = 1; rank <= 20; rank += 1) {
  if (!popularRanks.has(rank)) {
    throw new Error(`Missing popular_rank ${rank} in Top 20`);
  }
}

// Gate 4: All 10 locale shard JSONs must cover 100% of IDs
for (const lang of SUPPORTED_LOCALES) {
  const dictPath = new URL(`${lang}.json`, localesDir);
  const dict = JSON.parse(readFileSync(dictPath, "utf8"));
  for (const id of ids) {
    const entry = dict[id];
    if (!entry || typeof entry.name !== "string" || !entry.name.trim()) {
      throw new Error(`Locale "${lang}" is missing valid name for "${id}"`);
    }
  }
}

const content = `// Generated from catalog/strength-exercises.csv. Run scripts/generate-strength-exercise-catalog.mjs to update.
// Source SHA256: ${createHash("sha256").update(bytes).digest("hex")}
import type {
  StrengthEquipmentV2,
  StrengthMuscleGroup,
} from "./strength-exercise-taxonomy";

export type BuiltInStrengthExercise = {
  id: string;
  nameEn: string;
  nameZh: string;
  category: string;
  movementPattern: string;
  primaryMuscle: StrengthMuscleGroup;
  secondaryMuscles: readonly StrengthMuscleGroup[];
  subMuscle?: string;
  equipment: StrengthEquipmentV2;
  difficulty: string;
  track: string;
  defaultSets: number;
  defaultRepsOrDuration: string;
  defaultRestSeconds: number;
  defaultRpe: string;
  popularRank?: number;
  aliases?: readonly string[];
};

type CompactCatalogTuple = readonly [
  id: string,
  nameEn: string,
  nameZh: string,
  category: string,
  movementPattern: string,
  primaryMuscle: StrengthMuscleGroup,
  secondaryMuscles: readonly StrengthMuscleGroup[],
  subMuscle: string,
  equipment: StrengthEquipmentV2,
  difficulty: string,
  track: string,
  defaultSets: number,
  defaultRepsOrDuration: string,
  defaultRestSeconds: number,
  defaultRpe: string,
  popularRank: number,
  aliases: readonly string[],
];

const RAW_CATALOG: readonly CompactCatalogTuple[] = ${JSON.stringify(tuples)};

export const BUILT_IN_STRENGTH_EXERCISES: readonly BuiltInStrengthExercise[] =
  RAW_CATALOG.map(
    ([
      id,
      nameEn,
      nameZh,
      category,
      movementPattern,
      primaryMuscle,
      secondaryMuscles,
      subMuscle,
      equipment,
      difficulty,
      track,
      defaultSets,
      defaultRepsOrDuration,
      defaultRestSeconds,
      defaultRpe,
      popularRank,
      aliases,
    ]) => ({
      id,
      nameEn,
      nameZh,
      category,
      movementPattern,
      primaryMuscle,
      secondaryMuscles,
      ...(subMuscle ? { subMuscle } : {}),
      equipment,
      difficulty,
      track,
      defaultSets,
      defaultRepsOrDuration,
      defaultRestSeconds,
      defaultRpe,
      ...(popularRank > 0 ? { popularRank } : {}),
      ...(aliases.length > 0 ? { aliases } : {}),
    }),
  );
`;

if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== content)
    throw new Error("Strength exercise catalogue is out of date");
} else writeFileSync(output, content);
console.log(
  `Strength exercise catalogue: ${tuples.length} unique records (${SUPPORTED_LOCALES.length} locales verified)`,
);
