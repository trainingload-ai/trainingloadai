import {
  ACTIVITY_PRESETS,
  LBS_PER_KG,
  calculateStepsToDistance,
  formatDurationMinutes,
} from "./steps-to-miles.ts";

export const TEN_THOUSAND_STEPS_IMAGE =
  "/images/charts/how-many-miles-is-10000-steps-chart.png";
export const TEN_THOUSAND_STEPS_PATH = "/blog/how-many-miles-is-10000-steps";

export function tenThousandStepsTables() {
  return {
    heights: Array.from({ length: 11 }, (_, index) => {
      const inches = 58 + index * 2;
      const heightCm = inches * 2.54;
      const walk = calculateStepsToDistance({
        steps: 10000,
        heightCm,
        weightKg: 70,
        mode: "average_walk",
      })!;
      const jog = calculateStepsToDistance({
        steps: 10000,
        heightCm,
        weightKg: 70,
        mode: "jog",
      })!;
      return {
        label: `${Math.floor(inches / 12)}′${inches % 12}″ (${Math.round(heightCm)} cm)`,
        walk,
        jog,
      };
    }),
    activities: ACTIVITY_PRESETS.map((preset) => {
      const result = calculateStepsToDistance({
        steps: 10000,
        heightCm: 170,
        weightKg: 70,
        mode: preset.id,
      })!;
      return {
        preset,
        result,
        duration: formatDurationMinutes(result.durationMinutes),
        stepsPerHour: Math.round((10000 / result.durationMinutes) * 60),
      };
    }),
    calories: [120, 150, 180, 210].map((pounds) => ({
      pounds,
      kg: pounds / LBS_PER_KG,
      results: (["casual_walk", "brisk_walk", "jog"] as const).map(
        (mode) =>
          calculateStepsToDistance({
            steps: 10000,
            heightCm: 170,
            weightKg: pounds / LBS_PER_KG,
            mode,
          })!,
      ),
    })),
  };
}
