import {
  STRENGTH_MUSCLE_PREFERRED_VIEW,
  type StrengthMuscleGroup,
} from "./strength-exercise-taxonomy";

export type AnatomySilhouetteSide = "front" | "back";

export const ANATOMY_SVG_VIEWBOX = "0 0 100 160";

/**
 * Original minimalist geometric athletic human silhouette paths (0-100 x 0-160).
 * Shared between Web (React SVG) and native (react-native-svg) renderers.
 */
export const ANATOMY_SILHOUETTE_PATHS: Readonly<
  Record<AnatomySilhouetteSide, readonly string[]>
> = {
  front: [
    // Head
    "M50 8 C44.5 8 41 12.5 41 18 C41 23.5 44.5 28 50 28 C55.5 28 59 23.5 59 18 C59 12.5 55.5 8 50 8 Z",
    // Neck + torso + arms + legs unified clean athletic silhouette
    "M44.5 27 L44 33 L32 37 C27 38.5 24 42.5 22.5 48 L15 76 C14 79.5 16 82.5 19 82.5 C21.5 82.5 23 80.5 24 77.5 L30.5 53 L32.5 53 L34 73 L32.5 86 L29.5 117 L27.5 147 C27.2 150.5 29.8 153 33 153 C36 153 38.2 150.5 38.8 147 L42.5 118 L47 93 L53 93 L57.5 118 L61.2 147 C61.8 150.5 64 153 67 153 C70.2 153 72.8 150.5 72.5 147 L70.5 117 L67.5 86 L66 73 L67.5 53 L69.5 53 L76 77.5 C77 80.5 78.5 82.5 81 82.5 C84 82.5 86 79.5 85 76 L77.5 48 C76 42.5 73 38.5 68 37 L56 33 L55.5 27 Z",
  ],
  back: [
    // Head
    "M50 8 C44.5 8 41 12.5 41 18 C41 23.5 44.5 28 50 28 C55.5 28 59 23.5 59 18 C59 12.5 55.5 8 50 8 Z",
    // Unified posterior athletic silhouette
    "M44.5 27 L44 33 L32 37 C27 38.5 24 42.5 22.5 48 L15 76 C14 79.5 16 82.5 19 82.5 C21.5 82.5 23 80.5 24 77.5 L30.5 53 L32.5 53 L34 73 L32.5 86 L29.5 117 L27.5 147 C27.2 150.5 29.8 153 33 153 C36 153 38.2 150.5 38.8 147 L42.5 118 L47 93 L53 93 L57.5 118 L61.2 147 C61.8 150.5 64 153 67 153 C70.2 153 72.8 150.5 72.5 147 L70.5 117 L67.5 86 L66 73 L67.5 53 L69.5 53 L76 77.5 C77 80.5 78.5 82.5 81 82.5 C84 82.5 86 79.5 85 76 L77.5 48 C76 42.5 73 38.5 68 37 L56 33 L55.5 27 Z",
  ],
};

/**
 * Pure geometric SVG paths for all 20 canonical muscle groups on front & back views.
 */
export const ANATOMY_MUSCLE_PATHS: Readonly<
  Record<
    StrengthMuscleGroup,
    Readonly<Record<AnatomySilhouetteSide, readonly string[]>>
  >
> = {
  chest: {
    front: [
      "M34 40 C37 38.5 44 38.5 48.8 40.5 L48.8 53 C44.5 55.2 37.5 54.5 34.5 51 C33.2 48 33.2 43 34 40 Z",
      "M66 40 C63 38.5 56 38.5 51.2 40.5 L51.2 53 C55.5 55.2 62.5 54.5 65.5 51 C66.8 48 66.8 43 66 40 Z",
    ],
    back: [],
  },
  lats: {
    front: [
      "M33.2 53.5 L37.2 55.5 L36.5 67.5 L33.8 64.5 Z",
      "M66.8 53.5 L62.8 55.5 L63.5 67.5 L66.2 64.5 Z",
    ],
    back: [
      "M33 49.5 L43.5 54 L45 71 L35.5 69 C33.5 63 32.8 55.5 33 49.5 Z",
      "M67 49.5 L56.5 54 L55 71 L64.5 69 C66.5 63 67.2 55.5 67 49.5 Z",
    ],
  },
  upper_back: {
    front: [],
    back: [
      "M36 42 L48.8 44 L48.8 56.5 L37.5 53 Z",
      "M64 42 L51.2 44 L51.2 56.5 L62.5 53 Z",
    ],
  },
  traps: {
    front: [
      "M43.5 32.5 L34.5 37 L42 38.8 L45.5 35 Z",
      "M56.5 32.5 L65.5 37 L58 38.8 L54.5 35 Z",
    ],
    back: [
      "M44 31.5 L34.5 37.5 L41.5 43.5 L50 49 L58.5 43.5 L65.5 37.5 L56 31.5 Z",
    ],
  },
  lower_back: {
    front: [],
    back: [
      "M41 64 L48.8 64 L48.5 78.5 L39.5 76.5 Z",
      "M59 64 L51.2 64 L51.5 78.5 L60.5 76.5 Z",
    ],
  },
  shoulders: {
    front: [
      "M33 37.2 C28.2 38.5 25 42 23.5 47.5 L29.5 49.5 C31.5 46 33.5 42.5 34.2 39 Z",
      "M67 37.2 C71.8 38.5 75 42 76.5 47.5 L70.5 49.5 C68.5 46 66.5 42.5 65.8 39 Z",
    ],
    back: [
      "M33 37.2 C28.2 38.5 25 42 23.5 47.5 L30 49.5 C32 46 33.8 42.5 34.5 39 Z",
      "M67 37.2 C71.8 38.5 75 42 76.5 47.5 L70 49.5 C68 46 66.2 42.5 65.5 39 Z",
    ],
  },
  biceps: {
    front: [
      "M23.5 49 L29.5 51 L26.5 63.5 L20.5 61.5 Z",
      "M76.5 49 L70.5 51 L73.5 63.5 L79.5 61.5 Z",
    ],
    back: [],
  },
  triceps: {
    front: [],
    back: [
      "M23.2 49 L29.5 51 L26.5 64 L20.2 62 Z",
      "M76.8 49 L70.5 51 L73.5 64 L79.8 62 Z",
    ],
  },
  forearms: {
    front: [
      "M20.2 63.5 L26 65 L22.5 79 L16.8 77.2 Z",
      "M79.8 63.5 L74 65 L77.5 79 L83.2 77.2 Z",
    ],
    back: [
      "M20.2 63.5 L26 65 L22.5 79 L16.8 77.2 Z",
      "M79.8 63.5 L74 65 L77.5 79 L83.2 77.2 Z",
    ],
  },
  quadriceps: {
    front: [
      "M34 86.5 L46.2 88 L43.2 117.5 L32 116 C31.5 104 32.5 94 34 86.5 Z",
      "M66 86.5 L53.8 88 L56.8 117.5 L68 116 C68.5 104 67.5 94 66 86.5 Z",
    ],
    back: [],
  },
  hamstrings: {
    front: [],
    back: [
      "M34 94.5 L46.5 95 L43.2 118 L32.2 116.5 Z",
      "M66 94.5 L53.5 95 L56.8 118 L67.8 116.5 Z",
    ],
  },
  glutes: {
    front: [],
    back: [
      "M34.5 78.5 L49 79.5 L49 93.5 C43.5 95 36.5 94 33.8 90 C32.8 86 33.2 81.5 34.5 78.5 Z",
      "M65.5 78.5 L51 79.5 L51 93.5 C56.5 95 63.5 94 66.2 90 C67.2 86 66.8 81.5 65.5 78.5 Z",
    ],
  },
  abductors: {
    front: [
      "M33.2 77.5 L37.2 80 L35.5 90.5 L32 88 Z",
      "M66.8 77.5 L62.8 80 L64.5 90.5 L68 88 Z",
    ],
    back: [
      "M33.2 76.5 L39 78.5 L36.5 89.5 L32 87 Z",
      "M66.8 76.5 L61 78.5 L63.5 89.5 L68 87 Z",
    ],
  },
  adductors: {
    front: [
      "M43.5 88.5 L48.5 91.5 L44.2 112 L41.2 108 Z",
      "M56.5 88.5 L51.5 91.5 L55.8 112 L58.8 108 Z",
    ],
    back: [
      "M44 93 L48.5 94 L44.5 111.5 L41.8 108 Z",
      "M56 93 L51.5 94 L55.5 111.5 L58.2 108 Z",
    ],
  },
  calves: {
    front: [
      "M31 122 L38.5 123 L37 144.5 L29.5 143 Z",
      "M69 122 L61.5 123 L63 144.5 L70.5 143 Z",
    ],
    back: [
      "M31 120.5 C34.5 119 39 120.5 40.5 125 L38.5 144.5 L30.2 143.5 C29.2 135 29.5 126.5 31 120.5 Z",
      "M69 120.5 C65.5 119 61 120.5 59.5 125 L61.5 144.5 L69.8 143.5 C70.8 135 70.5 126.5 69 120.5 Z",
    ],
  },
  abdominals: {
    front: [
      "M42 56 L58 56 L56.8 79.5 L50 83 L43.2 79.5 Z",
      // Side obliques
      "M36.5 57.5 L40.5 58.5 L41.2 77 L35.8 74.5 Z",
      "M63.5 57.5 L59.5 58.5 L58.8 77 L64.2 74.5 Z",
    ],
    back: [],
  },
  full_body: {
    front: [
      // Chest + core + shoulders + quads unified systemic highlight
      "M34 40 C37 38.5 44 38.5 48.8 40.5 L48.8 53 C44.5 55.2 37.5 54.5 34.5 51 Z",
      "M66 40 C63 38.5 56 38.5 51.2 40.5 L51.2 53 C55.5 55.2 62.5 54.5 65.5 51 Z",
      "M42 56.5 L58 56.5 L56.8 79 L50 82.5 L43.2 79 Z",
      "M34 86.5 L46.2 88 L43.2 117.5 L32 116 Z",
      "M66 86.5 L53.8 88 L56.8 117.5 L68 116 Z",
    ],
    back: [
      "M33 49.5 L43.5 54 L45 71 L35.5 69 Z",
      "M67 49.5 L56.5 54 L55 71 L64.5 69 Z",
      "M34.5 78.5 L49 79.5 L49 93.5 C43.5 95 36.5 94 33.8 90 Z",
      "M65.5 78.5 L51 79.5 L51 93.5 C56.5 95 63.5 94 66.2 90 Z",
      "M34 95 L46.5 95.5 L43.2 118 L32.2 116.5 Z",
      "M66 95 L53.5 95.5 L56.8 118 L67.8 116.5 Z",
    ],
  },
  cardio: {
    front: [
      // Stylized anatomical heart/cardio core zone + lower stride highlight
      "M50 56 C46.5 52.5 41.5 50 41.5 45.8 C41.5 42.8 44 40.5 46.8 40.5 C48.4 40.5 49.4 41.3 50 42.4 C50.6 41.3 51.6 40.5 53.2 40.5 C56 40.5 58.5 42.8 58.5 45.8 C58.5 50 53.5 52.5 50 56 Z",
      "M31 122 L38.5 123 L37 144.5 L29.5 143 Z",
      "M69 122 L61.5 123 L63 144.5 L70.5 143 Z",
    ],
    back: [
      "M31 120.5 C34.5 119 39 120.5 40.5 125 L38.5 144.5 L30.2 143.5 Z",
      "M69 120.5 C65.5 119 61 120.5 59.5 125 L61.5 144.5 L69.8 143.5 Z",
    ],
  },
  neck: {
    front: ["M44.5 27.5 L55.5 27.5 L56 34 L44 34 Z"],
    back: ["M44.5 27.5 L55.5 27.5 L56 34.5 L44 34.5 Z"],
  },
  other: {
    front: [
      // Mobility joint nodes (shoulders, hips, ankles)
      "M30 43 A3.8 3.8 0 1 0 30.1 43 Z",
      "M70 43 A3.8 3.8 0 1 0 70.1 43 Z",
      "M38 84 A4.2 4.2 0 1 0 38.1 84 Z",
      "M62 84 A4.2 4.2 0 1 0 62.1 84 Z",
      "M33 146 A3.2 3.2 0 1 0 33.1 146 Z",
      "M67 146 A3.2 3.2 0 1 0 67.1 146 Z",
    ],
    back: [
      "M50 52 A4.5 4.5 0 1 0 50.1 52 Z",
      "M38 84 A4.2 4.2 0 1 0 38.1 84 Z",
      "M62 84 A4.2 4.2 0 1 0 62.1 84 Z",
    ],
  },
};

/**
 * Picks the optimal single silhouette side ("front" or "back") for a compact badge.
 */
export function resolveAnatomyBadgeSide(
  primaryMuscle: StrengthMuscleGroup | null | undefined,
): AnatomySilhouetteSide {
  if (!primaryMuscle) return "front";
  const pref = STRENGTH_MUSCLE_PREFERRED_VIEW[primaryMuscle];
  return pref === "back" ? "back" : "front";
}
