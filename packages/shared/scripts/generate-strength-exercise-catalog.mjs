import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const source = new URL("../catalog/strength-exercises.csv", import.meta.url);
const output = new URL("../strength-exercise-catalog-data.ts", import.meta.url);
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
const catalog = rows.map((row) => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.id) || ids.has(row.id))
    throw new Error(`Invalid or duplicate exercise ID: ${row.id}`);
  ids.add(row.id);
  if (Object.values(row).some((value) => !value))
    throw new Error(`Empty exercise field: ${row.id}`);
  for (const key of ["default_sets", "default_rest_sec", "image_frames"])
    if (!/^\d+$/.test(row[key])) throw new Error(`Invalid ${key}: ${row.id}`);
  return {
    id: row.id,
    nameEn: row.name_en,
    nameZh: row.name_zh,
    category: row.category,
    movementPattern: row.movement_pattern,
    primaryMuscle: row.primary_muscle,
    secondaryMuscles: row.secondary_muscles.split(";"),
    equipment: row.equipment,
    difficulty: row.difficulty,
    track: row.track,
    defaultSets: Number(row.default_sets),
    defaultRepsOrDuration: row.default_reps_or_duration,
    defaultRestSeconds: Number(row.default_rest_sec),
    defaultRpe: row.default_rpe,
    imageFrames: Number(row.image_frames),
    notesZh: row.notes_zh,
  };
});

const content = `// Generated from catalog/strength-exercises.csv. Run scripts/generate-strength-exercise-catalog.mjs to update.
// Source SHA256: ${createHash("sha256").update(bytes).digest("hex")}
export type BuiltInStrengthExercise = {
  id: string;
  nameEn: string;
  nameZh: string;
  category: string;
  movementPattern: string;
  primaryMuscle: string;
  secondaryMuscles: readonly string[];
  equipment: string;
  difficulty: string;
  track: string;
  defaultSets: number;
  defaultRepsOrDuration: string;
  defaultRestSeconds: number;
  defaultRpe: string;
  imageFrames: number;
  notesZh: string;
};

export const BUILT_IN_STRENGTH_EXERCISES: readonly BuiltInStrengthExercise[] = ${JSON.stringify(catalog, null, 2)};
`;
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== content)
    throw new Error("Strength exercise catalogue is out of date");
} else writeFileSync(output, content);
console.log(`Strength exercise catalogue: ${catalog.length} unique records`);
