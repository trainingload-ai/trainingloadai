import type { ReactNode } from "react";
import { stepsInAMileTables } from "@/lib/steps-in-a-mile";

function StepsReferenceTable({
  caption,
  headings,
  rows,
}: {
  caption: string;
  headings: string[];
  rows: ReactNode[][];
}) {
  return (
    <div
      className="not-prose my-6 max-w-full overflow-x-auto rounded-surface border border-border focus-visible:outline-2 focus-visible:outline-ring"
      role="region"
      tabIndex={0}
      aria-label={caption}
    >
      <table className="w-full text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {headings.map((heading) => (
              <th
                key={heading}
                scope="col"
                className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index}>
              {cells.map((cell, column) =>
                column === 0 ? (
                  <th
                    key={column}
                    scope="row"
                    className="whitespace-nowrap border-t border-border p-3 text-left font-medium"
                  >
                    {cell}
                  </th>
                ) : (
                  <td
                    key={column}
                    className="whitespace-nowrap border-t border-border p-3"
                  >
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StepsInAMileTables({
  kind,
}: {
  kind: "height" | "pace" | "distance";
}) {
  const data = stepsInAMileTables();

  if (kind === "height") {
    return (
      <StepsReferenceTable
        caption="Steps in a mile by height for walking and running"
        headings={[
          "Height",
          "Walk (Female)",
          "Walk (Male)",
          "Easy Jog",
          "Running",
        ]}
        rows={data.heights.map((row) => [
          row.label,
          row.femaleWalk.toLocaleString("en-US"),
          row.maleWalk.toLocaleString("en-US"),
          row.easyJog.toLocaleString("en-US"),
          row.run.toLocaleString("en-US"),
        ])}
      />
    );
  }

  if (kind === "pace") {
    return (
      <StepsReferenceTable
        caption="Steps per mile and per kilometer by walking and running pace"
        headings={[
          "Activity",
          "Pace · min/mile",
          "Pace · min/km",
          "Typical Cadence",
          "Steps / Mile",
          "Steps / KM",
        ]}
        rows={data.paces.map((row) => [
          row.activity,
          row.pacePerMile,
          row.pacePerKm,
          `${row.cadenceSpm} spm`,
          row.stepsPerMile.toLocaleString("en-US"),
          row.stepsPerKm.toLocaleString("en-US"),
        ])}
      />
    );
  }

  return (
    <StepsReferenceTable
      caption="Quick distance reference from 1 mile to a marathon in steps"
      headings={["Distance", "Walking Steps (approx.)", "Running Steps (approx.)"]}
      rows={data.distances.map((row) => [
        row.distanceLabel,
        row.walkRange,
        row.runRange,
      ])}
    />
  );
}
