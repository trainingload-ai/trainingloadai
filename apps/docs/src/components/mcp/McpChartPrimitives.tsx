// Illustrated training week. Bar widths encode minutes, heights encode intensity.
const workout = [
  [15, 2],
  [8, 4],
  [3, 1],
  [8, 4],
  [3, 1],
  [8, 4],
  [3, 1],
  [8, 4],
  [10, 1],
];
export const zone = (n: number) => "var(--visual-zones-" + (n - 1) + ")";
export const fitness = "var(--chart-fitness)";
export const fatigue = "var(--chart-fatigue)";
export const recovery = "var(--chart-recovery)";

export function Skyline({ mini = false }: { mini?: boolean }) {
  return (
    <svg
      viewBox="0 0 396 84"
      preserveAspectRatio="none"
      height={mini ? 20 : 84}
      width="100%"
      aria-hidden="true"
    >
      {!mini && (
        <path
          d="M0 12H396 M0 41H396 M0 70H396"
          stroke="var(--divider)"
          strokeDasharray="3 4"
        />
      )}
      {workout.map(([minutes, z], i) => {
        const x = workout.slice(0, i).reduce((acc, [m]) => acc + m * 6, 0);
        const height = z * 18;
        return (
          <rect
            key={x}
            x={x}
            width={minutes * 6 - (mini ? 5 : 2)}
            y={84 - height}
            height={height}
            rx={mini ? 5 : 3}
            fill={zone(z)}
          />
        );
      })}
    </svg>
  );
}

// Cubic midpoints avoid overshooting the sampled peaks in the load curves.
export function curve(points: number[], width: number) {
  const step = width / (points.length - 1);
  return points
    .map((y, i) => {
      if (!i) return `M0 ${y}`;
      const mid = (i - 0.5) * step;
      return `C${mid} ${points[i - 1]} ${mid} ${y} ${i * step} ${y}`;
    })
    .join(" ");
}
